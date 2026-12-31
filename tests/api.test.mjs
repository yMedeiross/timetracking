// Testes de integração HTTP da API, escritos a partir de docs/api.md.
//
// Como rodar (banco VAZIO, sem nenhum usuário):
//   TT_API=http://localhost:8091/ TT_SETUP_TOKEN=<setup_token> TT_EXPORT_TOKEN=<export_token> node --test tests/api.test.mjs
//
// TT_API é o endereço da página (a pasta que contém "api/"). Sem TT_API a suíte é pulada.
// A suíte cria o próprio usuário, grava dados e, no fim, estoura o limite de tentativas
// de login: rode só contra um servidor de desenvolvimento e zere o banco antes de repetir.
import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { totp, esperarPasso } from './totp.mjs';

const BASE = (process.env.TT_API || '').trim();
const SETUP_TOKEN = process.env.TT_SETUP_TOKEN || '';
const EXPORT_TOKEN = process.env.TT_EXPORT_TOKEN || '';

const skip = !BASE
  ? 'defina TT_API (ex.: http://localhost:8091/), TT_SETUP_TOKEN e TT_EXPORT_TOKEN para rodar contra um servidor com banco vazio; veja tests/README.md'
  : !SETUP_TOKEN
    ? 'defina TT_SETUP_TOKEN com o setup_token do config.php do servidor de teste'
    : false;

const raiz = BASE.endsWith('/') ? BASE : BASE + '/';
const url = rota => new URL('api/' + rota, raiz).href;
const XRW = { 'X-Requested-With': 'TimeTracking' };

/* ---------- cliente HTTP mínimo, com pote de cookies manual ---------- */
class Cliente {
  cookies = new Map();
  atributos = []; // linhas Set-Cookie recebidas, para conferir as flags

  guardar(res) {
    for (const linha of res.headers.getSetCookie()) {
      const [par, ...attrs] = linha.split(';').map(s => s.trim());
      const i = par.indexOf('='), nome = par.slice(0, i), valor = par.slice(i + 1);
      const a = Object.fromEntries(attrs.map(x => { const j = x.indexOf('='); return j < 0 ? [x.toLowerCase(), true] : [x.slice(0, j).toLowerCase(), x.slice(j + 1)]; }));
      const expirou = a['max-age'] !== undefined ? Number(a['max-age']) <= 0 : a.expires ? Date.parse(a.expires) <= Date.now() : false;
      if (expirou || valor === '' || valor === 'deleted') this.cookies.delete(nome);
      else { this.cookies.set(nome, valor); this.atributos.push({ nome, ...a }); }
    }
  }

  async pedir(metodo, rota, { corpo, bruto, headers = {}, semCookie = false } = {}) {
    const h = { Accept: 'application/json', ...headers };
    if (!semCookie && this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let body;
    if (bruto !== undefined) { body = bruto; h['Content-Type'] = 'application/json'; }
    else if (corpo !== undefined) { body = JSON.stringify(corpo); h['Content-Type'] = 'application/json'; }
    const res = await fetch(url(rota), { method: metodo, headers: h, body, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    this.guardar(res);
    const texto = await res.text();
    let json = null;
    try { json = texto ? JSON.parse(texto) : null; } catch { /* resposta não JSON */ }
    return { status: res.status, json, texto, headers: res.headers };
  }

  get(rota, opts) { return this.pedir('GET', rota, opts); }
  post(rota, corpo, opts = {}) { return this.pedir('POST', rota, { corpo, ...opts, headers: { ...XRW, ...opts.headers } }); }
  // POST sem o cabeçalho X-Requested-With
  postCru(rota, corpo, opts = {}) { return this.pedir('POST', rota, { corpo, ...opts }); }
}

// login completo: senha e, em seguida, código. No primeiro acesso cadastra o aplicativo e guarda o segredo.
let segredo = null, ultimoPasso = 0, recuperacao = [];
async function entrar(cli) {
  const j = ok(await cli.post('login', { login: LOGIN, senha: SENHA }));
  assert.ok(!j.user, 'a senha sozinha não devolve sessão');
  assert.equal(j.etapa, segredo ? 'codigo' : 'cadastro');
  if (!segredo) segredo = j.segredo;
  ultimoPasso = await esperarPasso(ultimoPasso);
  const r = ok(await cli.post('codigo', { codigo: totp(segredo, ultimoPasso) }));
  if (r.recuperacao) recuperacao = r.recuperacao;
  return r;
}

const resumo = r => `status ${r.status}, corpo ${r.texto.slice(0, 300) || '(vazio)'}`;

function erro(r, status, codigo) {
  assert.equal(r.status, status, `esperava ${status} ${codigo}; ${resumo(r)}`);
  assert.ok(r.json && typeof r.json === 'object', `erro deve vir em JSON; ${resumo(r)}`);
  assert.equal(r.json.erro, codigo, resumo(r));
  assert.equal(typeof r.json.mensagem, 'string', 'erro traz "mensagem"');
  assert.ok(r.json.mensagem.length > 0, '"mensagem" não pode ser vazia');
}

function ok(r, status = 200) {
  assert.equal(r.status, status, `esperava ${status}; ${resumo(r)}`);
  return r.json;
}

/* ---------- dados de teste ---------- */
const LOGIN = 'teste' + randomBytes(4).toString('hex');
const SENHA = 'S3nha-' + randomBytes(9).toString('hex');
const T0 = Date.now() - 10 * 60 * 1000; // carimbos sempre no passado recente
let relogio = T0;
const agora = () => (relogio += 1000);

const CAMPOS = ['id', 'data', 'inicio', 'fim', 'processo', 'atividade', 'subiu', 'updatedAt', 'deleted'];
const so = (o, campos) => Object.fromEntries(campos.map(c => [c, o[c]]));
const lanc = (extra = {}) => ({
  id: randomUUID(), data: '2026-12-30', inicio: '09:00', fim: '10:30',
  processo: '0001234-56.2026.8.26.0100', atividade: 'Peticionamento', subiu: false,
  updatedAt: agora(), deleted: false, ...extra,
});

let errados = 0;                // logins errados feitos pela suíte (contam para o limite por IP)
const c = new Cliente();        // sessão principal
let rev = 0;                    // último rev recebido
const sync = (corpo = {}, cli = c) => cli.post('sync', { since: rev, entries: [], folgas: [], config: null, ...corpo });
async function syncOk(corpo) {
  const j = ok(await sync(corpo));
  assert.equal(typeof j.rev, 'number', 'rev é número');
  assert.ok(Array.isArray(j.entries) && Array.isArray(j.folgas), 'entries e folgas são listas');
  assert.ok(j.config && typeof j.config === 'object', 'config sempre presente');
  assert.ok(j.rev >= rev, 'rev nunca diminui');
  rev = j.rev;
  return j;
}
const achar = (lista, id) => lista.find(e => e.id === id);
// estado completo do servidor, como um aparelho novo veria
const tudo = async () => ok(await sync({ since: 0 }));

describe('API', { skip, concurrency: false }, () => {
  before(async () => {
    try { await new Cliente().get('session'); }
    catch (e) { throw new Error(`não consegui falar com ${url('session')}: ${e.cause?.code || e.message}`); }
  });

  /* ================= setup ================= */
  describe('setup', { concurrency: false }, () => {
    test('banco começa vazio: ninguém tem sessão', async () => {
      erro(await new Cliente().get('session'), 401, 'sessao');
    });

    test('token errado → 403 proibido', async () => {
      erro(await new Cliente().post('setup', { token: SETUP_TOKEN + 'x', login: LOGIN, senha: SENHA }), 403, 'proibido');
      erro(await new Cliente().post('setup', { token: '', login: LOGIN, senha: SENHA }), 403, 'proibido');
    });

    test('sem X-Requested-With → 403 proibido', async () => {
      erro(await new Cliente().postCru('setup', { token: SETUP_TOKEN, login: LOGIN, senha: SENHA }), 403, 'proibido');
    });

    test('senha com menos de 10 caracteres → 400 invalido', async () => {
      erro(await new Cliente().post('setup', { token: SETUP_TOKEN, login: LOGIN, senha: '123456789' }), 400, 'invalido');
    });

    test('nenhuma das tentativas recusadas criou usuário', async () => {
      erro(await new Cliente().post('login', { login: LOGIN, senha: '123456789' }), 401, 'credenciais');
      errados++;
    });

    test('token certo → 201', async () => {
      const r = await new Cliente().post('setup', { token: SETUP_TOKEN, login: LOGIN, senha: SENHA });
      assert.equal(r.status, 201, `o banco precisa estar vazio para esta suíte; ${resumo(r)}`);
    });

    test('segunda vez → 403 proibido, mesmo com o token certo', async () => {
      erro(await new Cliente().post('setup', { token: SETUP_TOKEN, login: LOGIN + 'b', senha: SENHA }), 403, 'proibido');
      erro(await new Cliente().post('setup', { token: SETUP_TOKEN, login: LOGIN, senha: SENHA }), 403, 'proibido');
    });
  });

  /* ================= sessão e login ================= */
  describe('sessão e login', { concurrency: false }, () => {
    test('sem login: GET session → 401 sessao', async () => {
      erro(await new Cliente().get('session'), 401, 'sessao');
    });

    test('sem login: POST sync → 401 sessao', async () => {
      erro(await sync({ since: 0 }, new Cliente()), 401, 'sessao');
    });

    test('cookie inventado não vale como sessão', async () => {
      const falso = new Cliente();
      for (const nome of ['PHPSESSID', 'tt_session', 'session']) falso.cookies.set(nome, randomBytes(16).toString('hex'));
      erro(await falso.get('session'), 401, 'sessao');
    });

    test('senha errada → 401 credenciais', async () => {
      const x = new Cliente();
      erro(await x.post('login', { login: LOGIN, senha: SENHA + 'x' }), 401, 'credenciais');
      errados++;
      erro(await x.get('session'), 401, 'sessao');
    });

    test('POST login sem X-Requested-With → 403 proibido, e não cria sessão', async () => {
      const x = new Cliente();
      erro(await x.postCru('login', { login: LOGIN, senha: SENHA }), 403, 'proibido');
      erro(await x.get('session'), 401, 'sessao');
    });

    test('X-Requested-With com outro valor → 403 proibido', async () => {
      erro(await new Cliente().postCru('login', { login: LOGIN, senha: SENHA }, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }), 403, 'proibido');
    });

    test('corpo que não é JSON → 400 invalido', async () => {
      erro(await new Cliente().pedir('POST', 'login', { bruto: '{login:', headers: XRW }), 400, 'invalido');
    });

    test('senha e código certos → 200 com user e instancia', async () => {
      const j = await entrar(c);
      assert.equal(j.user.login, LOGIN);
      assert.ok(Number.isInteger(j.user.id), 'user.id é inteiro');
      assert.equal(typeof j.instancia.nomeApp, 'string');
      assert.ok(j.instancia.nomeApp.length > 0);
      assert.ok(Array.isArray(j.instancia.atividades));
      assert.ok(j.instancia.atividades.every(a => typeof a === 'string'));
      assert.ok(!('senha' in j.user) && !('hash' in j.user) && !/senha|hash|password/i.test(JSON.stringify(j)), 'nada de senha na resposta');
    });

    test('cookie de sessão é HttpOnly e SameSite=Strict', async () => {
      assert.ok(c.cookies.size >= 1, 'o login deve deixar um cookie de sessão');
      for (const a of c.atributos) {
        assert.equal(a.httponly, true, `cookie ${a.nome} sem HttpOnly`);
        assert.equal(String(a.samesite).toLowerCase(), 'strict', `cookie ${a.nome} sem SameSite=Strict`);
        if (raiz.startsWith('https:')) assert.equal(a.secure, true, `cookie ${a.nome} sem Secure em HTTPS`);
      }
    });

    test('GET session com o cookie → 200 igual ao login', async () => {
      const j = ok(await c.get('session'));
      assert.equal(j.user.login, LOGIN);
      assert.ok(j.instancia && Array.isArray(j.instancia.atividades));
    });

    test('a sessão depende do cookie', async () => {
      erro(await c.get('session', { semCookie: true }), 401, 'sessao');
    });

    test('logado, POST sync sem X-Requested-With → 403 proibido', async () => {
      erro(await c.postCru('sync', { since: 0, entries: [], folgas: [], config: null }), 403, 'proibido');
    });
  });

  /* ================= sync: lançamentos ================= */
  describe('sync de lançamentos', { concurrency: false }, () => {
    const a = lanc();
    let revAntesDeEditar = 0, revAntesDeRemover = 0;

    test('since 0 em banco vazio', async () => {
      const j = await syncOk({ since: 0 });
      assert.deepEqual(j.entries, []);
      assert.deepEqual(j.folgas, []);
      assert.ok(j.rev >= 0);
    });

    test('criar lançamento: volta na resposta e o rev cresce', async () => {
      const antes = rev;
      const j = await syncOk({ entries: [a] });
      assert.ok(j.rev > antes, `rev deveria crescer (antes ${antes}, depois ${j.rev})`);
      assert.equal(j.entries.length, 1);
      assert.deepEqual(so(j.entries[0], CAMPOS), a, 'os tipos também contam: subiu/deleted booleanos, updatedAt número');
      assert.ok(!('horas' in j.entries[0]), '"horas" não trafega');
      revAntesDeEditar = antes;
    });

    test('since atual devolve listas vazias e o mesmo rev', async () => {
      const antes = rev;
      const j = await syncOk();
      assert.deepEqual(j.entries, []);
      assert.deepEqual(j.folgas, []);
      assert.equal(j.rev, antes);
    });

    test('since 0 devolve tudo de novo', async () => {
      const j = await tudo();
      assert.equal(j.entries.length, 1);
      assert.deepEqual(so(j.entries[0], CAMPOS), a);
      assert.equal(j.rev, rev);
    });

    test('editar com updatedAt maior vence', async () => {
      const antes = rev;
      Object.assign(a, { fim: '11:00', atividade: 'Análise dos autos', subiu: true, updatedAt: agora() });
      const j = await syncOk({ entries: [a] });
      assert.ok(j.rev > antes);
      assert.deepEqual(so(achar(j.entries, a.id), CAMPOS), a);
      assert.deepEqual(so(achar((await tudo()).entries, a.id), CAMPOS), a);
    });

    test('updatedAt menor é ignorado e a resposta traz a versão guardada', async () => {
      const velho = { ...a, atividade: 'Versão antiga', subiu: false, updatedAt: a.updatedAt - 5000 };
      // since anterior à edição: a versão guardada volta em qualquer leitura do contrato
      const j = ok(await sync({ since: revAntesDeEditar, entries: [velho] }));
      assert.deepEqual(so(achar(j.entries, a.id), CAMPOS), a);
      assert.deepEqual(so(achar((await tudo()).entries, a.id), CAMPOS), a);
    });

    test('updatedAt menor com since atual: a versão antiga nunca volta', async () => {
      const j = ok(await sync({ entries: [{ ...a, atividade: 'Outra antiga', updatedAt: a.updatedAt - 9000 }] }));
      // o contrato não deixa claro se o registro ignorado volta quando since já é o atual;
      // se voltar, tem de ser a versão guardada
      const veio = achar(j.entries, a.id);
      if (veio) assert.deepEqual(so(veio, CAMPOS), a);
      rev = Math.max(rev, j.rev);
      assert.deepEqual(so(achar((await tudo()).entries, a.id), CAMPOS), a);
    });

    test('updatedAt igual ao guardado grava (maior ou igual)', async () => {
      const igual = { ...a, atividade: 'Mesmo carimbo' };
      const j = await syncOk({ entries: [igual] });
      assert.deepEqual(so(achar(j.entries, a.id), CAMPOS), igual);
      Object.assign(a, igual);
    });

    test('vários lançamentos no mesmo envio, com conflitos independentes', async () => {
      const b = lanc({ inicio: '13:00', fim: '14:00' }), d = lanc({ data: '2026-12-29' });
      const j = await syncOk({ entries: [b, d, { ...a, atividade: 'Perde', updatedAt: a.updatedAt - 1 }] });
      assert.deepEqual(so(achar(j.entries, b.id), CAMPOS), b);
      assert.deepEqual(so(achar(j.entries, d.id), CAMPOS), d);
      const t = await tudo();
      assert.equal(t.entries.length, 3);
      assert.equal(achar(t.entries, a.id).atividade, 'Mesmo carimbo');
    });

    test('updatedAt no futuro (mais de 5 min) é rebaixado para agora', async () => {
      const antes = Date.now();
      const f = lanc({ updatedAt: antes + 60 * 60 * 1000 });
      const j = await syncOk({ entries: [f] });
      const g = achar(j.entries, f.id);
      assert.ok(g, 'o lançamento foi guardado');
      assert.ok(g.updatedAt <= Date.now() + 5 * 60 * 1000 + 5000, `updatedAt deveria ser rebaixado, veio ${g.updatedAt - antes} ms à frente`);
      assert.ok(g.updatedAt >= antes - 5 * 60 * 1000, 'rebaixado para agora, não para o passado distante');
      // remove para não atrapalhar as contagens seguintes
      await syncOk({ entries: [{ ...g, deleted: true, updatedAt: g.updatedAt }] });
    });

    test('deleted: true aparece para quem sincroniza com since antigo', async () => {
      revAntesDeRemover = rev;
      Object.assign(a, { deleted: true, updatedAt: agora() });
      const j = await syncOk({ entries: [a] });
      assert.equal(achar(j.entries, a.id).deleted, true);
      // outro aparelho, que parou no rev anterior
      const outro = ok(await sync({ since: revAntesDeRemover }));
      assert.deepEqual(so(achar(outro.entries, a.id), CAMPOS), a);
      // aparelho novo também recebe o removido (o registro continua existindo)
      assert.equal(achar((await tudo()).entries, a.id).deleted, true);
    });

    test('depois de remover, since atual devolve listas vazias', async () => {
      const j = await syncOk();
      assert.deepEqual(j.entries, []);
      assert.deepEqual(j.folgas, []);
    });

    test('removido pode voltar com updatedAt maior', async () => {
      Object.assign(a, { deleted: false, atividade: 'Peticionamento', updatedAt: agora() });
      const j = await syncOk({ entries: [a] });
      assert.deepEqual(so(achar(j.entries, a.id), CAMPOS), a);
    });

    test('since maior que o rev do servidor não quebra', async () => {
      const j = ok(await sync({ since: rev + 1000 }));
      // banco restaurado: since à frente do servidor vale como 0 e volta tudo
      assert.ok(j.entries.length > 0);
      assert.equal(j.rev, rev);
    });
  });

  /* ================= sync: folgas e config ================= */
  describe('sync de folgas e config', { concurrency: false }, () => {
    const folga = { data: '2026-12-31', motivo: 'Ponte', updatedAt: agora(), deleted: false };
    const F = ['data', 'motivo', 'updatedAt', 'deleted'];
    const porData = (l, d) => l.find(x => x.data === d);

    test('criar folga', async () => {
      const antes = rev;
      const j = await syncOk({ folgas: [folga] });
      assert.ok(j.rev > antes);
      assert.deepEqual(so(porData(j.folgas, folga.data), F), folga);
      assert.deepEqual(j.entries, [], 'só a folga mudou');
    });

    test('a chave da folga é a data: reenviar a mesma data atualiza, não duplica', async () => {
      Object.assign(folga, { motivo: 'Recesso', updatedAt: agora() });
      await syncOk({ folgas: [folga] });
      const t = await tudo();
      assert.equal(t.folgas.filter(x => x.data === folga.data).length, 1);
      assert.deepEqual(so(porData(t.folgas, folga.data), F), folga);
    });

    test('folga com updatedAt menor é ignorada', async () => {
      const antes = rev;
      ok(await sync({ since: antes, folgas: [{ ...folga, motivo: 'Antigo', updatedAt: folga.updatedAt - 5000 }] }));
      assert.equal(porData((await tudo()).folgas, folga.data).motivo, 'Recesso');
    });

    test('remover folga: deleted chega a quem tem since antigo', async () => {
      const antes = rev;
      const outra = { data: '2026-12-24', motivo: 'Véspera de Natal', updatedAt: agora(), deleted: false };
      await syncOk({ folgas: [outra] });
      const meio = rev;
      Object.assign(outra, { deleted: true, updatedAt: agora() });
      await syncOk({ folgas: [outra] });
      assert.equal(porData(ok(await sync({ since: meio })).folgas, outra.data).deleted, true);
      assert.equal(porData(ok(await sync({ since: antes })).folgas, outra.data).deleted, true);
    });

    test('config: sempre presente, mesmo sem mudança', async () => {
      const j = await syncOk();
      assert.ok(j.config && typeof j.config === 'object' && !Array.isArray(j.config));
    });

    test('config: gravar e receber de volta', async () => {
      const cfg = { minimo: 100, meta: 150, nome: 'Usuária de Teste', updatedAt: agora() };
      const j = await syncOk({ config: cfg });
      assert.deepEqual(so(j.config, ['minimo', 'meta', 'nome', 'updatedAt']), cfg);
      assert.deepEqual(so((await tudo()).config, ['minimo', 'meta', 'nome', 'updatedAt']), cfg);
    });

    test('config com updatedAt menor é ignorada; config null não altera', async () => {
      const atual = (await tudo()).config;
      const j = ok(await sync({ config: { minimo: 1, meta: 2, nome: 'Antiga', updatedAt: atual.updatedAt - 5000 } }));
      assert.deepEqual(so(j.config, ['minimo', 'meta', 'nome']), so(atual, ['minimo', 'meta', 'nome']));
      rev = j.rev;
      assert.deepEqual(so((await syncOk({ config: null })).config, ['minimo', 'meta', 'nome']), so(atual, ['minimo', 'meta', 'nome']));
    });

    test('config com updatedAt maior vence', async () => {
      const cfg = { minimo: 120, meta: 140, nome: 'Teste "Aspas" & Cia', updatedAt: agora() };
      const j = await syncOk({ config: cfg });
      assert.deepEqual(so(j.config, ['minimo', 'meta', 'nome', 'updatedAt']), cfg);
    });
  });

  /* ================= validações ================= */
  describe('validações → 400 invalido', { concurrency: false }, () => {
    let antes;
    const casos = [
      ['data fora do formato', { data: '30/12/2026' }],
      ['data com mês 13', { data: '2026-13-01' }],
      ['data vazia', { data: '' }],
      ['hora inválida', { inicio: '25:00', fim: '26:00' }],
      ['hora fora do formato', { inicio: '9h', fim: '10h' }],
      ['fim igual ao início', { inicio: '09:00', fim: '09:00' }],
      ['fim menor que o início', { inicio: '10:00', fim: '09:59' }],
      ['processo vazio', { processo: '' }],
      ['processo com 121 caracteres', { processo: '1'.repeat(121) }],
      ['atividade vazia', { atividade: '' }],
      ['atividade com 301 caracteres', { atividade: 'a'.repeat(301) }],
      ['id curto demais', { id: 'abc' }],
      ['id com caractere proibido', { id: 'id com espaço e ç!' }],
      ['id com mais de 64 caracteres', { id: 'a'.repeat(65) }],
      ['id com injeção', { id: "aaaaaaaa' OR '1'='1" }],
      ['updatedAt que não é número', { updatedAt: 'ontem' }],
    ];

    before(async () => { if (!skip) antes = await tudo(); });

    for (const [nome, extra] of casos) {
      test(nome, async () => {
        erro(await sync({ entries: [lanc(extra)] }), 400, 'invalido');
      });
    }

    test('campo obrigatório ausente', async () => {
      const e = lanc(); delete e.processo;
      erro(await sync({ entries: [e] }), 400, 'invalido');
    });

    test('entries que não é lista', async () => {
      erro(await sync({ entries: 'tudo' }), 400, 'invalido');
    });

    test('corpo que não é JSON', async () => {
      erro(await c.pedir('POST', 'sync', { bruto: '{"since":0,', headers: XRW }), 400, 'invalido');
    });

    test('folga com data inválida', async () => {
      erro(await sync({ folgas: [{ data: '31-12-2026', motivo: 'x', updatedAt: agora(), deleted: false }] }), 400, 'invalido');
    });

    test('um registro inválido derruba o envio inteiro (transação)', async () => {
      const bom = lanc({ atividade: 'Não deveria ser gravado' });
      erro(await sync({ entries: [bom, lanc({ processo: '' })] }), 400, 'invalido');
      assert.equal(achar((await tudo()).entries, bom.id), undefined);
    });

    test('limites aceitos: processo com 120, atividade com 300, id com 8 e com 64 caracteres', async () => {
      const lim = [
        lanc({ processo: '9'.repeat(120), atividade: 'b'.repeat(300), id: 'A1b2-c3D' }),
        lanc({ id: 'f'.repeat(64), inicio: '00:00', fim: '23:59' }),
      ];
      const j = await syncOk({ entries: lim });
      for (const e of lim) assert.deepEqual(so(achar(j.entries, e.id), CAMPOS), e);
      // remove de novo
      await syncOk({ entries: lim.map(e => ({ ...e, deleted: true, updatedAt: agora() })) });
    });

    test('nada do que foi recusado ficou guardado', async () => {
      const depois = await tudo();
      const vivos = l => l.filter(e => !e.deleted).map(e => e.id).sort();
      assert.deepEqual(vivos(depois.entries), vivos(antes.entries));
      assert.equal(depois.folgas.length, antes.folgas.length);
    });
  });

  /* ================= limite de tamanho ================= */
  describe('limite de 2000 registros', { concurrency: false }, () => {
    // carimbo fixo e já removidos: não entram no export nem adiantam o relógio da suíte
    const lote = n => Array.from({ length: n }, (_, i) => ({
      id: `lote-${String(i).padStart(5, '0')}-${randomBytes(4).toString('hex')}`, data: '2026-12-01',
      inicio: '08:00', fim: '08:30', processo: `LOTE-${i}`, atividade: 'Carga de teste', subiu: false,
      updatedAt: T0, deleted: true,
    }));

    test('2001 registros → 413 grande, e nada é gravado', async () => {
      const muitos = lote(2001);
      erro(await sync({ entries: muitos }), 413, 'grande');
      const t = await tudo();
      assert.equal(achar(t.entries, muitos[0].id), undefined);
      assert.equal(achar(t.entries, muitos[2000].id), undefined);
    });

    test('2000 registros são aceitos', async () => {
      const antes = rev;
      const j = await syncOk({ entries: lote(2000) });
      assert.equal(j.entries.length, 2000);
      assert.ok(j.rev > antes);
    });
  });

  /* ================= texto hostil ================= */
  describe('texto guardado literalmente', { concurrency: false }, () => {
    const hostis = [
      lanc({ data: '2026-12-28', inicio: '08:00', fim: '09:00', processo: "'; DROP TABLE entries; --", atividade: `Robert'); DROP TABLE users;-- "aspas" 'simples' \`crase\`` }),
      lanc({ data: '2026-12-28', inicio: '09:00', fim: '09:30', processo: '" OR ""="', atividade: '<script>alert(1)</script> & <b>negrito</b> %s %d \\n \\ /* */ ; -- #' }),
      lanc({ data: '2026-12-28', inicio: '10:00', fim: '10:15', processo: 'Ação nº 1/2026 — São Paulo', atividade: 'Petição inicial: revisão, conferência e protocolo (ç ã é ü)' }),
      lanc({ data: '2026-12-28', inicio: '11:00', fim: '11:45', processo: 'linha1\nlinha2\ttab', atividade: '{"json":"dentro"} [1,2] null undefined 0' }),
    ];

    test('aspas, ponto e vírgula e DROP TABLE voltam iguais', async () => {
      const j = await syncOk({ entries: hostis });
      for (const e of hostis) assert.deepEqual(so(achar(j.entries, e.id), CAMPOS), e);
    });

    test('folga e config com texto hostil', async () => {
      const f = { data: '2026-12-23', motivo: `'; DELETE FROM folgas; -- "x"`, updatedAt: agora(), deleted: false };
      const cfg = { minimo: 120, meta: 140, nome: `O'Brien "Val" <b>`, updatedAt: agora() };
      const j = await syncOk({ folgas: [f], config: cfg });
      assert.equal(j.folgas.find(x => x.data === f.data).motivo, f.motivo);
      assert.equal(j.config.nome, cfg.nome);
    });

    test('nada quebrou: tudo continua lá e a API continua respondendo', async () => {
      const t = await tudo();
      for (const e of hostis) assert.deepEqual(so(achar(t.entries, e.id), CAMPOS), e);
      assert.ok(t.entries.length >= 2000, 'os lançamentos anteriores continuam existindo');
      assert.equal(ok(await c.get('session')).user.login, LOGIN);
    });

    test('caracteres fora do plano básico (emoji) também são guardados', async () => {
      const e = lanc({ data: '2026-12-27', processo: 'Emoji 1', atividade: 'Reunião com cliente 🙂 𝒜' });
      const j = await syncOk({ entries: [e] });
      assert.equal(achar(j.entries, e.id).atividade, e.atividade);
      await syncOk({ entries: [{ ...e, deleted: true, updatedAt: agora() }] });
    });

    test('login com tentativa de injeção → 401 credenciais', async () => {
      erro(await new Cliente().post('login', { login: `${LOGIN}' OR '1'='1`, senha: `' OR '1'='1` }), 401, 'credenciais');
      errados++;
    });
  });

  /* ================= export ================= */
  describe('export', { concurrency: false }, () => {
    const semToken = EXPORT_TOKEN ? false : 'defina TT_EXPORT_TOKEN com o export_token do config.php';

    test('sem token → 403 proibido', async () => {
      erro(await new Cliente().get('export'), 403, 'proibido');
    });

    test('sessão válida não substitui o token → 403 proibido', async () => {
      erro(await c.get('export'), 403, 'proibido');
    });

    test('token errado → 403 proibido', async () => {
      erro(await new Cliente().get('export', { headers: { 'X-Export-Token': (EXPORT_TOKEN || 'x') + 'x' } }), 403, 'proibido');
    });

    test('com token → 200 no formato do contrato', { skip: semToken }, async () => {
      // sem cookie: o export não usa sessão
      const j = ok(await new Cliente().get('export', { headers: { 'X-Export-Token': EXPORT_TOKEN } }));
      assert.equal(typeof j.geradoEm, 'string');
      assert.match(j.geradoEm, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, 'geradoEm em ISO 8601 com fuso');
      assert.ok(Math.abs(Date.parse(j.geradoEm) - Date.now()) < 10 * 60 * 1000, 'geradoEm é agora');
      assert.ok(Array.isArray(j.usuarios));
      assert.equal(j.usuarios.length, 1);

      const u = j.usuarios[0];
      assert.equal(u.login, LOGIN);
      assert.ok(!/senha|hash|password/i.test(Object.keys(u).join(' ')), 'export não leva senha');
      assert.deepEqual(so(u.config, ['minimo', 'meta']), { minimo: 120, meta: 140 });
      assert.equal(u.config.nome, `O'Brien "Val" <b>`);

      // só os não removidos, e iguais ao que o sync devolve
      const vivos = (await tudo()).entries.filter(e => !e.deleted);
      assert.equal(u.entries.length, vivos.length);
      assert.ok(u.entries.length >= 7);
      const min = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
      for (const e of u.entries) {
        const v = achar(vivos, e.id);
        assert.ok(v, `export trouxe ${e.id}, que está removido ou não existe`);
        for (const k of ['data', 'inicio', 'fim', 'processo', 'atividade', 'subiu']) assert.equal(e[k], v[k], `${k} de ${e.id}`);
        assert.equal(typeof e.horas, 'number');
        assert.ok(Math.abs(e.horas - (min(e.fim) - min(e.inicio)) / 60) < 0.006, `horas de ${e.id}: ${e.horas}`);
        assert.ok(!e.deleted, 'removidos não entram');
      }
      assert.equal(u.entries.find(e => e.inicio === '13:00' && e.fim === '14:00').horas, 1);
      assert.equal(u.entries.find(e => e.inicio === '10:00' && e.fim === '10:15').horas, 0.25);

      // ordenados por data e início
      const chave = e => `${e.data} ${e.inicio}`;
      const ordem = u.entries.map(chave);
      assert.deepEqual(ordem, [...ordem].sort(), 'entries ordenados por data e início');
      assert.ok(new Set(u.entries.map(e => e.data)).size >= 3, 'a ordenação foi testada com várias datas');

      // folgas: só as não removidas
      const folgasVivas = (await tudo()).folgas.filter(f => !f.deleted);
      assert.deepEqual(u.folgas.map(f => f.data).sort(), folgasVivas.map(f => f.data).sort());
      for (const f of u.folgas) assert.equal(f.motivo, folgasVivas.find(x => x.data === f.data).motivo);
      assert.ok(!u.folgas.some(f => f.data === '2026-12-24'), 'folga removida não entra');
    });

    test('texto hostil sai literal no export', { skip: semToken }, async () => {
      const u = ok(await new Cliente().get('export', { headers: { 'X-Export-Token': EXPORT_TOKEN } })).usuarios[0];
      assert.ok(u.entries.some(e => e.processo === "'; DROP TABLE entries; --"));
      assert.ok(u.entries.some(e => e.atividade.startsWith('<script>alert(1)</script>')));
    });
  });

  /* ================= logout ================= */
  describe('logout', { concurrency: false }, () => {
    test('sem X-Requested-With → 403 e a sessão continua', async () => {
      erro(await c.postCru('logout'), 403, 'proibido');
      ok(await c.get('session'));
    });

    test('logout → 204 sem corpo', async () => {
      const antigos = new Map(c.cookies);
      const r = await c.post('logout');
      assert.equal(r.status, 204, resumo(r));
      assert.equal(r.texto, '');
      c.antigos = antigos;
    });

    test('depois do logout: session e sync → 401 sessao', async () => {
      erro(await c.get('session'), 401, 'sessao');
      erro(await sync({ since: 0 }), 401, 'sessao');
    });

    test('o cookie antigo não ressuscita a sessão', async () => {
      const velho = new Cliente();
      velho.cookies = new Map(c.antigos);
      erro(await velho.get('session'), 401, 'sessao');
    });

    test('dá para entrar de novo e os dados continuam lá', async () => {
      const novo = new Cliente();
      await entrar(novo);
      const j = ok(await sync({ since: 0 }, novo));
      assert.ok(j.rev >= rev, 'o rev não volta atrás');
      assert.ok(j.entries.length >= 2000);
      assert.equal((await novo.post('logout')).status, 204);
    });
  });

  /* ================= limite de tentativas (por último: bloqueia o IP) ================= */
  describe('limite de tentativas de login', { concurrency: false }, () => {
    test('5 logins errados em 15 min → 429 tentativas', async () => {
      const outroLogin = 'naoexiste' + randomBytes(4).toString('hex'); // não trava o usuário real
      const x = new Cliente();
      let bloqueouNa = 0;
      for (let i = 1; i <= 6 && !bloqueouNa; i++) {
        const r = await x.post('login', { login: outroLogin, senha: 'senha-errada-' + i });
        if (r.status === 429) { erro(r, 429, 'tentativas'); bloqueouNa = i; }
        else erro(r, 401, 'credenciais');
      }
      assert.ok(bloqueouNa, 'depois de 5 logins errados seguidos, o próximo deveria dar 429');
      // "errados" conta as tentativas erradas feitas antes por este IP, com outros logins
      assert.ok(errados + bloqueouNa - 1 >= 4, `bloqueou cedo demais: na ${bloqueouNa}ª tentativa deste login (${errados} erradas antes, de outros logins)`);
      // continua bloqueado, mesmo com outra senha
      erro(await x.post('login', { login: outroLogin, senha: 'mais-uma' }), 429, 'tentativas');
    });
  });
});
