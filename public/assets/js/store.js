'use strict';
/* ================= Estado, cache local e sincronização =================
   Contrato com o servidor: docs/api.md.
   - modo "servidor": o localStorage é o cache; o que muda entra numa fila persistida e vai por POST api/sync.
   - modo "demo": sem servidor (arquivo aberto direto, hospedagem estática); tudo fica só no localStorage. */
const ATIV_PADRAO = ['Avaliação Liminar', 'Acordo pós sentença', 'Revisão Liminar', 'Reunião Cliente', 'Pagamento acordo', 'Peticionamento',
  'Revisão do cálculo', 'Análise dos autos', 'Solicitação de provisão', 'Auxílio', 'Avaliar Cumprimento'];
let ATIVIDADES = ATIV_PADRAO.slice();
const NOME_APP_PADRAO = 'Time Tracking';

const K = {
  state: 'timetracking.state',      // cache do modo servidor
  fila: 'timetracking.fila',        // alterações ainda não confirmadas pelo servidor
  rev: 'timetracking.rev',          // último "rev" recebido
  modo: 'timetracking.modo',        // "servidor" depois da primeira sessão válida neste navegador
  user: 'timetracking.user',        // login dono do cache
  logado: 'timetracking.logado',    // havia sessão aberta da última vez?
  inst: 'timetracking.instancia',   // nomeApp e atividades da última sessão
  demo: 'timetracking.demo',        // estado do modo demonstração
  migrado: 'timetracking.migrado',  // o estado antigo (horasadv.state) já foi aproveitado?
  antigo: 'horasadv.state', nomeAntigo: 'timetracking.nome',
};
const LOTE = 500;          // registros por envio (o servidor recusa mais de 2000)
const ESPERA_SYNC = 800;   // ms de espera depois de uma alteração
const INTERVALO_SYNC = 60000;
const SEM_CONEXAO = 'Sem conexão com o servidor. Confira a internet e tente de novo.';

const estadoVazio = () => ({ entries: [], folgas: [], config: { minimo: 120, meta: 140, nome: '' } });
const filaVazia = () => ({ entries: {}, folgas: {}, config: null });

let state = estadoVazio();
let modo = 'demo';            // 'demo' | 'servidor'
let fila = filaVazia(), rev = 0;
let autenticado = false;      // false enquanto a tela de login está aberta
let sincronizando = false;
let erroSync = null;          // null | 'rede' | 'servidor'

const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const lsDel = k => { try { localStorage.removeItem(k); } catch {} };

const uid = () => crypto.randomUUID ? crypto.randomUUID()
  : [...crypto.getRandomValues(new Uint8Array(16))].map((b, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + b.toString(16).padStart(2, '0')).join('');
// carimbo de alteração: nunca repete nem anda para trás neste aparelho, e é sempre maior que o da versão editada
let ultimoCarimbo = 0;
const carimbo = (anterior = 0) => (ultimoCarimbo = Math.max(Date.now(), ultimoCarimbo + 1, (anterior || 0) + 1));

function normalizar(s) {
  const b = estadoVazio();
  if (!s || typeof s !== 'object') return b;
  const entries = (Array.isArray(s.entries) ? s.entries : []).filter(e => e && e.id && e.data && !e.deleted).map(e => ({ ...semHoras(e), horas: horasDe(e) }));
  const folgas = (Array.isArray(s.folgas) ? s.folgas : []).filter(f => f && f.data && !f.deleted).map(f => ({ data: f.data, motivo: String(f.motivo ?? ''), updatedAt: f.updatedAt || 0 }));
  const c = s.config || {};
  return { entries, folgas, config: { minimo: Number(c.minimo) || b.config.minimo, meta: Number(c.meta) || b.config.meta, nome: String(c.nome ?? ''), updatedAt: c.updatedAt || 0 } };
}
const pendentes = () => contarFila(fila);

function gravar() {
  if (modo === 'servidor') { lsSet(K.state, state); lsSet(K.fila, fila); lsSet(K.rev, rev); }
  else lsSet(K.demo, state);
}
// chamado depois de qualquer alteração feita na tela
function persist() { gravar(); render(); setStatus(); agendarSync(); }

/* ---------- alterações (toda mudança de dado passa por aqui) ---------- */
function salvarLancamento(e) {
  const antes = state.entries.find(x => x.id === e.id);
  const r = { ...semHoras(e), updatedAt: carimbo(antes && antes.updatedAt), deleted: false };
  state.entries = state.entries.filter(x => x.id !== r.id).concat({ ...r, horas: horasDe(r) });
  if (modo === 'servidor') fila.entries[r.id] = r;
}
function removerLancamento(id) {
  const antes = state.entries.find(x => x.id === id); if (!antes) return;
  state.entries = state.entries.filter(x => x.id !== id);
  if (modo === 'servidor') fila.entries[id] = { ...semHoras(antes), updatedAt: carimbo(antes.updatedAt), deleted: true };
}
function salvarFolga(data, motivo) {
  const antes = state.folgas.find(x => x.data === data);
  const r = { data, motivo: String(motivo || ''), updatedAt: carimbo(antes && antes.updatedAt) };
  state.folgas = state.folgas.filter(x => x.data !== data).concat(r);
  if (modo === 'servidor') fila.folgas[data] = { ...r, deleted: false };
}
function removerFolga(data) {
  const antes = state.folgas.find(x => x.data === data); if (!antes) return;
  state.folgas = state.folgas.filter(x => x.data !== data);
  if (modo === 'servidor') fila.folgas[data] = { data, motivo: antes.motivo || '', updatedAt: carimbo(antes.updatedAt), deleted: true };
}
function salvarConfig(parte) {
  state.config = { ...state.config, ...parte, updatedAt: carimbo(state.config.updatedAt) };
  const c = state.config;
  if (modo === 'servidor') fila.config = { minimo: c.minimo, meta: c.meta, nome: c.nome || '', updatedAt: c.updatedAt };
}
// "Usar Arquivo": os atuais viram removidos e entram os da planilha
function substituirTudo(imp) {
  const ids = new Set(imp.entries.map(e => e.id)), datas = new Set(imp.folgas.map(f => f.data));
  state.entries.filter(e => !ids.has(e.id)).forEach(e => removerLancamento(e.id));
  state.folgas.filter(f => !datas.has(f.data)).forEach(f => removerFolga(f.data));
  imp.entries.forEach(salvarLancamento);
  imp.folgas.forEach(f => salvarFolga(f.data, f.motivo));
  salvarConfig({ minimo: imp.config.minimo, meta: imp.config.meta });
}
// "Juntar planilhas": só o que ainda não existe entra (e só isso vai para a fila). Devolve quantos lançamentos entraram.
function juntarPlanilha(imp) {
  const ids = new Set(state.entries.map(e => e.id)), datas = new Set(state.folgas.map(f => f.data));
  const novos = imp.entries.filter(e => !ids.has(e.id) && (ids.add(e.id), true));
  novos.forEach(salvarLancamento);
  imp.folgas.filter(f => !datas.has(f.data) && (datas.add(f.data), true)).forEach(f => salvarFolga(f.data, f.motivo));
  return novos.length;
}

/* ---------- servidor ---------- */
// devolve { status, json }; status 0 = sem rede / sem resposta
async function api(rota, corpo, ms = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms), post = corpo !== undefined;
  try {
    const res = await fetch('api/' + rota, {
      method: post ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: ctl.signal,
      headers: post ? { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Requested-With': 'TimeTracking' } : { 'Accept': 'application/json' },
      body: post ? JSON.stringify(corpo) : undefined,
    });
    let json = null;
    if ((res.headers.get('content-type') || '').includes('json')) { try { json = await res.json(); } catch {} }
    return { status: res.status, json };
  } catch { return { status: 0, json: null }; }
  finally { clearTimeout(t); }
}

function carregarCache() {
  state = normalizar(lsGet(K.state, null));
  const f = lsGet(K.fila, null);
  fila = f && typeof f === 'object' ? { entries: f.entries || {}, folgas: f.folgas || {}, config: f.config || null } : filaVazia();
  rev = Number(lsGet(K.rev, 0)) || 0;
}
// estado da versão antiga (arquivo único): aproveitado uma única vez
function estadoAntigo() {
  if (lsGet(K.migrado, false)) return null;
  const a = lsGet(K.antigo, null);
  return a && Array.isArray(a.entries) ? normalizar(a) : null;
}

// sessão válida: entra no modo servidor. Devolve false se a pessoa desistiu (cache de outro usuário com pendências).
function entrar(sess) {
  const login = String((sess.user && sess.user.login) || ''), anterior = lsGet(K.user, '');
  modo = 'servidor'; carregarCache();
  if (anterior && anterior !== login) {
    const n = pendentes();
    if (n && !confirm(`Há ${n} alteração(ões) de "${anterior}" ainda não enviada(s) neste aparelho.\n\nEntrar como "${login}" descarta essas alterações. Continuar?`)) return false;
    state = estadoVazio(); fila = filaVazia(); rev = 0;
  }
  lsSet(K.modo, 'servidor'); lsSet(K.user, login); lsSet(K.logado, true); lsSet(K.inst, sess.instancia || null);
  autenticado = true; erroSync = null;
  aplicarInstancia(sess.instancia);
  const antigo = estadoAntigo();
  if (antigo) { juntarPlanilha(antigo); lsSet(K.migrado, true); }
  gravar(); abrirApp(); sync();
  return true;
}

// Login em duas etapas. As duas funções devolvem { erro, codigo } ou { json }:
// json.etapa = falta uma etapa ("codigo" ou "cadastro"); json.user = sessão aberta.
async function etapaLogin(rota, corpo) {
  const r = await api(rota, corpo);
  if (r.status === 200 && r.json && (r.json.user || r.json.etapa)) return { json: r.json };
  if (r.status === 0) return { erro: SEM_CONEXAO, codigo: 'rede' };
  return { erro: (r.json && r.json.mensagem) || 'Não foi possível entrar agora. Tente de novo em instantes.', codigo: (r.json && r.json.erro) || 'servidor' };
}
const enviarSenha = (login, senha) => etapaLogin('login', { login, senha });
const enviarCodigo = (codigo, trocar) => etapaLogin('codigo', { codigo, trocar });
// abre o sistema com a sessão recebida; se a pessoa desistir (pendências de outro usuário), encerra a sessão
async function concluirLogin(sess) {
  if (entrar(sess)) return true;
  await api('logout', {});
  return false;
}

async function sair() {
  if (modo !== 'servidor') return;
  if (pendentes()) await sync();
  const n = pendentes();
  if (n && !confirm(`Há ${n} alteração(ões) que ainda não foram enviadas ao servidor.\n\nElas continuam guardadas neste aparelho e serão enviadas no próximo login. Sair mesmo assim?`)) return;
  const r = await api('logout', {});
  if (![200, 204, 401].includes(r.status)) { toast('Não foi possível sair: sem resposta do servidor.', true); return; }
  if (!n) { state = estadoVazio(); rev = 0; lsDel(K.state); lsDel(K.rev); lsDel(K.fila); } // nada pendente: não deixa dados no aparelho
  lsSet(K.logado, false);
  if (!n) { f.proc.value = ''; f.ativ.value = ''; $('#folMotivo').value = ''; editing = null; sug.hidden = true; sug.replaceChildren(); render(); renderDash(); } // nem na página fica rastro dos lançamentos
  pedirLogin();
}

/* ---------- sincronização ---------- */
let emCurso = null, denovo = false, timerSync = 0, ultimoSync = 0;
function agendarSync() {
  if (modo !== 'servidor') return;
  clearTimeout(timerSync); timerSync = setTimeout(sync, ESPERA_SYNC);
}
function sync() {
  if (modo !== 'servidor' || !autenticado) return Promise.resolve();
  if (emCurso) { denovo = true; return emCurso; }
  clearTimeout(timerSync);
  return (emCurso = rodarSync());
}
async function rodarSync() {
  let mudou = false;
  sincronizando = true; setStatus();
  try {
    for (;;) {
      const lote = montarLote(fila, LOTE);
      const r = await api('sync', { since: rev, entries: lote.entries, folgas: lote.folgas, config: lote.config });
      if (r.status === 401) { // sessão caiu: volta ao login; a fila fica guardada
        lsSet(K.logado, false); erroSync = null;
        pedirLogin('Sua sessão terminou. Entre de novo para continuar' + (pendentes() ? ' — as alterações não enviadas estão guardadas neste aparelho.' : '.'));
        break;
      }
      if (r.status !== 200 || !r.json || !Number.isFinite(Number(r.json.rev))) {
        const tipo = r.json && r.json.erro ? 'servidor' : 'rede';
        if (tipo === 'servidor' && erroSync !== 'servidor') toast('O servidor recusou a sincronização: ' + (r.json.mensagem || r.json.erro) + ' Os dados continuam guardados neste aparelho.', true);
        erroSync = tipo;
        break;
      }
      const out = aplicarSync(state, fila, lote, r.json);
      state = out.state; fila = out.fila; rev = out.rev; mudou = mudou || out.mudou; erroSync = null;
      const nomeAntigo = lsGet(K.nomeAntigo, '');
      if (nomeAntigo && !state.config.nome && !fila.config) { salvarConfig({ nome: String(nomeAntigo) }); mudou = denovo = true; } // nome digitado antes de existir servidor
      if (nomeAntigo) lsDel(K.nomeAntigo);
      gravar();
      if (!lote.cheio) break;
    }
  } finally {
    sincronizando = false; emCurso = null; ultimoSync = Date.now();
    if (mudou) render();
    setStatus();
    if (denovo) { denovo = false; agendarSync(); }
  }
}
// ao voltar o foco ou a rede (sem repetir se acabou de sincronizar)
const syncSeParado = () => { if (Date.now() - ultimoSync > 3000) sync(); };

/* ---------- início ---------- */
async function iniciar() {
  const r = await api('session', undefined, 8000);
  window.addEventListener('online', () => { setStatus(); sync(); });
  window.addEventListener('offline', () => setStatus());
  window.addEventListener('focus', syncSeParado);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSeParado(); });
  setInterval(sync, INTERVALO_SYNC);

  if (r.status === 200 && r.json && r.json.user) { if (!entrar(r.json)) { await api('logout', {}); pedirLogin(); } return; }
  if (r.status === 401 && r.json) { modo = 'servidor'; carregarCache(); aplicarInstancia(lsGet(K.inst, null)); pedirLogin(); return; }
  if (lsGet(K.modo, '') === 'servidor') {
    // este navegador já usou o servidor: sem resposta agora = sem conexão, nunca demonstração (a fila precisa continuar valendo)
    modo = 'servidor'; carregarCache(); aplicarInstancia(lsGet(K.inst, null));
    if (lsGet(K.logado, false)) { autenticado = true; erroSync = 'rede'; abrirApp(); }
    else pedirLogin(SEM_CONEXAO);
    return;
  }
  if (!semServidor(location.protocol, r.status, r.json)) {
    // primeira visita com o servidor fora do ar: login com aviso, nunca demonstração (o que fosse lançado ali se perderia)
    modo = 'servidor'; carregarCache();
    pedirLogin(r.status === 0 ? SEM_CONEXAO : 'O sistema está fora do ar no momento. Tente de novo em alguns minutos.');
    return;
  }
  // modo demonstração
  modo = 'demo';
  const salvo = lsGet(K.demo, null), antigo = salvo ? null : estadoAntigo();
  state = normalizar(salvo || antigo);
  if (antigo) lsSet(K.migrado, true);
  if (!salvo && !antigo) state.entries = exemplos(todayIso());
  if (!state.config.nome) state.config.nome = String(lsGet(K.nomeAntigo, '') || '');
  gravar(); abrirApp();
}
