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
const horasMes = (v, padrao) => { const n = Number(v); return n >= 1 && n <= 744 ? n : padrao; }; // limite do servidor: 1 a 744
// lê a planilha e já devolve só o que o servidor aceita (docs/api.md): id válido, fim depois do início, textos dentro do limite.
// "ignorados" = linhas descartadas por estarem sem data ou com horário inválido
function fromWorkbook(buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { raw: true }) : [];
  const vistos = new Set();
  const todas = rows('Lancamentos').map(r => {
    let id = String(r.ID ?? '').trim();
    if (!idValido(id) || vistos.has(id)) id = uid();
    vistos.add(id);
    const e = { id, data: normData(r.Data), inicio: normHora(r['Início']), fim: normHora(r.Fim),
      processo: String(r.Processo ?? '').trim().slice(0, 120) || '(sem processo)', atividade: String(r.Atividade ?? '').trim().slice(0, 300) || '(sem atividade)',
      subiu: r.Subiu === true || /^s/i.test(String(r.Subiu ?? '')) };
    e.horas = horasDe(e);
    return e;
  });
  const entries = todas.filter(e => e.data && e.horas > 0);
  const folgas = new Map(rows('Folgas').map(r => ({ data: normData(r.Data), motivo: String(r.Motivo ?? '').trim().slice(0, 200) })).filter(f => f.data).map(f => [f.data, f]));
  const c = rows('Config')[0] || {};
  return { entries, folgas: [...folgas.values()], config: { minimo: horasMes(c.Minimo, 120), meta: horasMes(c.Meta, 140) }, ignorados: todas.length - entries.length };
}

/* ================= Salvar / Usar arquivo / Juntar ================= */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const semXlsx = () => window.XLSX ? false : (toast('A biblioteca de planilha não carregou. Recarregue a página e tente de novo.', true), true);
$('#btnSaveFile').onclick = () => {
  if (semXlsx()) return;
  download(new Blob([toWorkbook(state)], { type: XLSX_MIME }), `horas_${todayIso()}.xlsx`);
};
let fileMode = 'usar';
function openFile(mode) {
  if (semXlsx()) return;
  fileMode = mode; $('#fileIn').click();
}
$('#btnUseFile').onclick = () => openFile('usar');
$('#btnMergeFile').onclick = () => openFile('juntar');
$('#fileIn').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const imp = fromWorkbook(await file.arrayBuffer());
    const ign = imp.ignorados ? ` ${imp.ignorados} linha(s) sem data ou com horário inválido ficaram de fora.` : '';
    if (fileMode === 'juntar') {
      const novos = juntarPlanilha(imp); // o que já está no sistema prevalece; mesmo ID não entra de novo
      toast(`Planilhas juntadas: ${novos} novo(s), ${imp.entries.length - novos} repetido(s) ignorado(s).${ign}`, ign ? 'aviso' : undefined);
    } else {
      if (state.entries.length && !confirm(`Trocar os ${state.entries.length} lançamento(s) atuais pelos ${imp.entries.length} de "${file.name}"?\n\nPara somar as duas planilhas, use "Juntar planilhas".`)) return;
      substituirTudo(imp);
      toast(`${file.name}: ${imp.entries.length} lançamento(s) carregado(s).${ign}`, ign ? 'aviso' : undefined);
    }
    persist(); resetForm();
  } catch (err) { console.error(err); toast('Não consegui ler esse arquivo: ' + err.message, true); }
};
