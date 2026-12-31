// Testes de segurança: 2FA, sessão, cookies, limites, IP e exposição de arquivos.
// Sobem o próprio servidor PHP com SQLite descartável; sem PHP (ou sem as extensões) ficam pulados.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { totp, passoAtual } from './totp.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PHP = process.env.TT_PHP || 'php';
const { csvTexto, semServidor } = createRequire(import.meta.url)('../public/assets/js/core.js');

// extensões: usa as já ligadas ou liga as que vêm na pasta "ext" do PHP para Windows
function extensoes() {
  const r = spawnSync(PHP, ['-r', 'echo PHP_BINARY, "\\n", implode(",", array_filter(["openssl","mbstring","pdo_sqlite"], fn($e) => !extension_loaded($e)));'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const [bin, faltam] = r.stdout.split('\n');
  if (!faltam) return [];
  const a = ['-d', 'extension_dir=' + join(dirname(bin), 'ext'), ...faltam.split(',').flatMap(e => ['-d', 'extension=' + e])];
  const t = spawnSync(PHP, [...a, '-r', 'echo extension_loaded("openssl") && extension_loaded("mbstring") && extension_loaded("pdo_sqlite") ? "ok" : "";'], { encoding: 'utf8' });
  return t.stdout === 'ok' ? a : null;
}
const EXT = extensoes();
const skip = EXT ? false : 'precisa do PHP com openssl, mbstring e pdo_sqlite (aponte outro com TT_PHP)';

const SETUP = 's'.repeat(64), EXPORT = 'e'.repeat(64), SENHA = 'senha-certa-123';
const portaLivre = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

class Servidor {
  async subir(cfg = {}, prepend = '') {
    this.dir = mkdtempSync(join(tmpdir(), 'tt-seg-'));
    this.db = join(this.dir, 'b.sqlite');
    const c = { db: { driver: 'sqlite', arquivo: this.db }, export_token: EXPORT, setup_token: SETUP, chave_2fa: 'c'.repeat(64), sessao_dir: join(this.dir, 'sess'), ...cfg };
    writeFileSync(join(this.dir, 'config.php'), `<?php return json_decode(${JSON.stringify(JSON.stringify(c)).replace(/\$/g, '\\$')}, true);`);
    const extra = [];
    if (prepend) { writeFileSync(join(this.dir, 'pre.php'), '<?php ' + prepend); extra.push('-d', 'auto_prepend_file=' + join(this.dir, 'pre.php')); }
    this.porta = await portaLivre(); this.log = '';
    this.p = spawn(PHP, [...EXT, ...extra, '-S', '127.0.0.1:' + this.porta, join(RAIZ, 'scripts/dev-router.php')], { env: { ...process.env, TT_CONFIG: join(this.dir, 'config.php') } });
    this.p.stderr.on('data', d => { this.log += d; });
    for (let i = 0; i < 100; i++) { try { await this.pedir('GET', '/favicon.svg'); return this; } catch { await new Promise(r => setTimeout(r, 50)); } }
    throw new Error('o servidor PHP não subiu: ' + this.log);
  }
  async descer() { if (this.p) { const f = new Promise(r => this.p.once('exit', r)); this.p.kill(); await f; } if (this.dir) rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  pedir(metodo, caminho, { corpo, headers = {}, cookie } = {}) {
    const b = corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    return new Promise((ok, no) => {
      const r = http.request({ host: '127.0.0.1', port: this.porta, method: metodo, path: caminho, headers: {
        ...(b !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b), 'X-Requested-With': 'TimeTracking' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers } }, x => {
        let t = ''; x.on('data', d => { t += d; }); x.on('end', () => {
          let j = null; try { j = JSON.parse(t); } catch { /* não é JSON */ }
          const set = x.headers['set-cookie'] || [], vale = set.filter(s => !/=(deleted)?;/.test(s)).at(-1);
          ok({ s: x.statusCode, h: x.headers, t, j, set, cookie: vale ? vale.split(';')[0] : cookie });
        });
      });
      r.on('error', no); r.end(b ?? undefined);
    });
  }
  api(rota, corpo, cookie, headers) { return this.pedir(corpo === undefined ? 'GET' : 'POST', '/api/' + rota, { corpo, cookie, headers }); }
  sql(sql, params = []) {
    const r = spawnSync(PHP, [...EXT, '-r', '$d=new PDO("sqlite:".$argv[1]);$d->setAttribute(3,2);$s=$d->prepare($argv[2]);$s->execute(json_decode($argv[3],true));echo json_encode($s->fetchAll(2));', this.db, sql, JSON.stringify(params)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr + r.stdout); return JSON.parse(r.stdout);
  }
  // zera o que depende de tempo, para os testes não esperarem 30 s ou 15 min
  folga() { this.sql('DELETE FROM login_attempts'); this.sql('UPDATE users SET totp_ultimo = 0'); }
  async criar(login = 'dona') { const r = await this.api('setup', { token: SETUP, login, senha: SENHA }); assert.equal(r.s, 201, r.t); }
  async senha(login = 'dona') { const r = await this.api('login', { login, senha: SENHA }); assert.equal(r.s, 200, r.t); return r; }
  async cadastrar(login = 'dona') {
    const l = await this.senha(login); assert.equal(l.j.etapa, 'cadastro', l.t);
    const r = await this.api('codigo', { codigo: totp(l.j.segredo, passoAtual()) }, l.cookie); assert.equal(r.s, 200, r.t);
    return { segredo: l.j.segredo, recuperacao: r.j.recuperacao, cookie: r.cookie, preCookie: l.cookie, r };
  }
}
const nega = (r, s, erro) => { assert.equal(r.s, s, r.t); assert.equal(r.j?.erro, erro, r.t); };
const SYNC = { since: 0, entries: [], folgas: [], config: null };

describe('2FA', { skip, concurrency: false }, () => {
  const s = new Servidor(); let u;
  before(async () => { await s.subir(); await s.criar(); });
  after(() => s.descer());

  test('código do servidor bate com os vetores da RFC 6238', () => {
    const r = spawnSync(PHP, [...EXT, '-r', 'define("TT_API",1);require $argv[1];foreach([59,1111111109,1111111111,1234567890,2000000000,20000000000] as $t)echo totp_codigo("12345678901234567890",intdiv($t,30),8)," ";echo totp_base32("12345678901234567890");', join(RAIZ, 'public/api/lib/totp.php')], { encoding: 'utf8' });
    assert.equal(r.stdout, '94287082 07081804 14050471 89005924 69279037 65353130 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  test('só com a senha não há sessão: session, sync e export negados', async () => {
    const l = await s.senha();
    assert.ok(!l.j.user);
    nega(await s.api('session', undefined, l.cookie), 401, 'sessao');
    nega(await s.api('sync', SYNC, l.cookie), 401, 'sessao');
    nega(await s.api('export', undefined, l.cookie), 403, 'proibido');
    // e a consulta não derruba o login em andamento
    nega(await s.api('codigo', { codigo: '000000' }, l.cookie), 401, 'codigo');
  });

  test('segredo só vai para o banco depois do código certo', async () => {
    assert.equal(s.sql('SELECT totp_segredo FROM users')[0].totp_segredo, null);
    s.folga();
    u = await s.cadastrar();
    assert.equal(u.r.j.user.login, 'dona');
    assert.equal(u.recuperacao.length, 10);
    assert.equal(new Set(u.recuperacao).size, 10);
  });

  test('banco não guarda nada legível: nem segredo, nem códigos, nem senha', () => {
    const tudo = JSON.stringify([s.sql('SELECT * FROM users'), s.sql('SELECT * FROM recovery_codes')]);
    assert.ok(!tudo.includes(u.segredo) && !tudo.includes(SENHA));
    for (const c of u.recuperacao) assert.ok(!tudo.includes(c) && !tudo.includes(c.replaceAll('-', '')));
    assert.match(s.sql('SELECT totp_segredo t FROM users')[0].t, /^v1:/);
    assert.match(s.sql('SELECT senha_hash h FROM users')[0].h, /^\$2y\$12\$/);
  });

  test('a sessão troca de id depois do código, e a de antes não vale', async () => {
    assert.notEqual(u.cookie, u.preCookie);
    assert.equal((await s.api('session', undefined, u.cookie)).s, 200);
    nega(await s.api('session', undefined, u.preCookie), 401, 'sessao');
    nega(await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, u.preCookie), 401, 'sessao');
  });

  test('o mesmo código não entra duas vezes', async () => {
    s.folga();
    const p = passoAtual(), a = await s.senha(), b = await s.senha();
    assert.equal(a.j.etapa, 'codigo'); assert.ok(!('segredo' in a.j), 'depois de ativo o segredo nunca mais é enviado');
    assert.equal((await s.api('codigo', { codigo: totp(u.segredo, p) }, a.cookie)).s, 200);
    nega(await s.api('codigo', { codigo: totp(u.segredo, p) }, b.cookie), 401, 'codigo');
    nega(await s.api('codigo', { codigo: totp(u.segredo, p - 1) }, b.cookie), 401, 'codigo');
  });

  test('código velho (2 min) é recusado', async () => {
    s.folga();
    nega(await s.api('codigo', { codigo: totp(u.segredo, passoAtual() - 4) }, (await s.senha()).cookie), 401, 'codigo');
  });

  test('5 códigos errados bloqueiam, mesmo refazendo a senha e com o código certo', async () => {
    s.folga();
    for (let i = 0; i < 5; i++) nega(await s.api('codigo', { codigo: 'AAAA-AAAA-AAA' + (i + 2) }, (await s.senha()).cookie), 401, 'codigo');
    nega(await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, (await s.senha()).cookie), 429, 'tentativas');
    nega(await s.api('codigo', { codigo: u.recuperacao[9] }, (await s.senha()).cookie), 429, 'tentativas');
  });

  test('código de recuperação entra uma vez só, com ou sem hífen', async () => {
    s.folga();
    const r = await s.api('codigo', { codigo: u.recuperacao[0].toLowerCase().replaceAll('-', '') }, (await s.senha()).cookie);
    assert.equal(r.s, 200, r.t); assert.equal(r.j.recuperacaoRestantes, 9);
    nega(await s.api('codigo', { codigo: u.recuperacao[0] }, (await s.senha()).cookie), 401, 'codigo');
  });

  test('troca de celular: exige código de recuperação, derruba sessões antigas e invalida o aplicativo antigo', async () => {
    s.folga();
    const ck = u.cookie; assert.equal((await s.api('session', undefined, ck)).s, 200);
    // com o código do aplicativo, "trocar" não abre o cadastro
    const normal = await s.api('codigo', { codigo: totp(u.segredo, passoAtual()), trocar: true }, (await s.senha()).cookie);
    assert.ok(normal.j.user && !normal.j.segredo);
    const t = await s.api('codigo', { codigo: u.recuperacao[1], trocar: true }, (await s.senha()).cookie);
    assert.equal(t.j.etapa, 'cadastro'); assert.notEqual(t.j.segredo, u.segredo);
    assert.equal((await s.api('session', undefined, ck)).s, 200, 'nada muda antes de confirmar o novo');
    const f = await s.api('codigo', { codigo: totp(t.j.segredo, passoAtual()) }, t.cookie);
    assert.equal(f.s, 200, f.t); assert.equal(f.j.recuperacao.length, 10);
    nega(await s.api('session', undefined, ck), 401, 'sessao');
    s.folga();
    nega(await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, (await s.senha()).cookie), 401, 'codigo');
    nega(await s.api('codigo', { codigo: u.recuperacao[2] }, (await s.senha()).cookie), 401, 'codigo');
    u = { ...u, segredo: t.j.segredo, recuperacao: f.j.recuperacao, cookie: f.cookie };
  });

  test('segredo cifrado de um usuário não serve em outro', async () => {
    s.folga();
    s.sql("INSERT INTO users (login, senha_hash, criado_em, totp_segredo) SELECT 'outra', senha_hash, 1, totp_segredo FROM users WHERE login = 'dona'");
    const r = await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, (await s.senha('outra')).cookie);
    assert.equal(r.s, 500); assert.ok(!r.t.includes('chave_2fa'), 'erro sem detalhes');
  });

  test('prazo entre senha e código e validade da sessão', async () => {
    s.folga();
    const arq = ck => join(s.dir, 'sess', 'sess_' + ck.split('=')[1]);
    const mexer = (ck, campo, seg) => { const f = arq(ck); writeFileSync(f, readFileSync(f, 'utf8').replace(new RegExp(`${campo}\\|i:(\\d+)`), (_, n) => `${campo}|i:${n - seg}`)); };
    const l = await s.senha(); mexer(l.cookie, 'pre_em', 601);
    nega(await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, l.cookie), 401, 'sessao');
    for (const [campo, seg] of [['visto', 7 * 86400 + 60], ['criada', 30 * 86400 + 60]]) {
      s.folga();
      const e = await s.api('codigo', { codigo: totp(u.segredo, passoAtual()) }, (await s.senha()).cookie);
      assert.equal((await s.api('session', undefined, e.cookie)).s, 200);
      mexer(e.cookie, campo, seg);
      nega(await s.api('session', undefined, e.cookie), 401, 'sessao');
    }
  });
});

describe('sessão, cookies e acesso', { skip, concurrency: false }, () => {
  const s = new Servidor(); let u;
  before(async () => { await s.subir(); await s.criar(); u = await s.cadastrar(); });
  after(() => s.descer());

  test('fora de localhost o cookie é __Host-, Secure, HttpOnly e Strict, mesmo se o PHP não vir HTTPS', async () => {
    s.folga();
    const r = await s.api('login', { login: 'dona', senha: SENHA }, undefined, { Host: 'adv.exemplo.com.br' });
    assert.ok(r.set.length); for (const c of r.set) assert.match(c, /^__Host-TTSESSID=[^;]+;.*path=\/; secure; HttpOnly; SameSite=Strict/i);
    assert.ok(!r.set.some(c => /domain=/i.test(c)));
  });

  test('id de sessão inventado é trocado (sem fixação)', async () => {
    s.folga();
    const r = await s.api('login', { login: 'dona', senha: SENHA }, 'TTSESSID=' + 'a'.repeat(32));
    assert.ok(r.cookie.startsWith('TTSESSID=') && !r.cookie.includes('a'.repeat(32)));
  });

  test('um usuário não lê nem altera o que é de outro', async () => {
    s.folga();
    const e = { id: 'registro-da-dona', data: '2026-12-01', inicio: '09:00', fim: '10:00', processo: 'segredo-da-dona', atividade: 'a', subiu: false, updatedAt: 1000, deleted: false };
    assert.equal((await s.api('sync', { ...SYNC, entries: [e] }, u.cookie)).s, 200);
    s.sql("INSERT INTO users (login, senha_hash, criado_em) SELECT 'intrusa', senha_hash, 1 FROM users WHERE login = 'dona'");
    const i = await s.cadastrar('intrusa');
    const r = await s.api('sync', { ...SYNC, entries: [{ ...e, processo: 'invadido', updatedAt: 2000 }] }, i.cookie);
    assert.equal(r.s, 200); assert.ok(!r.t.includes('segredo-da-dona'));
    assert.equal((await s.api('sync', SYNC, u.cookie)).j.entries[0].processo, 'segredo-da-dona');
  });

  test('POST sem X-Requested-With é recusado em todas as rotas (CSRF)', async () => {
    for (const rota of ['login', 'codigo', 'logout', 'sync', 'setup']) nega(await s.api(rota, {}, u.cookie, { 'X-Requested-With': '' }), 403, 'proibido');
  });

  test('quebra de linha escondida em id, data ou hora é recusada', async () => {
    const e = { id: 'abcdefgh', data: '2026-12-01', inicio: '09:00', fim: '10:00', processo: 'p', atividade: 'a', subiu: false, updatedAt: 1000, deleted: false };
    for (const c of ['id', 'data', 'inicio', 'fim']) nega(await s.api('sync', { ...SYNC, entries: [{ ...e, [c]: e[c] + '\n' }] }, u.cookie), 400, 'invalido');
  });

  test('rotas abertas recusam corpo grande', async () => {
    for (const rota of ['login', 'codigo', 'setup']) nega(await s.api(rota, JSON.stringify({ x: 'a'.repeat(20000) })), 413, 'grande');
  });

  test('limite de login: 5 erros, e o pedido bloqueado não renova o bloqueio', async () => {
    s.folga();
    for (let i = 0; i < 5; i++) nega(await s.api('login', { login: 'dona', senha: 'errada' + i }), 401, 'credenciais');
    const n = () => s.sql('SELECT COUNT(*) n FROM login_attempts')[0].n, antes = n();
    nega(await s.api('login', { login: 'dona', senha: SENHA }), 429, 'tentativas');
    assert.equal(n(), antes);
    s.folga();
  });

  test('login inexistente e senha errada respondem igual', async () => {
    s.folga();
    const a = await s.api('login', { login: 'dona', senha: 'errada' }), b = await s.api('login', { login: 'naoexiste', senha: 'errada' });
    assert.equal(a.t, b.t); assert.equal(a.s, b.s);
    s.folga();
  });

  test('a página e a API mandam os cabeçalhos de segurança', async () => {
    const p = await s.pedir('GET', '/'), csp = p.h['content-security-policy'];
    assert.match(csp, /default-src 'none'/); assert.match(csp, /script-src 'self';/); assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(p.h['x-content-type-options'], 'nosniff'); assert.equal(p.h['x-frame-options'], 'DENY');
    const a = await s.api('session');
    assert.equal(a.h['cache-control'], 'no-store'); assert.match(a.h['content-security-policy'], /default-src 'none'/); assert.ok(!a.h['x-powered-by']);
  });

  test('a página não tem script embutido nem atributo on…=, que a política bloquearia', () => {
    const h = readFileSync(join(RAIZ, 'public/index.html'), 'utf8');
    assert.ok(!/<script(?![^>]*\ssrc=)/i.test(h)); assert.ok(!/<[^>]+\son[a-z]+=/i.test(h)); assert.ok(!/(src|href)="https?:\/\/(?!www\.linkedin\.com)/i.test(h));
  });
});

describe('servidor mal configurado', { skip, concurrency: false }, () => {
  test('sem chave_2fa ninguém entra e o usuário inicial não é criado', async () => {
    const s = new Servidor();
    try {
      await s.subir({ chave_2fa: '' });
      nega(await s.api('login', { login: 'dona', senha: SENHA }), 500, 'config');
      nega(await s.api('setup', { token: SETUP, login: 'dona', senha: SENHA }), 500, 'config');
      assert.equal(s.sql('SELECT COUNT(*) n FROM users')[0].n, 0);
    } finally { await s.descer(); }
  });

  test('setup e export ficam desligados com o token vazio', async () => {
    const s = new Servidor();
    try {
      await s.subir({ setup_token: '', export_token: '' });
      nega(await s.api('setup', { token: '', login: 'dona', senha: SENHA }), 403, 'proibido');
      nega(await s.api('export', undefined, undefined, { 'X-Export-Token': '' }), 403, 'proibido');
    } finally { await s.descer(); }
  });

  test('banco fora do ar: 500 sem caminho nem detalhe', async () => {
    const s = new Servidor();
    try {
      await s.subir({ db: { driver: 'mysql', host: '127.0.0.1', porta: 1, banco: 'x', usuario: 'usuario-secreto', senha: 'senha-secreta' } });
      const r = await s.api('login', { login: 'dona', senha: SENHA });
      nega(r, 500, 'interno'); assert.ok(!/secret|PDO|SQL|\.php|[A-Z]:\\|\/home/i.test(r.t), r.t);
    } finally { await s.descer(); }
  });
});

describe('IP atrás da Cloudflare', { skip, concurrency: false }, () => {
  const ip = (remoto, cf) => spawnSync(PHP, [...EXT, '-r', 'define("TT_API",1);require $argv[1];$_SERVER["REMOTE_ADDR"]=$argv[2];if($argv[3]!=="")$_SERVER["HTTP_CF_CONNECTING_IP"]=$argv[3];$_SERVER["HTTP_X_FORWARDED_FOR"]="9.9.9.9";echo http_ip();', join(RAIZ, 'public/api/lib/http.php'), remoto, cf], { encoding: 'utf8' }).stdout;
  test('cabeçalho só vale vindo da Cloudflare', () => {
    assert.equal(ip('172.70.1.2', '201.10.20.30'), '201.10.20.30');
    assert.equal(ip('201.1.1.1', '8.8.8.8'), '201.1.1.1', 'cabeçalho inventado é ignorado');
    assert.equal(ip('172.72.0.1', '8.8.8.8'), '172.72.0.1', 'logo depois do fim da faixa 172.64.0.0/13');
    assert.equal(ip('172.70.1.2', 'lixo'), '172.70.1.2');
    assert.equal(ip('2606:4700::1', '2804:14c:1:2:3:4:5:6'), '2804:14c:1:2::/64');
  });
});

describe('interface e arquivos', () => {
  test('CSV não leva fórmula para o Excel', () => {
    for (const v of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', ' =HYPERLINK("x")']) assert.ok(csvTexto(v).startsWith(`"'`), v);
    assert.equal(csvTexto('0001234-56.2026.8.26.0100'), '"0001234-56.2026.8.26.0100"');
    assert.equal(csvTexto('a "b"; c'), '"a ""b""; c"');
  });
  test('CSV do backup usa a mesma regra', { skip }, () => {
    const r = spawnSync(PHP, [...EXT, '-r', 'define("TT_API",1);require $argv[1];echo exp_csv([["data"=>"2026-12-01","inicio"=>"09:00","fim"=>"10:00","horas"=>1,"processo"=>"=cmd|x","atividade"=>"0001-2","subiu"=>true]]);', join(RAIZ, 'public/api/lib/exportar.php')], { encoding: 'utf8' });
    assert.ok(r.stdout.includes(`"'=cmd|x";"0001-2"`), r.stdout + r.stderr);
  });
  test('servidor fora do ar não vira demonstração', () => {
    for (const st of [0, 403, 500, 502, 503, 521]) assert.equal(semServidor('https:', st, null), false, String(st));
    assert.equal(semServidor('https:', 404, { erro: 'rota' }), false);
    assert.equal(semServidor('https:', 404, null), true); assert.equal(semServidor('file:', 0, null), true);
  });
  test('SheetJS sem as falhas conhecidas (0.20.2 ou mais nova)', () => {
    const v = readFileSync(join(RAIZ, 'public/assets/vendor/xlsx.full.min.js'), 'utf8').match(/\.version\s*=\s*"(\d+)\.(\d+)\.(\d+)"/);
    assert.ok(v && (+v[1] > 0 || +v[2] > 20 || (+v[2] === 20 && +v[3] >= 2)), v && v[0]);
  });
  test('migração e schema.sql criam a mesma estrutura do 2FA', () => {
    const sch = readFileSync(join(RAIZ, 'database/schema.sql'), 'utf8'), mig = readFileSync(join(RAIZ, 'database/migrations/001_2fa.sql'), 'utf8');
    for (const c of ['sessao_ver', 'totp_segredo', 'totp_ativo_em', 'totp_ultimo']) assert.ok(sch.includes(c) && mig.includes(c), c);
    const t = x => x.replace(/\r/g, '').match(/CREATE TABLE IF NOT EXISTS recovery_codes[\s\S]*?;/)[0]; assert.equal(t(sch), t(mig));
  });
  test('nenhum segredo dentro de public/', () => {
    for (const f of readdirSync(join(RAIZ, 'public'), { recursive: true })) assert.ok(!/\.(sqlite|sql|bak|env|log)$|error_log$/i.test(String(f)), String(f));
  });
});
