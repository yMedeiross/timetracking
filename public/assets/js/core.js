'use strict';
/* ================= Datas, feriados e KPIs (funções puras) ================= */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const br = s => s.split('-').reverse().join('/');
const todayIso = () => iso(new Date());
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const fmtH = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}`; };

function pascoa(y) { // algoritmo de Meeus/Butcher
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mes - 1, dia);
}
function feriados(y) {
  const fixos = { '01-01': 'Confraternização Universal', '01-25': 'Aniversário de São Paulo', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho',
    '07-09': 'Revolução Constitucionalista', '09-07': 'Independência', '10-12': 'N. Sra. Aparecida', '11-02': 'Finados',
    '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
  const map = {};
  for (const k in fixos) map[`${y}-${k}`] = fixos[k];
  const p = pascoa(y), off = (n, nome) => { const d = new Date(p); d.setDate(d.getDate() + n); map[iso(d)] = nome; };
  off(-48, 'Carnaval'); off(-47, 'Carnaval'); off(-2, 'Sexta-feira Santa'); off(60, 'Corpus Christi');
  return map;
}
// lista de dias úteis (ISO) do mês "YYYY-MM", descontando feriados e folgas
function diasUteis(ym, folgasSet) {
  const [y, m] = ym.split('-').map(Number), fer = feriados(y), out = [];
  for (let d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) {
    const s = iso(d), w = d.getDay();
    if (w > 0 && w < 6 && !fer[s] && !folgasSet.has(s)) out.push(s);
  }
  return out;
}
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const segunda = s => addDays(s, -((toDate(s).getDay() + 6) % 7)); // semana começa na segunda
function calcKpis({ ym, entries, folgas, minimo, meta, hoje }) {
  const uteis = diasUteis(ym, new Set(folgas.map(f => f.data)));
  const doMes = entries.filter(e => e.data.startsWith(ym));
  const feito = doMes.reduce((s, e) => s + e.horas, 0);
  const feitoAntes = doMes.filter(e => e.data < hoje).reduce((s, e) => s + e.horas, 0);
  const passados = uteis.filter(d => d < hoje).length;
  const restantes = uteis.filter(d => d >= hoje).length;
  const trabalhouHoje = uteis.includes(hoje) && doMes.some(e => e.data === hoje);
  const decorridos = passados + (trabalhouHoje ? 1 : 0);
  const alvo = t => ({
    falta: Math.max(0, t - feito),
    porDia: restantes ? Math.max(0, t - feito) / restantes : null,
    repor: uteis.length ? Math.max(0, t / uteis.length * passados - feitoAntes) : 0,
    ideal: uteis.length ? t / uteis.length : 0,
  });
  return { uteis: uteis.length, passados, restantes, feito, media: decorridos ? feito / decorridos : 0, min: alvo(minimo), meta: alvo(meta) };
}


// "00:45", "1:20", "1h20", "0h45" → minutos; número sozinho ("24") = minutos
function parseDur(s) {
  s = s.trim().toLowerCase();
  let m = s.match(/^(\d{1,2})\s*[:h]\s*(\d{1,2})?\s*(min)?$/);
  if (m) return +m[1] * 60 + +(m[2] || 0);
  m = s.match(/^(\d{1,3})\s*(min)?$/);
  return m ? +m[1] : NaN;
}

// sem servidor de verdade (arquivo aberto direto ou hospedagem estática)? Falha, queda e manutenção NÃO contam
const semServidor = (protocolo, status, json) => protocolo === 'file:' || ([404, 405, 501].includes(status) && !json);

/* ================= Processo repetido ================= */
// chave de comparação do nº do processo: minúsculas, só letras e dígitos
const chavesProc = new Map(); // o mesmo texto é consultado muitas vezes ao desenhar a lista
function chaveProc(s) {
  const t = String(s ?? ''); let k = chavesProc.get(t);
  if (k === undefined) {
    k = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (chavesProc.size > 20000) chavesProc.clear();
    chavesProc.set(t, k);
  }
  return k;
}
// contagem de lançamentos por "período|chaveProc(processo)" — 2 ou mais = repetido no dia (possível dobro) ou no mês
const SEM_PROCESSO = 'semprocesso'; // "(sem processo)", posto na importação quando a célula está vazia: não é um processo
function repetidos(entries, periodo = 'dia') {
  const m = new Map(), corte = { total: 0, mes: 7 }[periodo] ?? 10;
  for (const e of entries) {
    const k = chaveProc(e.processo);
    if (e.deleted || !k || k === SEM_PROCESSO) continue;
    const c = e.data.slice(0, corte) + '|' + k;
    m.set(c, (m.get(c) || 0) + 1);
  }
  return m;
}
const vezesNoDia = (rep, e) => rep.get(e.data + '|' + chaveProc(e.processo)) || 0;
const vezesNoMes = (rep, e) => rep.get(e.data.slice(0, 7) + '|' + chaveProc(e.processo)) || 0;
const vezesNoTotal = (rep, e) => rep.get('|' + chaveProc(e.processo)) || 0;

/* Lançamentos mostrados na lista, do mais recente para o mais antigo. Só leitura: não altera "entries".
   periodo: 'dia' | 'mes' | 'total', com "ref" (AAAA-MM-DD) dizendo qual dia ou mês;
   busca: parte do número do processo, sem ligar para pontuação; exato: chaveProc de um único processo;
   de, ate: datas, inclusive (vazias = sem limite). Tudo se combina. */
function filtrarLancamentos(entries, { periodo = 'total', ref = '', busca = '', exato = '', de = '', ate = '' } = {}) {
  const inicio = periodo === 'dia' ? ref : periodo === 'mes' ? ref.slice(0, 7) : '', q = chaveProc(busca);
  return entries.filter(e => !e.deleted && e.data.startsWith(inicio) && (!de || e.data >= de) && (!ate || e.data <= ate)
    && (exato ? chaveProc(e.processo) === exato : !q || chaveProc(e.processo).includes(q)))
    .sort((a, b) => { const x = a.data + a.inicio, y = b.data + b.inicio; return x < y ? 1 : x > y ? -1 : 0; });
}

/* ================= Juntar planilhas (parte pura) ================= */
const dataValida = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return !!m && +m[1] >= 1900 && iso(new Date(+m[1], m[2] - 1, +m[3])) === s; };
// o que o servidor aceita: sem caracteres de controle e dentro do limite (cortado por caractere, não no meio de um emoji)
const limparTexto = (v, max) => [...String(v ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim()].slice(0, max).join('').trim();
const textoIgual = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// dois registros com esta mesma chave são o mesmo lançamento
const chaveLanc = e => [e.data, e.inicio, e.fim, chaveProc(e.processo) || textoIgual(e.processo), textoIgual(e.atividade)].join('|');
// id para linha sem ID: sai do conteúdo, então a mesma linha tem sempre o mesmo id, em qualquer aparelho
function idDoConteudo(e) {
  const h = semente => { // cyrb53
    let a = 0xdeadbeef ^ semente, b = 0x41c6ce57 ^ semente;
    for (const c of chaveLanc(e)) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
  };
  return `planilha-${h(1)}${h(2)}`;
}
const mesmoConteudo = (a, b) => ['data', 'inicio', 'fim', 'processo', 'atividade'].every(k => a[k] === b[k]) && !!a.subiu === !!b.subiu;
/* Compara a planilha com o sistema, sem alterar nada. Cada linha cai em um grupo:
   - novos: não existem no sistema;
   - atualizados: mesmo ID, conteúdo diferente e a planilha não é mais antiga (coluna Versão);
   - iguais: já estão no sistema;
   - mantidos: mesmo ID, mas a do sistema é mais recente (ou a planilha não diz a versão): vale a do sistema;
   - apagados: foram removidos no sistema; só voltam se a pessoa pedir;
   - identicos: outro ID, mas tudo igual a um lançamento que já existe; só entram se a pessoa pedir. */
function planejarJuncao(state, imp) {
  const p = { novos: [], atualizados: [], iguais: 0, mantidos: 0, apagados: [], identicos: [], folgas: [] };
  const porId = new Map(state.entries.map(e => [e.id, e])), apagados = state.apagados || {};
  const naPlanilha = new Set(imp.entries.map(e => e.id));
  const noSistema = new Set(state.entries.map(chaveLanc)), aceitos = new Set();
  const soNoSistema = new Set(state.entries.filter(e => !naPlanilha.has(e.id)).map(chaveLanc));
  for (const e of imp.entries) {
    const atual = porId.get(e.id), chave = chaveLanc(e);
    if (atual) {
      aceitos.add(chave);
      if (mesmoConteudo(atual, e)) p.iguais++;
      else if (e.versao && e.versao >= (atual.updatedAt || 0)) p.atualizados.push(e);
      else p.mantidos++;
    } else if (e.semId && aceitos.has(chave)) p.iguais++; // linha copiada dentro da própria planilha
    else if ((e.semId ? noSistema : soNoSistema).has(chave)) p.identicos.push(e);
    else {
      aceitos.add(chave);
      (Object.hasOwn(apagados, e.id) ? p.apagados : p.novos).push(e);
    }
  }
  const datas = new Set(state.folgas.map(f => f.data));
  p.folgas = imp.folgas.filter(f => !datas.has(f.data));
  return p;
}

// grupos de lançamentos idênticos já gravados (mesma data, horário, processo e atividade)
function gruposIdenticos(entries) {
  const m = new Map();
  for (const e of entries) { const k = chaveLanc(e); if (m.has(k)) m.get(k).push(e); else m.set(k, [e]); }
  return [...m.values()].filter(g => g.length > 1).sort((a, b) => (b[0].data + b[0].inicio).localeCompare(a[0].data + a[0].inicio));
}

/* ================= Sincronização (parte pura) ================= */
// junta à fila desta aba o que outra aba deixou no aparelho e ainda não foi enviado.
// "confirmados" ({ chave: carimbo }) é o que o servidor já recebeu. Devolve a fila e o que veio da outra aba.
function unirFilas(minha, outra, confirmados) {
  const r = { entries: { ...minha.entries }, folgas: { ...minha.folgas }, config: minha.config }, veio = { entries: [], folgas: [], config: null };
  const falta = (x, meu, chave) => x && x.updatedAt > Math.max((meu && meu.updatedAt) || 0, confirmados[chave] || 0);
  for (const t of ['entries', 'folgas']) for (const [k, x] of Object.entries((outra && outra[t]) || {})) if (falta(x, r[t][k], t + k)) { r[t][k] = x; veio[t].push(x); }
  if (falta(outra && outra.config, r.config, 'config')) veio.config = r.config = outra.config;
  return { fila: r, veio };
}

const horasDe = e => /^\d{1,2}:\d{2}$/.test(e.inicio || '') && /^\d{1,2}:\d{2}$/.test(e.fim || '') ? (toMin(e.fim) - toMin(e.inicio)) / 60 : 0;
const idValido = id => /^[A-Za-z0-9-]{8,64}$/.test(String(id ?? ''));
const semHoras = e => ({ id: e.id, data: e.data, inicio: e.inicio, fim: e.fim, processo: e.processo, atividade: e.atividade, subiu: !!e.subiu, updatedAt: e.updatedAt || 0, deleted: !!e.deleted });
const contarFila = fila => Object.keys(fila.entries).length + Object.keys(fila.folgas).length + (fila.config ? 1 : 0);

// recorta da fila o que vai num envio (no máximo "max" registros); "cheio" = sobrou coisa para o próximo
function montarLote(fila, max) {
  const entries = Object.values(fila.entries).slice(0, max);
  const folgas = Object.values(fila.folgas).slice(0, Math.max(0, max - entries.length));
  const total = Object.keys(fila.entries).length + Object.keys(fila.folgas).length;
  return { entries, folgas, config: fila.config || null, cheio: entries.length + folgas.length < total };
}

// aplica a resposta do servidor por cima do estado local e tira da fila o que foi enviado.
// O que mudou de novo durante o envio (updatedAt diferente do enviado) continua na fila e não é sobrescrito.
function aplicarSync(state, fila, lote, resp) {
  const fe = { ...fila.entries }, ff = { ...fila.folgas };
  let fc = fila.config, mudou = false;
  lote.entries.forEach(e => { if (fe[e.id] && fe[e.id].updatedAt === e.updatedAt) delete fe[e.id]; });
  lote.folgas.forEach(f => { if (ff[f.data] && ff[f.data].updatedAt === f.updatedAt) delete ff[f.data]; });
  if (lote.config && fc && fc.updatedAt === lote.config.updatedAt) fc = null;

  const porId = new Map(state.entries.map(e => [e.id, e])), apagados = { ...state.apagados };
  (resp.entries || []).forEach(r => {
    if (!r || fe[r.id]) return;
    const atual = porId.get(r.id);
    if (r.deleted) { apagados[r.id] = r.updatedAt || 0; if (atual) { porId.delete(r.id); mudou = true; } return; }
    delete apagados[r.id];
    const novo = { ...semHoras(r), horas: horasDe(r) };
    if (!atual || JSON.stringify(semHoras(atual)) !== JSON.stringify(semHoras(novo))) mudou = true;
    porId.set(r.id, novo);
  });
  const porData = new Map(state.folgas.map(f => [f.data, f]));
  (resp.folgas || []).forEach(r => {
    if (!r || ff[r.data]) return;
    const atual = porData.get(r.data);
    if (r.deleted) { if (atual) { porData.delete(r.data); mudou = true; } return; }
    const novo = { data: r.data, motivo: String(r.motivo ?? ''), updatedAt: r.updatedAt || 0 };
    if (!atual || atual.motivo !== novo.motivo || (atual.updatedAt || 0) !== novo.updatedAt) mudou = true;
    porData.set(r.data, novo);
  });
  let config = state.config;
  if (!fc && resp.config) {
    const c = resp.config;
    config = { minimo: Number(c.minimo) || state.config.minimo, meta: Number(c.meta) || state.config.meta, nome: String(c.nome ?? ''), updatedAt: c.updatedAt || 0 };
    if (config.minimo !== state.config.minimo || config.meta !== state.config.meta || config.nome !== (state.config.nome || '')) mudou = true;
  }
  const rev = Number(resp.rev);
  return { state: { entries: [...porId.values()], folgas: [...porData.values()], config, apagados }, fila: { entries: fe, folgas: ff, config: fc },
    rev: Number.isFinite(rev) ? rev : 0, mudou };
}

/* ================= Dados de exemplo (modo demonstração) ================= */
// Lançamentos fictícios em todos os dias úteis do mês anterior e do atual, até hoje.
// Hoje tem um processo repetido de propósito. Mesma data, mesmos exemplos.
function exemplos(hoje) {
  const [ano, mes] = hoje.split('-').map(Number), dias = [];
  for (let d = mes === 1 ? `${ano - 1}-12-01` : `${ano}-${pad(mes - 1)}-01`; d <= hoje; d = addDays(d, 1)) {
    const w = toDate(d).getDay();
    if (d === hoje || (w > 0 && w < 6 && !feriados(+d.slice(0, 4))[d])) dias.push(d);
  }
  const P = ['0000101-11.2026.0.00.0001', '0000202-22.2026.0.00.0002', '0000303-33.2025.0.00.0003', '0000404-44.2026.0.00.0004', '0000505-55.2024.0.00.0005'];
  const A = ['Peticionamento', 'Análise dos autos', 'Reunião Cliente', 'Revisão do cálculo', 'Avaliação Liminar', 'Acordo pós sentença', 'Revisão Liminar', 'Solicitação de provisão', 'Avaliar Cumprimento'];
  // turnos de cada dia, em rodízio (de 6h15 a 7h)
  const T = [
    [['08:45', '10:15'], ['10:15', '12:00'], ['13:30', '16:30']],
    [['09:00', '12:00'], ['13:15', '14:45'], ['14:45', '16:45']],
    [['08:30', '10:00'], ['10:00', '12:00'], ['13:30', '15:00'], ['15:00', '16:45']],
    [['09:15', '11:45'], ['13:00', '15:15'], ['15:30', '17:15']],
  ];
  const linhas = [];
  let n = 0;
  dias.slice(0, -1).forEach((data, i) => T[i % T.length].forEach(([inicio, fim]) => {
    // a cada quatro lançamentos, um processo já conhecido; os outros são novos
    linhas.push([data, inicio, fim, n % 4 ? `${String(n).padStart(7, '0')}-66.2026.0.00.${String(n).padStart(4, '0')}` : P[n / 4 % P.length], A[n % A.length], i < dias.length - 3]); n++;
  }));
  linhas.push([hoje, '09:00', '10:30', P[0], A[0], false], [hoje, '10:30', '11:15', P[1], A[1], false], [hoje, '14:00', '15:00', P[0], A[3], false]);
  return linhas.map(([data, inicio, fim, processo, atividade, subiu], i) => {
    const e = { id: 'exemplo-' + pad(i + 1), data, inicio, fim, processo, atividade, subiu, updatedAt: 0, deleted: false };
    e.horas = horasDe(e);
    return e;
  });
}

if (typeof module === 'object' && module.exports) module.exports = { pad, iso, br, todayIso, toMin, fromMin, fmtH, pascoa, feriados, diasUteis, toDate, addDays, segunda, calcKpis, parseDur, semServidor,
  dataValida, limparTexto, chaveLanc, idDoConteudo, planejarJuncao, gruposIdenticos, unirFilas, chaveProc, repetidos, vezesNoDia, vezesNoMes, vezesNoTotal, filtrarLancamentos, horasDe, idValido, semHoras, contarFila, montarLote, aplicarSync, exemplos };
