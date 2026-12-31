'use strict';
/* ================= Planilha (xlsx) ================= */
// normaliza valores que o Excel pode ter convertido (Date, fração de dia, texto)
function normData(v) {
  if (v instanceof Date) return iso(v);
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
  return '';
}
function normHora(v) {
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === 'number') return fromMin(Math.round(v * 1440));
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); return m ? `${pad(m[1])}:${m[2]}` : '';
}

function toWorkbook(s) {
  const wb = XLSX.utils.book_new();
  const rows = [...s.entries].sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio)).map(e => ({
    'Data': br(e.data), 'Início': e.inicio, 'Fim': e.fim, 'Horas': +e.horas.toFixed(2), 'Processo': e.processo, 'Atividade': e.atividade, 'Subiu': e.subiu ? 'Sim' : 'Não', 'ID': e.id }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { header: ['Data', 'Início', 'Fim', 'Horas', 'Processo', 'Atividade', 'Subiu', 'ID'] }), 'Lancamentos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.folgas.map(f => ({ 'Data': br(f.data), 'Motivo': f.motivo })), { header: ['Data', 'Motivo'] }), 'Folgas');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 'Minimo': s.config.minimo, 'Meta': s.config.meta }]), 'Config');
  wb.Sheets.Lancamentos['!cols'] = [{ wch: 11 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 28 }, { wch: 60 }, { wch: 6 }, { wch: 38 }];
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
function fromWorkbook(buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { raw: true }) : [];
  const entries = rows('Lancamentos').map(r => {
    const e = { id: String(r.ID || crypto.randomUUID()), data: normData(r.Data), inicio: normHora(r['Início']), fim: normHora(r.Fim),
      processo: String(r.Processo ?? ''), atividade: String(r.Atividade ?? ''), subiu: r.Subiu === true || /^s/i.test(String(r.Subiu ?? '')) };
    e.horas = e.inicio && e.fim ? (toMin(e.fim) - toMin(e.inicio)) / 60 : Number(r.Horas) || 0;
    return e;
  }).filter(e => e.data);
  const folgas = rows('Folgas').map(r => ({ data: normData(r.Data), motivo: String(r.Motivo ?? '') })).filter(f => f.data);
  const c = rows('Config')[0] || {};
  return { entries, folgas, config: { minimo: Number(c.Minimo) || 120, meta: Number(c.Meta) || 140 } };
}
// une dois estados por id (evita perder lançamentos se uma gravação anterior falhou)
function merge(a, b) {
  const byId = new Map(a.entries.map(e => [e.id, e])); b.entries.forEach(e => byId.set(e.id, e));
  const fol = new Map(a.folgas.map(f => [f.data, f])); b.folgas.forEach(f => fol.set(f.data, f));
  return { entries: [...byId.values()], folgas: [...fol.values()], config: b.config };
}


/* ================= Backup ================= */
async function backup() {
  const n = new Date(), name = `${iso(n)}_${pad(n.getHours())}h${pad(n.getMinutes())}.xlsx`, data = toWorkbook(state);
  try {
    if (dir) { await writeFile(await dir.getDirectoryHandle('backups', { create: true }), name, data); toast(`Backup salvo: backups/${name}`); }
    else download(new Blob([data]), name);
    lsSet('horasadv.lastBackup', iso(n));
  } catch (e) { console.error(e); toast('Falha no backup: ' + e.message, true); }
}
const modal = $('#modal');
function checkBackup(force) {
  const n = new Date();
  if (force || (n.getHours() >= 17 && lsGet('horasadv.lastPrompt', '') !== iso(n) && lsGet('horasadv.lastBackup', '') !== iso(n))) {
    lsSet('horasadv.lastPrompt', iso(n)); modal.hidden = false; $('#mBackup').focus();
  }
}
$('#mBackup').onclick = async () => { modal.hidden = true; await backup(); };
$('#mLater').onclick = () => modal.hidden = true;
modal.onkeydown = e => { if (e.key === 'Escape') modal.hidden = true; };

/* ================= Salvar / Usar arquivo ================= */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
$('#btnSaveFile').onclick = () => {
  if (!window.XLSX) return toast('Biblioteca de planilha não carregou (sem internet?).', true);
  download(new Blob([toWorkbook(state)], { type: XLSX_MIME }), `horas_${todayIso()}.xlsx`);
};
let fileMode = 'usar';
function openFile(mode) {
  if (!window.XLSX) return toast('Biblioteca de planilha não carregou (sem internet?).', true);
  fileMode = mode; $('#fileIn').click();
}
$('#btnUseFile').onclick = () => openFile('usar');
$('#btnMergeFile').onclick = () => openFile('juntar');
$('#fileIn').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const imp = fromWorkbook(await file.arrayBuffer());
    if (fileMode === 'juntar') {
      const ids = new Set(state.entries.map(x => x.id)), novos = imp.entries.filter(x => !ids.has(x.id)).length;
      state = merge(imp, state); // o que já está no sistema prevalece; mesmo ID não entra de novo
      toast(`Planilhas juntadas: ${novos} novo(s), ${imp.entries.length - novos} repetido(s) ignorado(s).`);
    } else {
      if (state.entries.length && !confirm(`Trocar os ${state.entries.length} lançamento(s) atuais pelos ${imp.entries.length} de "${file.name}"?\n\nPara somar as duas planilhas, use "Juntar planilhas".`)) return;
      if (dir && state.entries.length) await backup(); // cópia de segurança antes de trocar
      state = imp;
      toast(`${file.name}: ${imp.entries.length} lançamento(s) carregado(s).`);
    }
    persist(); resetForm();
  } catch (err) { console.error(err); toast('Não consegui ler esse arquivo: ' + err.message, true); }
};

$('#btnConnect').onclick = async () => {
  try {
    const h = await window.showDirectoryPicker({ id: 'horasadv', mode: 'readwrite' });
    if (await openDir(h, true)) { await saveHandle(h); toast(`Conectado: ${h.name}/${FILE}`); }
  } catch (e) { if (e.name !== 'AbortError') toast('Não foi possível abrir a pasta: ' + e.message, true); }
};
