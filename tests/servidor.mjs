// Servidor PHP descartável para os testes. Banco: SQLite numa pasta temporária ou, com TT_MYSQL, um MySQL/MariaDB
// de teste com as tabelas de database/schema.sql (elas são ESVAZIADAS a cada uso; nunca aponte para produção):
//   TT_MYSQL='{"host":"127.0.0.1","porta":3399,"banco":"tt_teste","usuario":"root","senha":""}'
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totp, passoAtual } from './totp.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PHP = process.env.TT_PHP || 'php';
const MYSQL = process.env.TT_MYSQL ? { driver: 'mysql', ...JSON.parse(process.env.TT_MYSQL) } : null;
if (MYSQL && !(['127.0.0.1', 'localhost'].includes(MYSQL.host) && /teste/.test(MYSQL.banco))) throw new Error('TT_MYSQL: só banco local com "teste" no nome.');

// extensões: usa as já ligadas ou liga as que vêm na pasta "ext" do PHP para Windows
function extensoes() {
  const r = spawnSync(PHP, ['-r', 'echo PHP_BINARY, "\\n", implode(",", array_filter(["openssl","mbstring","pdo_sqlite","pdo_mysql"], fn($e) => !extension_loaded($e)));'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const [bin, faltam] = r.stdout.split('\n');
  if (!faltam) return [];
  const a = ['-d', 'extension_dir=' + join(dirname(bin), 'ext'), ...faltam.split(',').flatMap(e => ['-d', 'extension=' + e])];
  const t = spawnSync(PHP, [...a, '-r', 'echo extension_loaded("openssl") && extension_loaded("mbstring") && extension_loaded("pdo_sqlite") ? "ok" : "";'], { encoding: 'utf8' });
  return t.stdout === 'ok' ? a : null;
}
export const EXT = extensoes();
export const skip = EXT ? false : 'precisa do PHP com openssl, mbstring e pdo_sqlite (aponte outro com TT_PHP)';

export const SETUP = 's'.repeat(64), EXPORT = 'e'.repeat(64), SENHA = 'senha-certa-123';
const portaLivre = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

export class Servidor {
  async subir(cfg = {}, prepend = '') {
    if (MYSQL) for (const t of ['users', 'recovery_codes', 'revs', 'entries', 'folgas', 'config', 'snapshots', 'login_attempts']) this.sql('DELETE FROM ' + t);
    this.dir = mkdtempSync(join(tmpdir(), 'tt-seg-'));
    this.db = join(this.dir, 'b.sqlite');
    const c = { db: MYSQL || { driver: 'sqlite', arquivo: this.db }, export_token: EXPORT, setup_token: SETUP, chave_2fa: 'c'.repeat(64), sessao_dir: join(this.dir, 'sess'), ...cfg };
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
    const r = spawnSync(PHP, [...EXT, '-r', '$c=json_decode($argv[1],true);$d=is_array($c)?new PDO("mysql:host=$c[host];port=$c[porta];dbname=$c[banco];charset=utf8mb4",$c["usuario"],$c["senha"]):new PDO("sqlite:".$argv[1]);$d->setAttribute(3,2);$s=$d->prepare($argv[2]);$s->execute(json_decode($argv[3],true));echo json_encode($s->columnCount()?$s->fetchAll(2):[]);', MYSQL ? JSON.stringify(MYSQL) : this.db, sql, JSON.stringify(params)], { encoding: 'utf8' });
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
