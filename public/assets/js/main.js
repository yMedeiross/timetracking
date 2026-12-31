'use strict';
/* ================= Nome do usuário ================= */
// o navegador não enxerga o nome da máquina; o nome é pedido uma vez e fica salvo neste navegador
const userName = $('#userName');
userName.textContent = lsGet('timetracking.nome', '');
userName.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); userName.blur(); } };
userName.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); };
userName.onblur = () => { const n = userName.textContent.replace(/\s+/g, ' ').trim().slice(0, 40); userName.textContent = n; lsSet('timetracking.nome', n); };

/* ================= Início ================= */
(async () => {
  if (!window.XLSX) toast('Biblioteca de planilha não carregou (sem internet?). Os dados ficam no navegador até reconectar.', true);
  state = lsGet(LS, state);
  f.data.value = todayIso(); dMes.value = todayIso().slice(0, 7);
  const h = fsOk && window.XLSX ? await loadHandle() : null;
  if (h) {
    try { if (!(await openDir(h, false))) { $('#btnConnect').textContent = `Reconectar à pasta "${h.name}"`; $('#btnConnect').onclick = async () => { if (await openDir(h, true)) toast('Reconectado'); }; } }
    catch (e) { console.error(e); toast('Erro ao ler horas.xlsx: ' + e.message, true); }
  }
  setStatus(); resetForm();
  checkBackup(new URLSearchParams(location.search).get('backup') === 'agora');
  setInterval(() => checkBackup(false), 60000);
})();
