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
  mantidos: 'timetracking.mantidos',// idênticos que a pessoa decidiu manter: { resumo do conteúdo: quantos }
  migrado: 'timetracking.migrado',  // o estado antigo (horasadv.state) já foi aproveitado?
  antigo: 'horasadv.state',
};
const LOTE = 500;          // registros por envio (o servidor recusa mais de 2000)
const ESPERA_SYNC = 800;   // ms de espera depois de uma alteração
const INTERVALO_SYNC = 60000;
const SEM_CONEXAO = 'Sem conexão com o servidor. Confira a internet e tente de novo.';

// apagados: { id: carimbo } do que foi removido, para uma planilha antiga não trazer de volta sem querer
const estadoVazio = () => ({ entries: [], folgas: [], config: { minimo: 120, meta: 140, nome: '' }, apagados: {} });
const filaVazia = () => ({ entries: {}, folgas: {}, config: null });

let state = estadoVazio();
let modo = 'demo';            // 'demo' | 'servidor'
let dono = null;              // login desta aba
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
  return { entries, folgas, config: { minimo: Number(c.minimo) || b.config.minimo, meta: Number(c.meta) || b.config.meta, nome: String(c.nome ?? ''), updatedAt: c.updatedAt || 0 },
    apagados: s.apagados && typeof s.apagados === 'object' ? { ...s.apagados } : {} };
}
const pendentes = () => contarFila(fila);

let confirmados = {};         // o que o servidor já tem, para não reenviar o que outra aba deixou na fila
// duas abas dividem a mesma fila guardada: sem unir, uma apagaria as pendências da outra
function unirComOutraAba() {
  if (modo !== 'servidor' || lsGet(K.user, '') !== dono) return false;
  const u = unirFilas(fila, lsGet(K.fila, null), confirmados), { entries, folgas, config } = u.veio;
  fila = u.fila;
  if (!entries.length && !folgas.length && !config) return false;
  const r = aplicarSync(state, filaVazia(), montarLote(filaVazia(), 1), { entries, folgas, config });
  state = r.state;
  return true;
}
window.addEventListener?.('storage', e => { if (e.key === K.fila && autenticado && unirComOutraAba()) { render(); setStatus(); agendarSync(); } });
function gravar() {
  unirComOutraAba();
  if (modo === 'servidor') { lsSet(K.state, state); lsSet(K.fila, fila); lsSet(K.rev, rev); }
  else lsSet(K.demo, state);
}
// chamado depois de qualquer alteração feita na tela
function persist() { gravar(); render(); setStatus(); agendarSync(); }

/* ---------- alterações (toda mudança de dado passa por aqui) ---------- */
// versao: carimbo que veio da planilha, mantido para a comparação com outras planilhas continuar valendo
function salvarLancamento(e, versao = 0) {
  const antes = state.entries.find(x => x.id === e.id), minimo = Math.max((antes && antes.updatedAt) || 0, state.apagados[e.id] || 0);
  const r = { ...semHoras(e), updatedAt: versao > minimo && versao <= Date.now() ? versao : carimbo(minimo), deleted: false };
  delete state.apagados[r.id];
  state.entries = state.entries.filter(x => x.id !== r.id).concat({ ...r, horas: horasDe(r) });
  if (modo === 'servidor') fila.entries[r.id] = r;
}
function removerLancamento(id) {
  const antes = state.entries.find(x => x.id === id); if (!antes) return;
  const t = carimbo(antes.updatedAt);
  state.entries = state.entries.filter(x => x.id !== id); state.apagados[id] = t;
  if (modo === 'servidor') fila.entries[id] = { ...semHoras(antes), updatedAt: t, deleted: true };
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
// "Juntar planilhas": aplica o plano de planejarJuncao (core.js). Nunca remove nada.
// Sem versão conhecida, o carimbo é o menor possível: se o servidor já tiver o registro (ou a remoção dele), vale o do servidor.
function aplicarJuncao(plano, trazerApagados, comIdenticos) {
  plano.novos.concat(plano.atualizados, comIdenticos ? plano.identicos : []).forEach(e => salvarLancamento(e, e.versao || 1));
  if (trazerApagados) plano.apagados.forEach(e => salvarLancamento(e));
  plano.folgas.forEach(f => salvarFolga(f.data, f.motivo));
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
  rev = (lsGet(K.state, null) || {}).apagados ? Number(lsGet(K.rev, 0)) || 0 : 0; // cache anterior à lista de apagados: baixa tudo de novo
}
// estado da versão antiga (arquivo único): aproveitado uma única vez
function estadoAntigo() {
  if (lsGet(K.migrado, false)) return null;
  const a = lsGet(K.antigo, null);
  if (!a || !Array.isArray(a.entries)) return null;
  const n = normalizar(a); // só o que o servidor aceita: um registro inválido travaria a fila inteira
  n.entries = n.entries.map(e => { const x = { ...e, processo: limparTexto(e.processo, 120) || '(sem processo)', atividade: limparTexto(e.atividade, 300) || '(sem atividade)' }; x.versao = e.updatedAt; return idValido(x.id) ? x : { ...x, id: idDoConteudo(x), semId: true }; })
    .filter(e => dataValida(e.data) && e.horas > 0);
  n.folgas = n.folgas.filter(f => dataValida(f.data)).map(f => ({ ...f, motivo: limparTexto(f.motivo, 200) }));
  return n;
}

// sessão válida: entra no modo servidor. Devolve false se a pessoa desistiu (cache de outro usuário com pendências).
function entrar(sess) {
  const login = String((sess.user && sess.user.login) || ''), anterior = lsGet(K.user, '');
  modo = 'servidor'; carregarCache();
  if (anterior && anterior !== login) {
    const n = pendentes();
    if (n && !confirm(`Há ${n} alteração(ões) de "${anterior}" ainda não enviada(s) neste aparelho.\n\nEntrar como "${login}" descarta essas alterações. Continuar?`)) return false;
    state = estadoVazio(); fila = filaVazia(); rev = 0; lsDel(K.fila);
  }
  dono = login; confirmados = {};
  lsSet(K.modo, 'servidor'); lsSet(K.user, login); lsSet(K.logado, true); lsSet(K.inst, sess.instancia || null);
  autenticado = true; erroSync = null;
  aplicarInstancia(sess.instancia);
  gravar(); abrirApp(); sync().then(migrarAntigo);
  return true;
}
// só depois de baixar o que o servidor já tem; sem resposta dele, fica para a próxima entrada
function migrarAntigo() {
  if (!autenticado || erroSync) return;
  const antigo = estadoAntigo(); if (!antigo) return;
  aplicarJuncao(planejarJuncao(state, antigo)); lsSet(K.migrado, true); persist();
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
  if (!n) { f.proc.value = ''; f.ativ.value = ''; $('#folMotivo').value = ''; editing = null; expandir(false); sug.hidden = true; sug.replaceChildren(); render(); renderDash(); } // nem na página fica rastro dos lançamentos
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
      lote.entries.concat(r.json.entries || []).forEach(e => { confirmados['entries' + e.id] = Math.max(confirmados['entries' + e.id] || 0, e.updatedAt); });
      lote.folgas.concat(r.json.folgas || []).forEach(f => { confirmados['folgas' + f.data] = Math.max(confirmados['folgas' + f.data] || 0, f.updatedAt); });
      if (r.json.config) confirmados.config = Math.max(confirmados.config || 0, r.json.config.updatedAt || 0, lote.config ? lote.config.updatedAt : 0);
      const out = aplicarSync(state, fila, lote, r.json);
      state = out.state; fila = out.fila; rev = out.rev; mudou = mudou || out.mudou; erroSync = null;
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
    if (lsGet(K.logado, false)) { dono = lsGet(K.user, ''); autenticado = true; erroSync = 'rede'; abrirApp(); }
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
  gravar(); abrirApp();
}
