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
function pedirLogin(msg) {
  autenticado = false; menu(false);
  document.body.classList.remove('boot'); document.body.classList.add('locked');
  lgErro.textContent = msg || ''; lgErro.hidden = !msg;
  $('#lgSenha').value = ''; loginBox.hidden = false;
  ($('#lgLogin').value ? $('#lgSenha') : $('#lgLogin')).focus();
}
$('#loginForm').onsubmit = async ev => {
  ev.preventDefault();
  const login = $('#lgLogin').value.trim(), senha = $('#lgSenha').value, btn = $('#lgBtn');
  if (!login || !senha) { lgErro.textContent = 'Informe o login e a senha.'; lgErro.hidden = false; return; }
  btn.disabled = true; btn.textContent = 'Entrando…'; lgErro.hidden = true;
  const erro = await fazerLogin(login, senha);
  btn.disabled = false; btn.textContent = 'Entrar';
  if (erro) { lgErro.textContent = erro; lgErro.hidden = false; $('#lgSenha').value = ''; $('#lgSenha').focus(); }
  else $('#lgSenha').value = '';
};

/* ================= Início ================= */
f.data.value = todayIso(); dMes.value = todayIso().slice(0, 7);
iniciar();
