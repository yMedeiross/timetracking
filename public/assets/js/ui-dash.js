'use strict';
// --- dashboard
const dMes = $('#dMes');
function gauge(feito, min, meta) {
  const max = Math.max(meta * 1.15, feito), cx = 150, cy = 150, r = 120;
  const pt = v => { const a = Math.PI * (1 - Math.min(v, max) / max); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (v0, v1) => { const [x0, y0] = pt(v0), [x1, y1] = pt(v1); return `M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`; };
  const cor = feito >= meta ? 'var(--success)' : feito >= min ? 'var(--warning)' : 'var(--orange)';
  const tick = (v, lbl) => { const a = Math.PI * (1 - v / max), x0 = cx + (r - 22) * Math.cos(a), y0 = cy - (r - 22) * Math.sin(a), x1 = cx + (r + 14) * Math.cos(a), y1 = cy - (r + 14) * Math.sin(a), xt = cx + (r + 26) * Math.cos(a), yt = cy - (r + 26) * Math.sin(a);
    return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="var(--graphite)" stroke-width="2"/><text x="${xt}" y="${yt}" text-anchor="middle" font-size="11" font-weight="800" fill="var(--graphite)">${lbl}</text>`; };
  const pct = Math.round(feito / meta * 100);
  $('#gauge').innerHTML = `<path d="${arc(0, max)}" fill="none" stroke="#ececec" stroke-width="22" stroke-linecap="round"/>
    ${feito > 0 ? `<path d="${arc(0, Math.max(feito, max * .005))}" fill="none" stroke="${cor}" stroke-width="22" stroke-linecap="round" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"><animate attributeName="stroke-dashoffset" from="100" to="0" dur=".9s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1"/></path>` : ''}
    ${tick(min, min + 'h')}${tick(meta, meta + 'h')}
    <text x="150" y="128" text-anchor="middle" font-family="Manrope" font-weight="800" font-size="40" fill="var(--graphite)">${fmtH(feito)}</text>
    <text x="150" y="152" text-anchor="middle" font-size="12" font-weight="700" fill="var(--gray)">${pct}% da meta</text>`;
  $('#gauge').setAttribute('aria-label', `${fmtH(feito)} de ${meta}h no mês`);
}
function renderDash() {
  const { minimo, meta } = state.config, ym = dMes.value, hoje = todayIso();
  const k = calcKpis({ ym, entries: state.entries, folgas: state.folgas, minimo, meta, hoje });
  $('#legend').innerHTML = `<span class="badge badge-danger">Abaixo de ${minimo}h</span><span class="badge badge-warning">Mínimo ${minimo}h</span><span class="badge badge-success">Meta ${meta}h</span>`;
  gauge(k.feito, minimo, meta);
  const pd = v => v === null ? '—' : fmtH(v);
  const card = (t, body, tip, d) => `<div class="card card-hover kpi reveal ${d}"><div class="h6" style="color:var(--gray)">${t}</div>${body}<div class="caption">${tip}</div></div>`;
  const pair = (a, b, red) => `<div class="pair"><div><span class="caption">Mínimo ${minimo}h</span><b ${red && a !== '0h' ? 'style="color:var(--danger)"' : ''}>${a}</b></div><div><span class="caption">Meta ${meta}h</span><b ${red && b !== '0h' ? 'style="color:var(--danger)"' : 'style="color:var(--orange)"'}>${b}</b></div></div>`;
  $('#kpis').innerHTML =
    card('Média de horas por dia', `<div class="big">${fmtH(k.media)}<small> /dia</small></div>`, `Ideal: ${fmtH(k.min.ideal)} (mín.) · ${fmtH(k.meta.ideal)} (meta)`, 'd1') +
    card('Média necessária nos dias restantes', pair(pd(k.min.porDia), pd(k.meta.porDia)), `${k.restantes} dia(s) útil(eis) restante(s), contando hoje`, 'd2') +
    card('Horas para repor', pair(fmtH(k.min.repor), fmtH(k.meta.repor), true), `Atraso dos ${k.passados} dia(s) útil(eis) já passados (sem hoje)`, 'd3') +
    card('Faltam no mês', pair(fmtH(k.min.falta), fmtH(k.meta.falta)), `${k.uteis} dias úteis no mês · feito ${fmtH(k.feito)}`, 'd4');

  const [y] = ym.split('-').map(Number), fer = feriados(y);
  const items = Object.entries(fer).filter(([d]) => d.startsWith(ym)).map(([d, n]) => ({ d, n, fixo: true }))
    .concat(state.folgas.filter(x => x.data.startsWith(ym)).map(x => ({ d: x.data, n: x.motivo || 'Folga' })))
    .sort((a, b) => a.d.localeCompare(b.d));
  $('#folgas').innerHTML = items.length ? items.map(i => `<li><span>${br(i.d).slice(0, 5)}</span><span class="grow">${esc(i.n)}</span>${i.fixo
    ? '<span class="badge">Feriado</span>' : `<span class="badge badge-orange">Folga</span><button class="btn btn-icon" data-fol="${i.d}" aria-label="Remover folga" data-tip="Remover">${ICON_DEL}</button>`}</li>`).join('')
    : '<li class="caption">Nenhum feriado ou folga neste mês.</li>';
  renderCal(); renderWeek();
}
let weekStart = segunda(todayIso());
const horasDia = () => state.entries.reduce((m, e) => (m[e.data] = (m[e.data] || 0) + e.horas, m), {});
function infoDia(s, fol) {
  const fer = feriados(+s.slice(0, 4))[s], w = toDate(s).getDay();
  const folga = fol.has(s) ? (fol.get(s) || 'Folga') : '';
  return { off: w === 0 || w === 6 || !!fer || !!folga, nota: fer || folga };
}
function renderCal() {
  const ym = dMes.value, hd = horasDia(), fol = new Map(state.folgas.map(x => [x.data, x.motivo])), hoje = todayIso();
  const first = ym + '-01', lead = (toDate(first).getDay() + 6) % 7, wkEnd = addDays(weekStart, 6);
  let html = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(d => `<div class="dow">${d}</div>`).join('') + '<div class="day blank"></div>'.repeat(lead);
  for (let s = first; s.startsWith(ym); s = addDays(s, 1)) {
    const { off, nota } = infoDia(s, fol), h = hd[s] || 0;
    const cls = ['day', off && 'off', s === hoje && 'today', s >= weekStart && s <= wkEnd && 'sel'].filter(Boolean).join(' ');
    html += `<button type="button" class="${cls}" data-day="${s}" aria-label="${br(s)}: ${h ? fmtH(h) : 'sem horas'}${nota ? ' · ' + esc(nota) : ''}">`
      + `<span class="n">${+s.slice(8)}</span>${nota && !h ? `<span class="t" title="${esc(nota)}">${esc(nota)}</span>` : ''}<span class="h">${h ? fmtH(h) : ''}</span></button>`;
  }
  $('#cal').innerHTML = html;
}
$('#cal').onclick = e => { const b = e.target.closest('[data-day]'); if (!b) return; weekStart = segunda(b.dataset.day); renderCal(); renderWeek(); };
function renderWeek() {
  const hd = horasDia(), fol = new Map(state.folgas.map(x => [x.data, x.motivo])), hoje = todayIso();
  const { minimo, meta } = state.config;
  const ideal = calcKpis({ ym: addDays(weekStart, 3).slice(0, 7), entries: [], folgas: state.folgas, minimo, meta, hoje }).meta.ideal;
  const dias = [...Array(7)].map((_, i) => { const s = addDays(weekStart, i); return { s, h: hd[s] || 0, n: state.entries.filter(e => e.data === s).length, ...infoDia(s, fol) }; });
  const tot = dias.reduce((a, d) => a + d.h, 0), uteis = dias.filter(d => !d.off).length;
  const max = Math.max(ideal * 1.3, ...dias.map(d => d.h), 1);
  const nomes = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const plot = 240 - 36 - 22; // px disponíveis para a barra (altura - eixo - rótulo)
  $('#wkTitle').textContent = `Semana ${br(weekStart).slice(0, 5)} – ${br(addDays(weekStart, 6)).slice(0, 5)}`;
  $('#wkSub').textContent = `Total ${fmtH(tot)} · meta da semana ${fmtH(ideal * uteis)} (${uteis} dia(s) útil(eis))`;
  $('#wk').innerHTML = dias.map((d, i) => `<div class="col${d.off ? ' off' : ''}${d.s === hoje ? ' today' : ''}" tabindex="0" data-tip="${nomes[i]} ${br(d.s).slice(0, 5)} · ${fmtH(d.h)} · ${d.n} lançamento(s)${d.nota ? ' · ' + esc(d.nota) : ''}">`
      + (d.h ? `<span class="v">${fmtH(d.h)}</span><div class="bar" style="height:${(d.h / max * plot).toFixed(1)}px;animation-delay:${i * 50}ms"></div>` : '')
      + `<span class="x"><b>${nomes[i]}</b>${br(d.s).slice(0, 5)}</span></div>`).join('')
    + `<div class="base"></div><div class="ref" style="bottom:${(36 + ideal / max * plot).toFixed(1)}px"><span>Meta/dia ${fmtH(ideal)}</span></div>`;
  $('#wk').setAttribute('aria-label', `Horas por dia na semana de ${br(weekStart)}: ` + dias.map((d, i) => `${nomes[i]} ${fmtH(d.h)}`).join(', '));
}
$('#wkPrev').onclick = () => { weekStart = addDays(weekStart, -7); renderCal(); renderWeek(); };
$('#wkNext').onclick = () => { weekStart = addDays(weekStart, 7); renderCal(); renderWeek(); };
dMes.onchange = () => { const h = todayIso(); weekStart = segunda(h.startsWith(dMes.value) ? h : dMes.value + '-01'); renderDash(); };
$('#btnFolga').onclick = () => {
  const d = $('#folData').value; if (!d) { $('#folData').classList.add('invalid'); return; }
  $('#folData').classList.remove('invalid');
  salvarFolga(d, $('#folMotivo').value.trim());
  $('#folMotivo').value = ''; dMes.value = d.slice(0, 7); persist(); toast('Folga adicionada — meta redistribuída');
};
$('#folgas').onclick = e => { const b = e.target.closest('[data-fol]'); if (!b) return; removerFolga(b.dataset.fol); persist(); };

$('#btnCsv').onclick = () => {
  const ym = dMes.value, q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = state.entries.filter(e => e.data.startsWith(ym)).sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio));
  const csv = ['Data;Início;Fim;Horas;Processo;Atividade;Subiu'].concat(rows.map(e =>
    [br(e.data), e.inicio, e.fim, e.horas.toFixed(2).replace('.', ','), q(e.processo), q(e.atividade), e.subiu ? 'Sim' : 'Não'].join(';'))).join('\r\n');
  download(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `horas_${ym}.csv`);
};
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

function render() {
  renderList();
  const k = calcKpis({ ym: todayIso().slice(0, 7), entries: state.entries, folgas: state.folgas, ...state.config, hoje: todayIso() });
  $('#mHoje').textContent = fmtH(state.entries.filter(e => e.data === todayIso()).reduce((s, e) => s + e.horas, 0));
  $('#mMes').textContent = `${fmtH(k.feito)} / ${state.config.meta}h`;
  $('#mNec').textContent = k.meta.porDia === null ? '—' : fmtH(k.meta.porDia);
  if ($('#page-dash').classList.contains('active')) renderDash();
  const un = $('#userName'), nome = state.config.nome || '';
  if (document.activeElement !== un && un.textContent !== nome) un.textContent = nome;
}
