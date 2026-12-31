'use strict';
/* ================= UI ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg, err) {
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), err ? 7000 : 2600);
}
function setStatus(kind) {
  const s = $('#status');
  if (kind === 'erro') { s.className = 'badge badge-danger badge-dot status'; s.textContent = 'Erro ao gravar'; return; }
  if (dir) { s.className = 'badge badge-success status'; s.textContent = `Salvo em ${dir.name}/${FILE}`; }
  else { s.className = 'badge badge-warning badge-dot status'; s.textContent = 'Só no navegador'; }
  const c = $('#connect');
  c.hidden = !!dir;
  $('#connectMsg').innerHTML = fsOk
    ? 'Escolha a pasta onde a planilha <b>horas.xlsx</b> e os backups ficarão salvos (ex.: a pasta HorasAdv no Drive). Até lá os dados ficam só neste navegador.'
    : 'Este navegador não grava arquivos direto. Use <b>Chrome ou Edge</b>. Por enquanto os dados ficam no navegador e o botão Backup baixa a planilha.';
  $('#btnConnect').hidden = !fsOk;
  $('#connectSum').textContent = fsOk ? 'Os dados ainda estão só neste navegador' : 'Este navegador não grava arquivos direto';
}

// --- abas
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + b.dataset.tab));
  render();
});

// --- formulário
const f = { data: $('#fData'), ini: $('#fIni'), fim: $('#fFim'), proc: $('#fProc'), ativ: $('#fAtiv') };
let editing = null, listView = 'dia';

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
  const inp = listView === 'dia' ? $('#pickDay') : $('#pickMonth');
  inp.value = listView === 'dia' ? viewDate : viewDate.slice(0, 7);
  try { inp.showPicker(); } catch { inp.style.pointerEvents = 'auto'; inp.focus(); inp.click(); }
};
$('#pickDay').onchange = e => { if (e.target.value) { viewDate = e.target.value; render(); } };
$('#pickMonth').onchange = e => { const v = e.target.value; if (v) { viewDate = v === todayIso().slice(0, 7) ? todayIso() : v + '-01'; render(); } };
$('#btnCancel').onclick = resetForm;

$('#form').onsubmit = ev => {
  ev.preventDefault();
  const bad = [];
  if (!f.data.value) bad.push(f.data);
  if (!f.ini.value) bad.push(f.ini);
  if (!f.fim.value || (f.ini.value && toMin(f.fim.value) <= toMin(f.ini.value))) bad.push(f.fim);
  if (!f.proc.value.trim()) bad.push(f.proc);
  if (!f.ativ.value.trim()) bad.push(f.ativ);
  Object.values(f).forEach(i => i.classList.toggle('invalid', bad.includes(i)));
  if (bad.length) { bad[0].focus(); toast(bad.includes(f.fim) && f.fim.value ? 'O fim precisa ser depois do início.' : 'Preencha os campos destacados.', true); return; }
  const e = { id: editing || crypto.randomUUID(), data: f.data.value, inicio: f.ini.value, fim: f.fim.value,
    horas: (toMin(f.fim.value) - toMin(f.ini.value)) / 60, processo: f.proc.value.trim(), atividade: f.ativ.value.trim(),
    subiu: !!state.entries.find(x => x.id === editing)?.subiu };
  const clash = state.entries.find(x => x.id !== e.id && x.data === e.data && toMin(x.inicio) < toMin(e.fim) && toMin(e.inicio) < toMin(x.fim));
  if (clash && !confirm(`Esse horário se sobrepõe a "${clash.atividade}" (${clash.inicio}–${clash.fim}). Salvar mesmo assim?`)) return;
  state.entries = state.entries.filter(x => x.id !== e.id).concat(e);
  toast(editing ? 'Atividade atualizada' : `Salvo: ${fmtH(e.horas)} · ${e.atividade}`);
  persist(); resetForm(); f.proc.focus();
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
$('#seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; listView = b.dataset.view;
  [...$('#seg').children].forEach(x => x.classList.toggle('on', x === b)); render(); };
$('#tbody').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const en = state.entries.find(x => x.id === b.dataset.id); if (!en) return;
  if (b.dataset.act === 'subiu') { en.subiu = !en.subiu; persist(); return; }
  if (b.dataset.act === 'del') {
    if (!confirm(`Remover "${en.atividade}" de ${br(en.data)} (${en.inicio}–${en.fim})?`)) return;
    state.entries = state.entries.filter(x => x.id !== en.id); if (editing === en.id) resetForm(); persist(); toast('Removido');
  } else {
    editing = en.id; f.data.value = en.data; f.ini.value = en.inicio; f.fim.value = en.fim; f.proc.value = en.processo; f.ativ.value = en.atividade;
    $('#formTitle').textContent = 'Editando atividade'; $('#btnSave').textContent = 'Salvar alterações'; $('#btnCancel').hidden = false;
    updDur(); render(); f.ini.focus(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};
const ICON_EDIT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICON_DEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>';

let viewDate = todayIso(); // dia/mês mostrado na lista (independe do formulário)
function renderList() {
  const d = viewDate;
  const rows = state.entries.filter(e => listView === 'dia' ? e.data === d : e.data.startsWith(d.slice(0, 7)))
    .sort((a, b) => (b.data + b.inicio).localeCompare(a.data + a.inicio));
  const tot = rows.reduce((s, e) => s + e.horas, 0);
  $('#listTitle').innerHTML = (listView === 'dia' ? `Dia ${br(d).slice(0, 5)}` : `Mês ${br(d).slice(3)}`) + ` · ${fmtH(tot)} <svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
  $('#tbody').closest('table').classList.toggle('dia', listView === 'dia');
  $('#tbody').innerHTML = rows.length ? rows.map(e => `<tr class="${e.id === editing ? 'editing' : ''}">
      <td class="c-data">${br(e.data).slice(0, 5)}</td><td class="hora">${e.inicio}–${e.fim}</td><td class="num">${fmtH(e.horas)}</td>
      <td class="proc">${esc(e.processo)}</td><td>${esc(e.atividade)}</td>
      <td class="sub"><button class="subiu${e.subiu ? ' on' : ''}" data-act="subiu" data-id="${e.id}" aria-pressed="${!!e.subiu}" aria-label="Subiu no sistema: ${e.subiu ? 'sim' : 'não'}" data-tip="${e.subiu ? 'Subiu' : 'Ainda não subiu'}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></button></td>
      <td class="act"><button class="btn btn-icon" data-act="edit" data-id="${e.id}" data-tip="Editar" aria-label="Editar">${ICON_EDIT}</button><button class="btn btn-icon" data-act="del" data-id="${e.id}" data-tip="Remover" aria-label="Remover">${ICON_DEL}</button></td></tr>`).join('')
    : `<tr><td colspan="7" class="empty">Nenhum lançamento ${listView === 'dia' ? 'neste dia' : 'neste mês'}.</td></tr>`;
  $('#procList').innerHTML = [...new Set(state.entries.map(e => e.processo))].map(p => `<option value="${esc(p)}">`).join('');
}
