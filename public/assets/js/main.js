'use strict';
/* ================= Nome da saudação ================= */
// o navegador não enxerga o nome da máquina; o nome é digitado uma vez, fica na config e sincroniza com o servidor
const userName = $('#userName');
userName.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); userName.blur(); } };
userName.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); };
userName.onblur = () => {
  const n = userName.textContent.replace(/\s+/g, ' ').trim().slice(0, 40); userName.textContent = n;
  if (n !== (state.config.nome || '')) { salvarConfig({ nome: n }); persist(); }
};

/* ================= Marca (white label) ================= */
// nomeApp e atividades vêm da sessão do servidor; sem servidor valem os padrões do código
function aplicarInstancia(inst) {
  const nome = String((inst && inst.nomeApp) || NOME_APP_PADRAO).trim() || NOME_APP_PADRAO;
  const p = nome.split(/\s+/), fim = p.pop();
  const html = (p.length ? esc(p.join(' ')) + ' ' : '') + (p.length ? `<b>${esc(fim)}</b>` : esc(fim)); // última palavra em laranja
  document.querySelectorAll('.brand-name').forEach(el => el.innerHTML = html);
  document.title = nome;
  const at = inst && Array.isArray(inst.atividades) ? inst.atividades.map(a => String(a).trim()).filter(Boolean) : [];
  ATIVIDADES = at.length ? at : ATIV_PADRAO.slice();
}

/* ================= Menu de ações (celular) ================= */
const btnMenu = $('#btnMenu'), navActions = $('#navActions');
function menu(abrir) { navActions.classList.toggle('open', abrir); btnMenu.setAttribute('aria-expanded', String(abrir)); }
btnMenu.onclick = e => { e.stopPropagation(); menu(!navActions.classList.contains('open')); };
document.addEventListener('click', e => { if (!e.target.closest('#btnMenu')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && navActions.classList.contains('open')) { menu(false); btnMenu.focus(); } });
$('#btnLogout').onclick = () => sair();

/* ================= Login ================= */
const loginBox = $('#login'), lgErro = $('#lgErro');
function abrirApp() {
  loginBox.hidden = true; document.body.classList.remove('boot', 'locked');
  if (!f.data.value) f.data.value = todayIso();
  if (!dMes.value) dMes.value = todayIso().slice(0, 7);
  setStatus(); resetForm();
}
const passos = { senha: $('#loginForm'), codigo: $('#codForm'), recuperacao: $('#recBox') };
function mostrarPasso(p) { for (const k in passos) passos[k].hidden = k !== p; loginBox.scrollTop = 0; }
function erroEm(el, msg) { el.textContent = msg || ''; el.hidden = !msg; }

function pedirLogin(msg) {
  autenticado = false; menu(false); limparCodigo();
  document.body.classList.remove('boot'); document.body.classList.add('locked');
  erroEm(lgErro, msg);
  $('#lgSenha').value = ''; mostrarPasso('senha'); loginBox.hidden = false;
  ($('#lgLogin').value ? $('#lgSenha') : $('#lgLogin')).focus();
}
$('#loginForm').onsubmit = async ev => {
  ev.preventDefault();
  const login = $('#lgLogin').value.trim(), senha = $('#lgSenha').value, btn = $('#lgBtn');
  if (!login || !senha) { erroEm(lgErro, 'Informe o login e a senha.'); return; }
  btn.disabled = true; btn.textContent = 'Conferindo…'; erroEm(lgErro);
  const r = await enviarSenha(login, senha);
  btn.disabled = false; btn.textContent = 'Continuar'; $('#lgSenha').value = '';
  if (r.erro) { erroEm(lgErro, r.erro); $('#lgSenha').focus(); return; }
  pedirCodigo(r.json);
};

/* ---------- segunda etapa: código do aplicativo autenticador ---------- */
const cdCodigo = $('#cdCodigo'), cdErro = $('#cdErro');
let usandoRecuperacao = false;
function limparCodigo() {
  cdCodigo.value = ''; erroEm(cdErro); $('#cdQr').replaceChildren(); $('#cdChave').textContent = ''; $('#cdAbrir').removeAttribute('href');
  $('#recLista').replaceChildren(); sessaoNova = null; window.onbeforeunload = null;
}
function desenharQr(el, texto) {
  const q = qrcode(0, 'M'); q.addData(texto); q.make();
  const n = q.getModuleCount(), margem = 4, t = n + margem * 2; let d = '';
  for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) if (q.isDark(l, c)) d += `M${c + margem} ${l + margem}h1v1h-1z`;
  el.innerHTML = `<svg viewBox="0 0 ${t} ${t}" role="img" aria-label="QR code para o aplicativo autenticador" shape-rendering="crispEdges"><rect width="${t}" height="${t}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function modoRecuperacao(sim) {
  usandoRecuperacao = sim; erroEm(cdErro); cdCodigo.value = ''; $('#cdTrocar').checked = false;
  $('#cdTitulo').textContent = sim ? 'Código de recuperação' : 'Código de verificação';
  $('#cdTexto').textContent = sim ? 'Digite um dos códigos que você guardou ao cadastrar o aplicativo. Cada um vale uma vez.' : 'Abra o aplicativo autenticador e digite o código de 6 dígitos deste sistema.';
  $('#cdRotulo').textContent = sim ? 'Código de recuperação' : 'Código de 6 dígitos';
  cdCodigo.inputMode = sim ? 'text' : 'numeric'; cdCodigo.maxLength = sim ? 20 : 7; cdCodigo.autocomplete = sim ? 'off' : 'one-time-code';
  cdCodigo.placeholder = sim ? 'XXXX-XXXX-XXXX' : '000000';
  $('#cdTrocarBox').hidden = !sim;
  $('#cdAlternar').textContent = sim ? 'Usar o aplicativo autenticador' : 'Estou sem o celular';
}
function pedirCodigo(json) {
  limparCodigo(); modoRecuperacao(false);
  const cadastro = json.etapa === 'cadastro';
  $('#cdCadastro').hidden = !cadastro; $('#cdAlternar').hidden = cadastro;
  if (cadastro) {
    $('#cdTitulo').textContent = 'Proteja seu acesso';
    $('#cdTexto').textContent = 'Além da senha, o sistema pede um código que só o seu celular gera. Este cadastro é feito uma vez.';
    desenharQr($('#cdQr'), json.uri);
    $('#cdChave').textContent = json.segredo.replace(/(.{4})(?=.)/g, '$1 ');
    if (/^otpauth:\/\/totp\//.test(json.uri)) $('#cdAbrir').href = json.uri;
  }
  mostrarPasso('codigo');
  if (!cadastro) cdCodigo.focus();
}
$('#cdAlternar').onclick = () => { modoRecuperacao(!usandoRecuperacao); cdCodigo.focus(); };
$('#cdVoltar').onclick = () => { api('logout', {}); pedirLogin(); };
cdCodigo.oninput = () => { if (!usandoRecuperacao) { cdCodigo.value = cdCodigo.value.replace(/\D/g, '').slice(0, 6); if (cdCodigo.value.length === 6) $('#codForm').requestSubmit(); } };
let enviandoCodigo = false;
$('#codForm').onsubmit = async ev => {
  ev.preventDefault();
  const codigo = cdCodigo.value.trim(), btn = $('#cdBtn');
  if (enviandoCodigo) return;
  if (!codigo || (!usandoRecuperacao && codigo.length !== 6)) { erroEm(cdErro, usandoRecuperacao ? 'Digite o código de recuperação.' : 'Digite os 6 números do código.'); return; }
  enviandoCodigo = true; btn.disabled = true; btn.textContent = 'Conferindo…'; erroEm(cdErro);
  const r = await enviarCodigo(codigo, usandoRecuperacao && $('#cdTrocar').checked);
  enviandoCodigo = false; btn.disabled = false; btn.textContent = 'Entrar';
  if (r.erro) {
    if (r.codigo === 'sessao') { pedirLogin(r.erro); return; } // passou do prazo: volta para a senha
    erroEm(cdErro, r.erro); cdCodigo.value = ''; cdCodigo.focus(); return;
  }
  if (r.json.etapa) { pedirCodigo(r.json); return; } // recuperação com troca de celular: cadastra o novo
  if (r.json.recuperacao) { mostrarRecuperacao(r.json); return; }
  await abrirSessao(r.json);
  if (Number.isInteger(r.json.recuperacaoRestantes)) toast(`Você usou um código de recuperação. Restam ${r.json.recuperacaoRestantes}.`, 'aviso');
};
async function abrirSessao(json) {
  if (await concluirLogin(json)) limparCodigo(); else pedirLogin('Entrada cancelada.');
}

/* ---------- códigos de recuperação (aparecem uma única vez) ---------- */
let sessaoNova = null;
function mostrarRecuperacao(json) {
  limparCodigo(); sessaoNova = json;
  $('#recLista').replaceChildren(...json.recuperacao.map(c => { const li = document.createElement('li'); li.textContent = c; return li; }));
  $('#recGuardei').checked = false; $('#recBtn').disabled = true;
  window.onbeforeunload = e => { e.preventDefault(); return ''; };
  mostrarPasso('recuperacao');
}
const textoRecuperacao = () => `Códigos de recuperação — ${document.title}\r\nCada código vale uma vez. Guarde fora do celular.\r\n\r\n${sessaoNova.recuperacao.join('\r\n')}\r\n`;
$('#recCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText(textoRecuperacao()); toast('Códigos copiados'); }
  catch { toast('Não consegui copiar. Anote os códigos ou use Baixar.', true); }
};
$('#recBaixar').onclick = () => download(new Blob([textoRecuperacao()], { type: 'text/plain;charset=utf-8' }), 'codigos-de-recuperacao.txt');
$('#recGuardei').onchange = e => { $('#recBtn').disabled = !e.target.checked; };
$('#recBtn').onclick = () => { const s = sessaoNova; if (s) abrirSessao(s); };

/* ================= Início ================= */
f.data.value = todayIso(); dMes.value = todayIso().slice(0, 7);
iniciar();
