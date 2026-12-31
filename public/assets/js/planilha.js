'use strict';
/* ================= Planilha (xlsx) ================= */
// normaliza valores que o Excel pode ter convertido (Date, fração de dia, texto)
function normData(v) {
  if (v instanceof Date) return iso(v);
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), d = '';
  if (m) d = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  else { m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) d = m[0]; }
  return dataValida(d) ? d : '';
}
function normHora(v) {
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === 'number') return fromMin(Math.round(v * 1440));
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); return m && +m[1] < 24 && +m[2] < 60 ? `${pad(m[1])}:${m[2]}` : '';
}

const COLUNAS = ['Data', 'Início', 'Fim', 'Horas', 'Processo', 'Atividade', 'Subiu', 'ID', 'Versão'];
// ID e Versão permitem juntar planilhas sem duplicar. Os textos vão como texto puro: a planilha nunca os lê como fórmula.
function toWorkbook(s) {
  const wb = XLSX.utils.book_new();
  const rows = [...s.entries].sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio)).map(e => ({
    'Data': br(e.data), 'Início': e.inicio, 'Fim': e.fim, 'Horas': +e.horas.toFixed(2), 'Processo': e.processo, 'Atividade': e.atividade, 'Subiu': e.subiu ? 'Sim' : 'Não', 'ID': e.id, 'Versão': e.updatedAt || '' }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { header: COLUNAS }), 'Lancamentos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.folgas.map(f => ({ 'Data': br(f.data), 'Motivo': f.motivo })), { header: ['Data', 'Motivo'] }), 'Folgas');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 'Minimo': s.config.minimo, 'Meta': s.config.meta }]), 'Config');
  wb.Sheets.Lancamentos['!cols'] = [{ wch: 11 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 28 }, { wch: 60 }, { wch: 6 }, { wch: 38 }, { wch: 15, hidden: true }]; // Versão fica oculta: só o sistema usa
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
// lê a planilha e já devolve só o que o servidor aceita (docs/api.md): id válido, fim depois do início, textos dentro do limite.
// Aceita também planilha digitada à mão, sem ID, com os títulos em qualquer grafia ("inicio", "Início"…).
// "ignorados" = linhas sem data válida ou com horário inválido
function fromWorkbook(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x50 || b[1] !== 0x4b) throw new Error('use uma planilha do Excel (.xlsx).');
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const linhas = nome => XLSX.utils.sheet_to_json(wb.Sheets[nome], { raw: true }).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [textoIgual(k), v])));
  const aba = nome => wb.SheetNames.find(n => textoIgual(n) === nome);
  const temColunas = nome => { const c = (XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1 })[0] || []).map(textoIgual); return ['data', 'inicio', 'fim'].every(x => c.includes(x)); };
  const lanc = [aba('lancamentos'), ...wb.SheetNames].find(n => n && temColunas(n));
  if (!lanc) throw new Error('não encontrei as colunas Data, Início e Fim.');
  const lidas = linhas(lanc), entries = [], vistos = new Set();
  let ignorados = 0;
  for (const r of lidas) {
    const e = { id: String(r.id ?? '').trim(), data: normData(r.data), inicio: normHora(r.inicio), fim: normHora(r.fim),
      processo: limparTexto(r.processo, 120) || '(sem processo)', atividade: limparTexto(r.atividade, 300) || '(sem atividade)',
      subiu: r.subiu === true || /^s/i.test(String(r.subiu ?? '')), versao: Number(r.versao) > 0 ? Math.floor(Number(r.versao)) : 0 };
    e.horas = horasDe(e);
    if (!e.data || !(e.horas > 0)) { ignorados++; continue; }
    // sem ID, ou linha copiada com o ID de outra: o id sai do conteúdo
    if (!idValido(e.id) || vistos.has(e.id)) { e.id = idDoConteudo(e); e.semId = true; e.versao = 0; }
    vistos.add(e.id); entries.push(e);
  }
  const abaFolgas = aba('folgas');
  const folgas = new Map((abaFolgas ? linhas(abaFolgas) : []).map(r => ({ data: normData(r.data), motivo: limparTexto(r.motivo, 200) })).filter(f => f.data).map(f => [f.data, f]));
  return { entries, folgas: [...folgas.values()], ignorados };
}

/* ================= Salvar / Juntar ================= */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const semXlsx = () => window.XLSX ? false : (toast('A biblioteca de planilha não carregou. Recarregue a página e tente de novo.', true), true);
function baixarPlanilha(dados, nome) {
  if (!semXlsx()) download(new Blob([toWorkbook(dados)], { type: XLSX_MIME }), nome);
}
$('#btnSaveFile').onclick = () => baixarPlanilha(state, `horas_${todayIso()}.xlsx`);
$('#btnMergeFile').onclick = () => { if (!semXlsx()) $('#fileIn').click(); };

// resumo antes de gravar: a pessoa confere e confirma
const juntarBox = $('#juntarBox'); let juncao = null;
$('#fileIn').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const imp = fromWorkbook(await file.arrayBuffer());
    await sync(); // compara com o que há de mais novo no servidor (sem rede, segue com o que está no aparelho)
    const p = planejarJuncao(state, imp);
    juncao = { ...p, imp };
    const linha = (n, um, varios) => n ? `<li><b>${n}</b> ${n === 1 ? um : varios}</li>` : '';
    $('#juntarNome').textContent = file.name;
    $('#juntarResumo').innerHTML = linha(p.novos.length, 'novo', 'novos') + linha(p.atualizados.length, 'atualizado (a planilha tem a versão mais nova)', 'atualizados (a planilha tem a versão mais nova)')
      + linha(p.folgas.length, 'folga nova', 'folgas novas')
      + linha(p.identicos.length, 'idêntico a outro lançamento que já existe', 'idênticos a lançamentos que já existem')
      + linha(p.iguais, 'ignorado: já está no sistema', 'ignorados: já estão no sistema')
      + linha(p.mantidos, 'ignorado: o sistema tem outra versão, que foi mantida', 'ignorados: o sistema tem outra versão, que foi mantida')
      + linha(imp.ignorados, 'linha sem data ou com horário inválido, fora', 'linhas sem data ou com horário inválido, fora')
      || '<li>A planilha não tem lançamentos.</li>';
    $('#juntarIdenticosBox').hidden = !p.identicos.length; $('#juntarIdenticos').checked = false;
    $('#juntarIdenticosTxt').textContent = p.identicos.length === 1 ? 'Juntar também o idêntico (vai ficar repetido)' : `Juntar também os ${p.identicos.length} idênticos (vão ficar repetidos)`;
    $('#juntarApagadosBox').hidden = !p.apagados.length; $('#juntarApagados').checked = false;
    $('#juntarApagadosTxt').textContent = p.apagados.length === 1 ? 'Trazer de volta 1 lançamento que foi removido no sistema' : `Trazer de volta ${p.apagados.length} lançamentos que foram removidos no sistema`;
    botaoJuntar(); juntarBox.showModal();
  } catch (err) { console.error(err); toast('Não consegui ler esse arquivo: ' + err.message, true); }
};
const totalJuncao = () => juncao.novos.length + juncao.atualizados.length + juncao.folgas.length + ($('#juntarApagados').checked ? juncao.apagados.length : 0) + ($('#juntarIdenticos').checked ? juncao.identicos.length : 0);
function botaoJuntar() { $('#juntarOk').disabled = !totalJuncao(); $('#juntarOk').textContent = totalJuncao() ? 'Juntar' : 'Nada para juntar'; }
$('#juntarApagados').onchange = $('#juntarIdenticos').onchange = botaoJuntar;
$('#juntarCancelar').onclick = () => juntarBox.close();
juntarBox.onclose = () => { juncao = null; };
$('#juntarOk').onclick = () => {
  if (!juncao) return;
  // a sincronização pode ter mudado os dados com o resumo aberto: compara de novo
  const n = totalJuncao();
  aplicarJuncao(planejarJuncao(state, juncao.imp), $('#juntarApagados').checked, $('#juntarIdenticos').checked);
  juntarBox.close(); toast(`Planilha juntada: ${n} ${n === 1 ? 'registro gravado' : 'registros gravados'}.`);
  persist(); resetForm();
};
