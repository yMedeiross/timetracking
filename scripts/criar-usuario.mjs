#!/usr/bin/env node
/*
 * Cria o primeiro usuário do sistema (POST api/setup), sem expor token nem senha:
 *
 *   node scripts/criar-usuario.mjs https://endereco-do-sistema
 *
 * O setup_token é lido de _uteis/config-servidor/config.php (a cópia local do config.php do servidor;
 * outro caminho pode vir no segundo argumento). A senha aparece como asteriscos.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sair = msg => { console.error('\nErro: ' + msg); process.exit(1); };

let base;
try { base = new URL(process.argv[2]); } catch { sair('informe o endereço: node scripts/criar-usuario.mjs https://endereco-do-sistema'); }
if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) sair('use um endereço https://.');
if (!base.pathname.endsWith('/')) base.pathname += '/';

const arquivo = process.argv[3] || join(RAIZ, '_uteis/config-servidor/config.php');
let token;
try { token = readFileSync(arquivo, 'utf8').match(/^\s*'setup_token'\s*=>\s*'([^']{32,})'/m)?.[1]; } catch { sair(`não encontrei ${arquivo}.`); }
if (!token) sair(`o setup_token está vazio em ${arquivo}.`);

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let oculto = false, rotulo = '';
const escrever = rl._writeToOutput?.bind(rl);
// na senha, cada caractere digitado aparece como asterisco
if (escrever) rl._writeToOutput = s => {
  if (!oculto) escrever(s);
  else if (!/[\r\n]/.test(s)) process.stdout.write(`\r\x1b[K${rotulo}${'*'.repeat([...rl.line].length)}`);
};
const linhas = [], espera = [];
rl.on('line', l => (espera.length ? espera.shift()(l) : linhas.push(l)));
rl.on('close', () => { while (espera.length) espera.shift()(null); });
const perguntar = async (texto, esconder = false) => {
  process.stdout.write(texto); oculto = esconder; rotulo = texto; rl.setPrompt(texto);
  const r = linhas.length ? linhas.shift() : await new Promise(ok => espera.push(ok));
  oculto = false; if (esconder) process.stdout.write('\n');
  if (r === null) sair('cancelado.');
  return r;
};

console.log(`Criar o primeiro usuário em ${base.href}\n`);
const login = (await perguntar('Login (3 a 40 letras, números, ponto, hífen ou _): ')).trim().toLowerCase();
if (!/^[a-z0-9._-]{3,40}$/.test(login)) sair('login fora do formato.');
const senha = await perguntar('Senha (10 a 72 caracteres): ', true);
if ([...senha].length < 10 || Buffer.byteLength(senha) > 72) sair('a senha precisa ter de 10 a 72 caracteres.');
if (await perguntar('Repita a senha: ', true) !== senha) sair('as senhas não conferem.');
rl.close();

let r, j = null;
try {
  r = await fetch(new URL('api/setup', base), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'TimeTracking' }, body: JSON.stringify({ token, login, senha }) });
  j = await r.json().catch(() => null);
} catch (e) { sair('sem resposta do servidor: ' + (e.cause?.code || e.message)); }
if (r.status === 201) console.log(`\nUsuário "${login}" criado. Abra ${base.href}, entre com a senha e cadastre o aplicativo autenticador.`);
else if (r.status === 403) sair('recusado. Ou já existe um usuário, ou o setup_token do servidor é diferente do deste computador.');
else if (r.status === 500) sair((j?.mensagem || 'falha no servidor.') + ' Confira se o config.php está na pasta api e se os dados do banco estão certos.');
else sair(`${j?.mensagem || 'resposta inesperada'} (status ${r.status})`);
