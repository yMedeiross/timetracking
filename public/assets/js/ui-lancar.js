'use strict';
/* ================= UI ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// tipo: true = erro, 'aviso' = atenção (não bloqueia), vazio = confirmação
function toast(msg, tipo) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast' + (tipo === true ? ' err' : tipo === 'aviso' ? ' warn' : ''); t.textContent = msg;
  t.setAttribute('role', tipo ? 'alert' : 'status');
  document.body.append(t); setTimeout(() => t.remove(), tipo ? 7000 : 2600);
}
// selo da navbar: Salvo · Sincronizando… · Sem conexão · N pendente(s) · Demonstração
function setStatus() {
  const s = $('#status'), n = pendentes(), pend = n ? ` · ${n} pendente${n > 1 ? 's' : ''}` : '';
  let cls = 'badge-success', txt = 'Salvo', dica = 'Tudo o que você lançou está guardado no servidor.';
  if (modo === 'demo') { cls = 'badge-orange'; txt = 'Demonstração'; dica = 'Modo demonstração: os dados ficam só neste navegador.'; }
  else if (sincronizando) { cls = 'badge-dot'; txt = 'Sincronizando…'; dica = 'Enviando e recebendo alterações.'; }
  else if (erroSync === 'rede' || navigator.onLine === false) { cls = 'badge-warning badge-dot'; txt = 'Sem conexão' + pend; dica = 'Sem conexão com o servidor. Pode continuar lançando: o envio acontece sozinho quando a conexão voltar.'; }
  else if (erroSync === 'servidor') { cls = 'badge-danger badge-dot'; txt = 'Erro ao sincronizar' + pend; dica = 'O servidor recusou o envio. As alterações continuam guardadas neste aparelho.'; }
  else if (n) { cls = 'badge-dot'; txt = 'Sincronizando…'; dica = 'Enviando alterações.'; }
  s.className = 'badge status ' + cls; s.textContent = txt; s.title = dica;
  $('#btnLogout').hidden = modo !== 'servidor';
}

// --- abas (navbar no desktop, barra do rodapé no celular)
function irPara(tab) {
  document.querySelectorAll('[data-tab]').forEach(x => { const on = x.dataset.tab === tab; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on)); });
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + tab));
  render();
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { const mudou = !b.classList.contains('active'); irPara(b.dataset.tab); if (mudou) window.scrollTo(0, 0); });

// --- balão para escolher mês e ano (dashboard e lista)
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMes = ym => `${MESES[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
let balao = null; // { el, fechar }
function balaoMes(botao, atual, escolher) {
  if (balao) { const mesmo = balao.botao === botao; balao.fechar(); if (mesmo) return; }
  let ano = +atual.slice(0, 4);
  const el = document.createElement('div');
  el.className = 'balao'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Escolher mês e ano');
  const seta = d => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const desenhar = foco => {
    const hoje = todayIso().slice(0, 7);
    el.innerHTML = `<div class="balao-ano"><button type="button" class="btn btn-icon" data-ano="-1" aria-label="Ano anterior">${seta('m15 18-6-6 6-6')}</button><b aria-live="polite">${ano}</b><button type="button" class="btn btn-icon" data-ano="1" aria-label="Próximo ano">${seta('m9 18 6-6-6-6')}</button></div>
      <div class="balao-meses">${MESES.map((m, i) => { const ym = `${ano}-${pad(i + 1)}`; return `<button type="button" data-mes="${ym}" class="${[ym === atual && 'on', ym === hoje && 'hoje'].filter(Boolean).join(' ')}" aria-label="${m} de ${ano}"${ym === atual ? ' aria-current="true"' : ''}>${m.slice(0, 3)}</button>`; }).join('')}</div>`;
    el.querySelector(foco)?.focus({ preventScroll: true });
  };
  const fora = e => { if (!el.contains(e.target) && !botao.contains(e.target)) fechar(); };
  function fechar(devolverFoco) {
    document.removeEventListener('pointerdown', fora); el.remove(); balao = null;
    botao.setAttribute('aria-expanded', 'false'); if (devolverFoco) botao.focus({ preventScroll: true });
  }
  el.onclick = e => {
    const a = e.target.closest('[data-ano]'), m = e.target.closest('[data-mes]');
    if (a) { ano = Math.min(2100, Math.max(1900, ano + +a.dataset.ano)); desenhar(`[data-ano="${a.dataset.ano}"]`); }
    else if (m) { fechar(true); escolher(m.dataset.mes); }
  };
  el.onkeydown = e => {
    if (e.key === 'Escape') { e.stopPropagation(); fechar(true); return; }
    const m = e.target.closest('[data-mes]'), passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    if (!m || !passo) return;
    e.preventDefault();
    const n = ano * 12 + +m.dataset.mes.slice(5) - 1 + passo, novo = Math.floor(n / 12);
    if (novo < 1900 || novo > 2100) return;
    ano = novo; desenhar(`[data-mes="${ano}-${pad(n % 12 + 1)}"]`);
  };
  // saiu do balão pelo Tab: fecha
  el.addEventListener('focusout', e => { if (e.relatedTarget && !el.contains(e.relatedTarget) && e.relatedTarget !== botao) fechar(); });
  botao.after(el); botao.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', fora);
  balao = { botao, fechar }; desenhar(`[data-mes="${atual}"]`);
}

// --- formulário
const f = { data: $('#fData'), ini: $('#fIni'), fim: $('#fFim'), proc: $('#fProc'), ativ: $('#fAtiv') };
let editing = null, listView = 'dia', viewRecolhida = 'dia'; // listView: 'dia' | 'mes' | 'total' (este, só na lista expandida)
const PARTE = 150; let mostrados = PARTE; // linhas desenhadas por vez: milhares de uma só vez travariam o celular

function sugIni(data) {
  const fins = state.entries.filter(e => e.data === data).map(e => e.fim).sort();
  if (fins.length) return fins.at(-1);
  const n = new Date(); return fromMin(Math.floor((n.getHours() * 60 + n.getMinutes()) / 5) * 5);
}
function resetForm() {
  editing = null; const d = f.data.value || todayIso();
  f.data.value = d; f.ini.value = sugIni(d); f.fim.value = ''; f.proc.value = ''; f.ativ.value = '';
  $('#formTitle').textContent = 'Nova atividade'; $('#btnSave').textContent = 'Salvar atividade'; $('#btnCancel').hidden = true;
  document.querySelectorAll('.input.invalid').forEach(i => i.classList.remove('invalid'));
  updDur(); render();
}
function updDur() {
  const ok = f.ini.value && f.fim.value && toMin(f.fim.value) > toMin(f.ini.value);
  $('#dur').textContent = ok ? '= ' + fmtH((toMin(f.fim.value) - toMin(f.ini.value)) / 60) : '';
}
function addMin(n) {
  if (!f.ini.value) { f.ini.classList.add('invalid'); f.ini.focus(); toast('Coloque o horário de início primeiro.', true); return false; }
  f.fim.value = fromMin(Math.min(toMin(f.ini.value) + n, 23 * 60 + 59)); updDur(); return true;
}
document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addMin(Number(b.dataset.add)));
const fQuick = $('#fQuick');
function quick() {
  const n = parseDur(fQuick.value);
  if (!(n > 0)) { fQuick.closest('.quick').classList.add('invalid'); toast('Use o formato hh:mm, ex.: 00:45 ou 01:20', true); fQuick.focus(); return; }
  if (addMin(n)) { fQuick.value = ''; f.proc.focus(); }
}
$('#btnQuick').onclick = quick;
fQuick.oninput = () => fQuick.closest('.quick').classList.remove('invalid');
fQuick.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); quick(); } };
f.ini.oninput = f.fim.oninput = () => { f.ini.classList.remove('invalid'); f.fim.classList.remove('invalid'); updDur(); };
f.data.onchange = () => { if (!editing) f.ini.value = sugIni(f.data.value); if (f.data.value) viewDate = f.data.value; render(); };
$('#listTitle').onclick = () => {
  if (listView === 'mes') { balaoMes($('#listTitle'), viewDate.slice(0, 7), ym => { viewDate = todayIso().startsWith(ym) ? todayIso() : ym + '-01'; render(); }); return; }
  const inp = $('#pickDay'); inp.value = viewDate;
  try { inp.showPicker(); } catch { inp.style.pointerEvents = 'auto'; inp.focus(); inp.click(); }
};
$('#pickDay').onchange = e => { if (e.target.value) { viewDate = e.target.value; render(); } };

// --- lista expandida: só os lançamentos, em página corrida (sem rolagem interna)
const pgLancar = $('#page-lancar'), btnExpandir = $('#btnExpandir');
function expandir(sim) {
  pgLancar.classList.toggle('expandida', sim);
  btnExpandir.setAttribute('aria-expanded', String(sim)); btnExpandir.lastElementChild.textContent = sim ? 'Recolher' : 'Expandir';
  if (!sim) { zerarFiltros(); trocarPeriodo(viewRecolhida); renderList(); } // busca, datas e Total só existem na lista expandida
  window.scrollTo(0, 0); $('#lista').scrollTop = 0;
}
new ResizeObserver(() => document.documentElement.style.setProperty('--nav', $('.navbar').offsetHeight + 'px')).observe($('.navbar')); // o título fixo da lista encosta no topo
btnExpandir.onclick = () => expandir(!pgLancar.classList.contains('expandida'));
$('#btnVerTodos').onclick = () => { expandir(true); btnExpandir.focus({ preventScroll: true }); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && !balao && pgLancar.matches('.active.expandida')) { expandir(false); btnExpandir.focus({ preventScroll: true }); } });
$('#btnCancel').onclick = resetForm;

$('#form').onsubmit = ev => {
  ev.preventDefault();
  const bad = [];
  if (!dataValida(f.data.value)) bad.push(f.data);
  if (!f.ini.value) bad.push(f.ini);
  if (!f.fim.value || (f.ini.value && toMin(f.fim.value) <= toMin(f.ini.value))) bad.push(f.fim);
  if (!limparTexto(f.proc.value)) bad.push(f.proc);
  if (!limparTexto(f.ativ.value)) bad.push(f.ativ);
  Object.values(f).forEach(i => i.classList.toggle('invalid', bad.includes(i)));
  if (bad.length) { bad[0].focus(); toast(bad.includes(f.fim) && f.fim.value ? 'O fim precisa ser depois do início.' : 'Preencha os campos destacados.', true); return; }
  const e = { id: editing || uid(), data: f.data.value, inicio: f.ini.value, fim: f.fim.value,
    processo: limparTexto(f.proc.value, 120), atividade: limparTexto(f.ativ.value, 300), subiu: !!state.entries.find(x => x.id === editing)?.subiu };
  e.horas = horasDe(e);
  // idêntico a outro: avisa antes; a pessoa decide
  const iguais = state.entries.filter(x => x.id !== e.id && chaveLanc(x) === chaveLanc(e)).length;
  if (iguais) {
    if (!confirm(`Já existe um lançamento idêntico: ${br(e.data)}, ${e.inicio}–${e.fim}, processo ${e.processo}, "${e.atividade}".\n\nSalvar repetido mesmo assim?`)) return;
    manterIdenticos(e, iguais + 1);
  }
  const clash = !iguais && state.entries.find(x => x.id !== e.id && x.data === e.data && toMin(x.inicio) < toMin(e.fim) && toMin(e.inicio) < toMin(x.fim));
  if (clash && !confirm(`Esse horário se sobrepõe a "${clash.atividade}" (${clash.inicio}–${clash.fim}). Salvar mesmo assim?`)) return;
  const antes = state.entries.find(x => x.id === e.id);
  salvarLancamento(e);
  // processo repetido no dia ou no mês: avisa, sem bloquear (na edição, só se mudou o processo ou a data)
  const confere = !antes || chaveProc(antes.processo) !== chaveProc(e.processo) || antes.data !== e.data;
  const noDia = confere ? vezesNoDia(repetidos(state.entries), e) : 0, noMes = confere ? vezesNoMes(repetidos(state.entries, 'mes'), e) : 0;
  if (noDia > 1) toast(`Salvo, mas atenção: o processo ${e.processo} aparece ${noDia}× em ${br(e.data).slice(0, 5)} e ${noMes}× no mês. Confira se não foi lançado em dobro.`, 'aviso');
  else if (noMes > 1) toast(`Salvo. O processo ${e.processo} já aparece ${noMes}× em ${nomeMes(e.data.slice(0, 7))}.`, 'aviso');
  else toast(editing ? 'Atividade atualizada' : `Salvo: ${fmtH(e.horas)} · ${e.atividade}`);
  if (!editing) viewDate = e.data;
  persist(); resetForm();
  if (!matchMedia('(max-width: 699.98px)').matches) f.proc.focus(); // no celular não reabre o teclado sozinho
};

// --- lançamentos idênticos já gravados: aviso discreto; a pessoa escolhe o que remover ou diz que estão certos
const identicosBox = $('#identicosBox');
function manterIdenticos(e, quantos) { lsSet(K.mantidos, { ...lsGet(K.mantidos, {}), [idDoConteudo(e)]: quantos }); }
function identicosAbertos() { const m = lsGet(K.mantidos, {}); return gruposIdenticos(state.entries).filter(g => g.length > (m[idDoConteudo(g[0])] || 0)); }
function renderIdenticos() {
  const gs = identicosAbertos(), n = gs.reduce((s, g) => s + g.length - 1, 0), b = $('#btnIdenticos');
  b.hidden = !n; b.textContent = n === 1 ? '1 lançamento repetido por inteiro · Conferir' : `${n} lançamentos repetidos por inteiro · Conferir`;
  if (!identicosBox.open) return;
  if (!gs.length) { identicosBox.close(); return; }
  $('#identicosLista').innerHTML = gs.map((g, i) => `<div class="grupo"><b>${br(g[0].data)} · ${g[0].inicio}–${g[0].fim}</b><div>${esc(g[0].processo)}</div><div>${esc(g[0].atividade)}</div>
    <ul>${g.map((e, k) => `<li><span class="grow">Cópia ${k + 1}${e.subiu ? ' · Subiu' : ''}</span><button type="button" class="btn btn-ghost btn-chip" data-remover="${esc(e.id)}" aria-label="Remover a cópia ${k + 1}">Remover</button></li>`).join('')}</ul>
    <button type="button" class="btn btn-ghost btn-chip" data-manter="${i}">Estão certos, manter os ${g.length}</button></div>`).join('');
}
$('#btnIdenticos').onclick = () => { identicosBox.showModal(); renderIdenticos(); };
$('#identicosFechar').onclick = () => identicosBox.close();
$('#identicosLista').onclick = ev => {
  const r = ev.target.closest('[data-remover]'), m = ev.target.closest('[data-manter]');
  if (r) {
    const e = state.entries.find(x => x.id === r.dataset.remover);
    if (!e || !confirm(`Remover esta cópia de "${e.atividade}" (${br(e.data)}, ${e.inicio}–${e.fim})? A outra continua.`)) return;
    removerLancamento(e.id); if (editing === e.id) resetForm(); persist();
  } else if (m) { const g = identicosAbertos()[+m.dataset.manter]; if (g) manterIdenticos(g[0], g.length); renderIdenticos(); }
};

// --- autocomplete de atividade (estilo busca)
const sug = $('#sug'); let sugItems = [], sugIdx = -1;
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function allAtivs() {
  const seen = new Map(); ATIVIDADES.concat(state.entries.map(e => e.atividade)).forEach(a => { const k = norm(a); if (a && !seen.has(k)) seen.set(k, a); });
  return [...seen.values()];
}
function showSug() {
  const q = norm(f.ativ.value.trim());
  sugItems = allAtivs().filter(a => !q || norm(a).includes(q)).sort((a, b) => norm(a).indexOf(q) - norm(b).indexOf(q)).slice(0, 8);
  if (sugItems.length === 1 && norm(sugItems[0]) === q) sugItems = [];
  sugIdx = -1;
  sug.innerHTML = sugItems.map((a, i) => {
    const p = q ? norm(a).indexOf(q) : -1;
    const html = p < 0 ? esc(a) : esc(a.slice(0, p)) + '<mark>' + esc(a.slice(p, p + q.length)) + '</mark>' + esc(a.slice(p + q.length));
    return `<li role="option" data-i="${i}">${html}</li>`;
  }).join('');
  sug.hidden = !sugItems.length; f.ativ.setAttribute('aria-expanded', String(!sug.hidden));
}
function pick(i) { f.ativ.value = sugItems[i]; sug.hidden = true; f.ativ.classList.remove('invalid'); }
f.ativ.oninput = showSug; f.ativ.onfocus = showSug;
f.ativ.onblur = () => setTimeout(() => sug.hidden = true, 120);
sug.onmousedown = e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(+li.dataset.i); } };
f.ativ.onkeydown = e => {
  if (sug.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + sugItems.length) % sugItems.length;
    [...sug.children].forEach((li, i) => li.classList.toggle('on', i === sugIdx));
  } else if (e.key === 'Tab' && sugItems.length) pick(Math.max(sugIdx, 0)); // Tab completa com o 1º da lista
  else if (e.key === 'Enter' && sugIdx >= 0) { e.preventDefault(); pick(sugIdx); }
  else if (e.key === 'Escape') sug.hidden = true;
};

// --- lista
function trocarPeriodo(v) {
  listView = v; mostrados = PARTE; if (v !== 'total') viewRecolhida = v;
  [...$('#seg').children].forEach(x => { x.classList.toggle('on', x.dataset.view === v); x.setAttribute('aria-pressed', String(x.dataset.view === v)); });
}
$('#seg').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.view !== 'total') { q.de.value = q.ate.value = ''; } // dia ou mês escolhido na mão substitui as datas
  trocarPeriodo(b.dataset.view); periodoAntes = listView; filtrando = temFiltro(); renderList();
};

// --- filtros da lista expandida: só mudam o que aparece, nunca os dados
const q = { proc: $('#qProc'), de: $('#qDe'), ate: $('#qAte') };
let exato = '', periodoAntes = null, timerBusca = 0; // exato: chave do processo aberto pelo duplo clique
const dataOu = el => dataValida(el.value) ? el.value : '';           // data pela metade ainda não filtra
const filtros = () => ({ busca: q.proc.value, exato, de: dataOu(q.de), ate: dataOu(q.ate) });
const temFiltro = () => { const x = filtros(); return !!(chaveProc(x.busca) || x.exato || x.de || x.ate); };
function zerarFiltros() { clearTimeout(timerBusca); q.proc.value = q.de.value = q.ate.value = ''; exato = ''; periodoAntes = null; filtrando = false; }
let filtrando = false;
// ao começar a filtrar, a lista passa para Total: nenhum resultado fica escondido pelo dia ou mês; sem filtro, volta ao que estava
function filtroMudou(porData) {
  const tem = temFiltro();
  if (tem && !filtrando) { periodoAntes = listView; trocarPeriodo('total'); }
  else if (tem && porData && (dataOu(q.de) || dataOu(q.ate))) trocarPeriodo('total');
  else if (!tem && filtrando) trocarPeriodo(periodoAntes || viewRecolhida);
  filtrando = tem; mostrados = PARTE; renderLinhas();
}
function limparFiltros() { const p = periodoAntes; zerarFiltros(); trocarPeriodo(p || listView); renderLinhas(); }
q.proc.oninput = () => { exato = ''; clearTimeout(timerBusca); timerBusca = setTimeout(filtroMudou, 150); };
q.de.oninput = q.ate.oninput = () => filtroMudou(true);
$('#btnLimpar').onclick = () => { limparFiltros(); q.proc.focus({ preventScroll: true }); };
$('#btnVerFora').onclick = () => { trocarPeriodo('total'); renderLinhas(); };
$('#filtros').onkeydown = e => {
  if (e.key === 'Escape' && (temFiltro() || q.proc.value)) { e.preventDefault(); limparFiltros(); }
  else if (e.key === 'Enter' && e.target === q.proc) { clearTimeout(timerBusca); filtroMudou(); }
};
// todos os lançamentos de um processo, em todas as datas
function verProcesso(id) {
  const e = state.entries.find(x => x.id === id), k = e && chaveProc(e.processo);
  if (!e || vezesNoTotal(contagens().total, e) < 2 || exato === k) return;
  const antes = filtrando ? periodoAntes : listView;
  if (!pgLancar.classList.contains('expandida')) expandir(true);
  zerarFiltros(); q.proc.value = e.processo; exato = k; periodoAntes = antes; filtrando = true;
  trocarPeriodo('total'); renderLinhas(); window.scrollTo(0, 0); $('#btnLimpar').focus({ preventScroll: true });
}
const linhaRepetida = e => !e.target.closest('button, a, input') && e.target.closest('[data-rep]');
// Num duplo clique a lista pode mudar entre o 1º e o 2º clique; o que vale é onde a sequência começou:
// num botão, nunca vira filtro; e os cliques seguintes não agem em outro botão que tenha ido parar embaixo do mouse.
const botaoDe = e => { const b = e.target.closest('button, a, input'); return b ? [b.dataset.act, b.dataset.id, b.dataset.proc, b.id].join('|') : ''; };
let comecoEm = '';
document.addEventListener('mousedown', e => { if (e.detail <= 1) comecoEm = botaoDe(e); }, true);
$('#lista').addEventListener('mousedown', e => { if (e.detail > 1 && linhaRepetida(e)) e.preventDefault(); }); // duplo clique sem selecionar texto
$('#lista').ondblclick = e => { const l = !comecoEm && linhaRepetida(e); if (l) verProcesso(l.dataset.rep); };
// só o botão muda, na tabela e no cartão: redesenhar a linha tiraria o foco e o botão de baixo do mouse
function alternarSubiu(en) {
  const sim = !en.subiu; salvarLancamento({ ...en, subiu: sim }); gravar(); renderIdenticos(); setStatus(); agendarSync();
  document.querySelectorAll(`#lista [data-act="subiu"][data-id="${CSS.escape(en.id)}"]`).forEach(b => {
    b.classList.toggle('on', sim); b.setAttribute('aria-pressed', String(sim)); b.setAttribute('aria-label', `Subiu no sistema: ${sim ? 'sim' : 'não'}`);
    if (b.title) b.title = sim ? 'Subiu' : 'Ainda não subiu';
    const t = b.querySelector('span'); if (t) t.textContent = sim ? 'Subiu' : 'Não subiu';
  });
}

$('#lista').onclick = e => {
  if (e.detail > 1 && botaoDe(e) !== comecoEm) return;
  const p = e.target.closest('button[data-proc]'); if (p) { verProcesso(p.dataset.proc); return; }
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const en = state.entries.find(x => x.id === b.dataset.id); if (!en) return;
  if (b.dataset.act === 'subiu') { alternarSubiu(en); return; }
  if (b.dataset.act === 'del') {
    if (!confirm(`Remover "${en.atividade}" de ${br(en.data)} (${en.inicio}–${en.fim})?`)) return;
    removerLancamento(en.id); if (editing === en.id) resetForm(); persist(); toast('Removido');
  } else {
    editing = en.id; f.data.value = en.data; f.ini.value = en.inicio; f.fim.value = en.fim; f.proc.value = en.processo; f.ativ.value = en.atividade;
    if (pgLancar.classList.contains('expandida')) viewDate = en.data; // a lista ao lado mostra o que está sendo editado
    expandir(false); // a edição precisa do formulário
    $('#formTitle').textContent = 'Editando atividade'; $('#btnSave').textContent = 'Salvar alterações'; $('#btnCancel').hidden = false;
    updDur(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); f.ini.focus({ preventScroll: true });
  }
};
const ICON_EDIT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICON_DEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>';
const ICON_OK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

let viewDate = todayIso(); // dia/mês mostrado na lista (independe do formulário)
// quantas vezes cada processo aparece no dia, no mês e no total; refeito só quando os lançamentos mudam
let contas = {};
function contagens() {
  if (contas.de !== state.entries) contas = { de: state.entries, dia: repetidos(state.entries), mes: repetidos(state.entries, 'mes'), total: repetidos(state.entries, 'total') };
  return contas;
}
const plural = n => `${n.toLocaleString('pt-BR')} lançamento${n === 1 ? '' : 's'}`;
const somaHoras = es => fmtH(es.reduce((s, e) => s + e.horas, 0));

function renderList() {
  renderLinhas(); renderIdenticos();
  $('#procList').innerHTML = [...new Set(state.entries.map(e => e.processo))].map(p => `<option value="${esc(p)}">`).join('');
}

let linhas = [], desenhadas = 0, porMes = new Map(); // o que a lista mostra; desenhado em partes (PARTE)
function renderLinhas() {
  const d = viewDate, dia = listView === 'dia', total = listView === 'total', x = filtros(), tem = temFiltro();
  const trocadas = !!(x.de && x.ate && x.de > x.ate);
  linhas = trocadas ? [] : filtrarLancamentos(state.entries, { periodo: listView, ref: d, ...x });
  porMes = new Map();
  if (total) for (const e of linhas) { const m = e.data.slice(0, 7), t = porMes.get(m) || { n: 0, h: 0 }; t.n++; t.h += e.horas; porMes.set(m, t); }

  const nome = total ? (tem ? 'Filtrado' : 'Todos os meses') : (dia ? `Dia ${br(d).slice(0, 5)}` : `Mês ${br(d).slice(3)}`) + (tem ? ' · filtrado' : '');
  $('#listTitle').innerHTML = `${nome} · ${somaHoras(linhas)}` + (total ? '' : ' <svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>');
  $('#listTitle').disabled = total;
  $('#lista').classList.toggle('dia', dia);

  // o que está valendo, em palavras
  const oProc = x.exato ? ` · só o processo ${q.proc.value}` : chaveProc(x.busca) ? ` · processo com “${x.busca.trim()}”` : '';
  const quando = x.de && x.ate ? `de ${br(x.de)} até ${br(x.ate)}` : x.de ? `a partir de ${br(x.de)}` : x.ate ? `até ${br(x.ate)}` : total ? 'em todos os meses' : dia ? `em ${br(d)}` : `em ${nomeMes(d.slice(0, 7))}`;
  $('#filtroInfo').textContent = trocadas ? 'A data “De” é depois da data “Até”. Corrija uma das duas.' : `${plural(linhas.length)} · ${somaHoras(linhas)} · ${quando}${oProc}`;
  $('#filtroInfo').classList.toggle('erro', trocadas);
  [q.de, q.ate].forEach(i => { i.classList.toggle('invalid', trocadas); i.setAttribute('aria-invalid', String(trocadas)); });
  $('#btnLimpar').hidden = !tem;
  const fora = tem && !total ? filtrarLancamentos(state.entries, { ...x }).length - linhas.length : 0;
  $('#btnVerFora').hidden = !fora; $('#btnVerFora').textContent = `Há mais ${fora.toLocaleString('pt-BR')} em outras datas. Ver em todos os meses`;

  const vazio = trocadas ? 'Corrija as datas para ver os lançamentos.' : tem ? `Nenhum lançamento encontrado ${quando}${oProc}.` : total ? 'Nenhum lançamento ainda.' : `Nenhum lançamento ${dia ? 'neste dia' : 'neste mês'}.`;
  $('#tbody').innerHTML = linhas.length ? '' : `<tr><td colspan="7" class="empty">${esc(vazio)}</td></tr>`;
  $('#cards').innerHTML = linhas.length ? '' : `<li class="empty">${esc(vazio)}</li>`;
  desenhadas = 0; desenharAte(mostrados);
  $('#btnVerTodos').hidden = linhas.length <= 5; $('#btnVerTodos').textContent = `Ver todos os ${linhas.length} lançamentos`; // telas estreitas (app.css)
}

function desenharAte(fim) {
  const parte = linhas.slice(desenhadas, fim), rep = contagens(), total = listView === 'total', comTotal = total || temFiltro();
  // processo repetido no mês: número em vermelho + quantas vezes. No mesmo dia (possível dobro): a linha inteira em vermelho claro
  const selo = (e, n, onde, dica, cls = '') => n < 2 ? '' : ` <button type="button" class="dup-tag${cls}" data-proc="${e.id}" aria-label="${dica} Ver todos." title="${dica} Clique para ver todos.">${n}× ${onde}</button>`;
  const processo = e => {
    const n = vezesNoDia(rep.dia, e), m = vezesNoMes(rep.mes, e), t = vezesNoTotal(rep.total, e);
    return `<span class="${m > 1 ? 'proc-rep' : ''}">${esc(e.processo)}</span>` + selo(e, m, 'no mês', `Este processo aparece ${m} vezes em ${nomeMes(e.data.slice(0, 7))}.`)
      + selo(e, n, 'no dia', `Este processo aparece ${n} vezes neste dia. Confira se não foi lançado em dobro.`)
      + (comTotal && t > m ? selo(e, t, 'no total', `Este processo aparece ${t} vezes somando todos os meses.`, ' neutro') : '');
  };
  const cls = e => [vezesNoDia(rep.dia, e) >= 2 && 'dup', e.id === editing && 'editing'].filter(Boolean).join(' ');
  const abre = e => vezesNoTotal(rep.total, e) > 1 ? ` data-rep="${e.id}" title="Clique duas vezes para ver todos os lançamentos deste processo"` : '';
  const acoes = e => `<button class="btn btn-icon" data-act="edit" data-id="${e.id}" title="Editar" aria-label="Editar">${ICON_EDIT}</button><button class="btn btn-icon" data-act="del" data-id="${e.id}" title="Remover" aria-label="Remover">${ICON_DEL}</button>`;
  let mes = desenhadas ? linhas[desenhadas - 1].data.slice(0, 7) : '', tabela = '', cartoes = '';
  for (const e of parte) {
    const m = e.data.slice(0, 7);
    if (total && m !== mes) {
      mes = m; const t = porMes.get(m), txt = `<b>${nomeMes(m)}</b> <span>${plural(t.n)} · ${fmtH(t.h)}</span>`;
      tabela += `<tr class="mes-cab"><th colspan="7" scope="rowgroup">${txt}</th></tr>`; cartoes += `<li class="mes-cab">${txt}</li>`;
    }
    // desktop: tabela
    tabela += `<tr class="${cls(e)}"${abre(e)}>
      <td class="c-data">${br(e.data).slice(0, 5)}</td><td class="hora">${e.inicio}–${e.fim}</td><td class="num">${fmtH(e.horas)}</td>
      <td class="proc">${processo(e)}</td><td>${esc(e.atividade)}</td>
      <td class="sub"><button class="subiu${e.subiu ? ' on' : ''}" data-act="subiu" data-id="${e.id}" aria-pressed="${!!e.subiu}" aria-label="Subiu no sistema: ${e.subiu ? 'sim' : 'não'}" title="${e.subiu ? 'Subiu' : 'Ainda não subiu'}">${ICON_OK}</button></td>
      <td class="act">${acoes(e)}</td></tr>`;
    // celular: cartões
    cartoes += `<li class="lanc ${cls(e)}"${abre(e)}>
      <div class="lanc-top"><span class="lanc-hora"><span class="c-data">${br(e.data).slice(0, 5)} · </span>${e.inicio}–${e.fim}</span><b class="lanc-h">${fmtH(e.horas)}</b></div>
      <div class="lanc-proc">${processo(e)}</div>
      <div class="lanc-ativ">${esc(e.atividade)}</div>
      <div class="lanc-acts"><button class="subiu-pill${e.subiu ? ' on' : ''}" data-act="subiu" data-id="${e.id}" aria-pressed="${!!e.subiu}" aria-label="Subiu no sistema: ${e.subiu ? 'sim' : 'não'}">${ICON_OK}<span>${e.subiu ? 'Subiu' : 'Não subiu'}</span></button><span class="grow"></span>${acoes(e)}</div></li>`;
  }
  $('#tbody').insertAdjacentHTML('beforeend', tabela); $('#cards').insertAdjacentHTML('beforeend', cartoes);
  desenhadas += parte.length;
  const faltam = linhas.length - desenhadas, b = $('#btnMais');
  b.hidden = !faltam; b.textContent = `Mostrar mais (faltam ${faltam.toLocaleString('pt-BR')})`;
  vigia.unobserve(b); if (faltam) vigia.observe(b); // observar de novo avisa outra vez se o botão ainda estiver à vista
}
function mostrarMais() { mostrados = desenhadas + PARTE; desenharAte(mostrados); }
const vigia = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) mostrarMais(); }, { rootMargin: '600px' });
$('#btnMais').onclick = mostrarMais;
