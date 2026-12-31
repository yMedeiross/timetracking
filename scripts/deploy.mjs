#!/usr/bin/env node
/*
 * Publica o conteúdo de public/ no servidor por FTP.
 *
 *   node scripts/deploy.mjs             envia só o que mudou
 *   node scripts/deploy.mjs --dry-run   só lista o que enviaria
 *   node scripts/deploy.mjs --force     envia tudo de novo
 *   node scripts/deploy.mjs --prune     também apaga do servidor arquivos que este script
 *                                       enviou antes e que não existem mais em public/
 *
 * Configuração no arquivo .env (veja .env.example).
 *
 * Regras fixas:
 * - api/config.php nunca é enviado nem apagado: ele existe só no servidor.
 * - Arquivos *.sqlite nunca são enviados.
 * - Sem --prune, nada é apagado no servidor.
 *
 * Para saber o que mudou, o script guarda no servidor um manifesto (.deploy-manifest.json)
 * com o SHA-256 de cada arquivo enviado. O public/.htaccess bloqueia a leitura dele pela web.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Writable } from 'node:stream';
import { atualizarVersoes } from './versionar.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = join(RAIZ, 'public');
const ARQ_ENV = join(RAIZ, '.env');
const MANIFESTO = '.deploy-manifest.json';

const OPCOES = new Set(['--dry-run', '--force', '--prune', '--help', '-h']);
const args = process.argv.slice(2);

class Aviso extends Error {}

/** Arquivos que nunca saem daqui nem são tocados no servidor. */
function protegido(rel) {
  const r = rel.toLowerCase();
  const nome = r.split('/').pop();
  return r === 'api/config.php'
    || r.includes('.sqlite')
    || nome === MANIFESTO || nome === '.ds_store' || nome === 'thumbs.db' || nome === 'desktop.ini'
    || nome === '.env' || nome.startsWith('.env.');
}

/** Leitor simples de .env: CHAVE=valor, # comentário, aspas opcionais. */
function lerEnv(arquivo) {
  const env = {};
  for (const linha of readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    if (linha.trimStart().startsWith('#')) continue;
    const m = linha.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    const aspas = v.match(/^(["'])(.*)\1$/);
    v = aspas ? aspas[2] : v.replace(/\s+#.*$/, '');
    env[m[1]] = v;
  }
  return env;
}

function lerConfig() {
  if (!existsSync(ARQ_ENV)) {
    throw new Aviso(
      'Arquivo .env não encontrado na raiz do projeto.\n' +
      'Copie .env.example para .env e preencha FTP_HOST, FTP_USER, FTP_PASSWORD e FTP_DIR.');
  }
  const env = lerEnv(ARQ_ENV);
  const faltam = ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'FTP_DIR'].filter(k => !env[k]);
  if (faltam.length) throw new Aviso(`Faltam valores no .env: ${faltam.join(', ')}.`);

  const s = (env.FTP_SECURE ?? 'true').toLowerCase();
  let secure;
  if (['', 'true', '1', 'sim', 'explicit'].includes(s)) secure = true;
  else if (s === 'implicit') secure = 'implicit';
  else if (['false', '0', 'nao', 'não'].includes(s)) secure = false;
  else throw new Aviso(`FTP_SECURE inválido no .env: "${env.FTP_SECURE}". Use true, implicit ou false.`);

  const porta = env.FTP_PORT ? Number(env.FTP_PORT) : (secure === 'implicit' ? 990 : 21);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Aviso(`FTP_PORT inválido no .env: "${env.FTP_PORT}".`);

  let dir = env.FTP_DIR.replace(/\\/g, '/').replace(/\/+$/, '');
  if (dir === '') dir = '/';

  return {
    host: env.FTP_HOST, user: env.FTP_USER, password: env.FTP_PASSWORD, dir, secure, porta,
    inseguro: ['true', '1', 'sim'].includes((env.FTP_TLS_INSECURE ?? '').toLowerCase()),
  };
}

/** Lista public/ recursivamente: [{ rel, abs, tamanho, hash }]. */
function listarLocais() {
  if (!existsSync(PUBLICO)) throw new Aviso('Pasta public/ não encontrada.');
  const out = [];
  const andar = (pasta, prefixo) => {
    for (const nome of readdirSync(pasta).sort()) {
      const abs = join(pasta, nome);
      const rel = prefixo ? `${prefixo}/${nome}` : nome;
      const st = statSync(abs);
      if (st.isDirectory()) andar(abs, rel);
      else if (st.isFile() && !protegido(rel)) {
        out.push({ rel, abs, tamanho: st.size, hash: createHash('sha256').update(readFileSync(abs)).digest('hex') });
      }
    }
  };
  andar(PUBLICO, '');
  return out;
}

function tamanhoLegivel(n) {
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
}

/** Manifesto remoto: { "caminho/relativo": "sha256" }. Vazio se ainda não existe. */
async function lerManifesto(cliente) {
  const partes = [];
  const destino = new Writable({ write(c, _e, cb) { partes.push(c); cb(); } });
  try {
    await cliente.downloadTo(destino, MANIFESTO);
  } catch (e) {
    if (e && e.code === 550) return {}; // primeira publicação
    throw e;
  }
  try {
    const j = JSON.parse(Buffer.concat(partes).toString('utf8'));
    return j && typeof j.arquivos === 'object' && j.arquivos ? j.arquivos : {};
  } catch {
    console.warn('Aviso: manifesto remoto ilegível; todos os arquivos serão enviados.');
    return {};
  }
}

async function gravarManifesto(cliente, arquivos) {
  const texto = JSON.stringify({ atualizadoEm: new Date().toISOString(), arquivos }, null, 1);
  await cliente.uploadFrom(Readable.from([Buffer.from(texto, 'utf8')]), MANIFESTO);
}

function explicarErro(e, cfg) {
  const msg = String(e?.message ?? e);
  const cod = String(e?.code ?? '');
  if (cod === '530') return 'O servidor recusou o login (530). Confira FTP_USER e FTP_PASSWORD no .env.';
  if (cod === 'ENOTFOUND' || cod === 'EAI_AGAIN') return `Servidor não encontrado: "${cfg.host}". Confira FTP_HOST no .env.`;
  if (cod === 'ECONNREFUSED') return `Conexão recusada em ${cfg.host}:${cfg.porta}. Confira FTP_HOST, FTP_PORT e FTP_SECURE.`;
  if (cod === 'ETIMEDOUT' || /timeout/i.test(msg)) return `O servidor ${cfg.host} não respondeu a tempo. Confira a rede e o FTP_HOST.`;
  if (/certificate|altnames|self.signed/i.test(msg) || /CERT|ALTNAME/.test(cod)) {
    return `O certificado TLS do servidor não confere com "${cfg.host}" (${msg}).\n` +
      'Use em FTP_HOST o nome do servidor da hospedagem (aparece no cPanel) ou, em último caso, FTP_TLS_INSECURE=true.';
  }
  if (cfg.secure !== false && /AUTH|TLS|SSL/i.test(msg)) {
    return `Falha ao negociar a conexão segura (${msg}). Confira se a hospedagem aceita FTPS; veja FTP_SECURE no .env.example.`;
  }
  return `Falha no FTP: ${msg}`;
}

async function principal() {
  const desconhecidas = args.filter(a => !OPCOES.has(a));
  if (desconhecidas.length) throw new Aviso(`Opção desconhecida: ${desconhecidas.join(' ')}. Use --dry-run, --force ou --prune.`);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Uso: node scripts/deploy.mjs [--dry-run] [--force] [--prune]');
    return;
  }
  const simular = args.includes('--dry-run');
  const forcar = args.includes('--force');
  const limpar = args.includes('--prune');

  const cfg = lerConfig();
  if (existsSync(join(PUBLICO, 'index.html')) && atualizarVersoes()) console.log('Versões dos arquivos atualizadas em public/index.html.');
  const locais = listarLocais();
  if (!locais.some(a => a.rel === 'index.html')) throw new Aviso('public/index.html não existe: nada a publicar.');

  let ftp;
  try {
    ftp = await import('basic-ftp');
  } catch {
    throw new Aviso('Pacote "basic-ftp" não instalado. Rode "npm install" na raiz do projeto.');
  }

  const cliente = new ftp.Client(30000);
  let enviados = 0;
  let manifesto = null; // o que está no servidor, atualizado a cada envio
  let base = null;
  try {
    const modo = cfg.secure === false ? 'FTP sem criptografia' : cfg.secure === 'implicit' ? 'FTPS implícito' : 'FTPS explícito';
    console.log(`Conectando a ${cfg.host}:${cfg.porta} (${modo})...`);
    if (cfg.secure === false) console.warn('Aviso: FTP_SECURE=false envia a senha e os arquivos sem criptografia.');
    if (cfg.inseguro && cfg.secure !== false) console.warn('Aviso: FTP_TLS_INSECURE=true, a identidade do servidor não está sendo conferida.');
    await cliente.access({
      host: cfg.host, port: cfg.porta, user: cfg.user, password: cfg.password, secure: cfg.secure,
      secureOptions: cfg.inseguro ? { rejectUnauthorized: false } : undefined,
    });

    if (simular) {
      try {
        await cliente.cd(cfg.dir);
      } catch {
        throw new Aviso(`A pasta remota "${cfg.dir}" (FTP_DIR) ainda não existe. Na publicação de verdade ela é criada.`);
      }
    } else {
      await cliente.ensureDir(cfg.dir);
    }
    base = await cliente.pwd();

    manifesto = await lerManifesto(cliente);
    const mudar = locais.filter(a => forcar || manifesto[a.rel] !== a.hash);
    const nomesLocais = new Set(locais.map(a => a.rel));
    const sobrando = Object.keys(manifesto).filter(r => !nomesLocais.has(r) && !protegido(r));

    console.log(`${locais.length} arquivo(s) em public/, ${mudar.length} para enviar${simular ? ' (simulação: nada será alterado)' : ''}.`);
    for (const a of mudar) {
      const rotulo = `${manifesto[a.rel] ? 'alterado' : 'novo    '}  ${a.rel}  (${tamanhoLegivel(a.tamanho)})`;
      if (simular) { console.log(`  enviaria  ${rotulo}`); continue; }
      const pasta = posix.dirname(a.rel);
      await cliente.cd(base);
      if (pasta !== '.') await cliente.ensureDir(pasta);
      await cliente.uploadFrom(a.abs, posix.basename(a.rel));
      manifesto[a.rel] = a.hash;
      enviados++;
      console.log(`  enviado   ${rotulo}`);
    }

    let apagados = 0;
    if (sobrando.length && !limpar) {
      console.log(`${sobrando.length} arquivo(s) no servidor não existem mais em public/ (mantidos; use --prune para apagar):`);
      for (const r of sobrando) console.log(`  mantido   ${r}`);
    } else {
      for (const r of sobrando) {
        if (simular) { console.log(`  apagaria  ${r}`); continue; }
        await cliente.cd(base);
        try { await cliente.remove(r); } catch (e) { if (e?.code !== 550) throw e; }
        delete manifesto[r];
        apagados++;
        console.log(`  apagado   ${r}`);
      }
    }

    if (!simular && (enviados || apagados)) {
      await cliente.cd(base);
      await gravarManifesto(cliente, manifesto);
    }
    console.log(simular ? 'Simulação concluída.' : `Publicação concluída: ${enviados} arquivo(s) enviado(s).`);
    if (!simular) console.log('Lembrete: api/config.php fica só no servidor e não é tocado por este script.');
  } catch (e) {
    if (e instanceof Aviso) throw e;
    // se parou no meio, registra o que já subiu para a próxima rodada não reenviar tudo
    if (enviados && manifesto && base && !cliente.closed) {
      try { await cliente.cd(base); await gravarManifesto(cliente, manifesto); } catch { /* fica o erro original */ }
    }
    throw new Aviso(explicarErro(e, cfg));
  } finally {
    cliente.close();
  }
}

principal().catch(e => {
  console.error(e instanceof Aviso ? `Erro: ${e.message}` : e);
  process.exitCode = 1;
});
