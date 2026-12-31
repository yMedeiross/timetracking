#!/usr/bin/env node
/*
 * Põe em public/index.html a versão de cada arquivo local (assets/js/core.js?v=1a2b3c4d5e).
 * A versão sai do conteúdo: mudou o arquivo, muda o endereço, e nem o navegador nem a Cloudflare usam a cópia antiga.
 *
 *   node scripts/versionar.mjs    (o scripts/deploy.mjs já faz isto sozinho)
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLICO = resolve(dirname(fileURLToPath(import.meta.url)), '../public');

/** Devolve o html com as versões em dia. Quebra de linha CRLF/LF não muda a versão. */
export function versionar(html) {
  return html.replace(/((?:src|href)=")([\w./-]+\.(?:js|css|svg|png|ico|webmanifest))(?:\?v=\w+)?"/g, (_, antes, arq) => {
    let b = readFileSync(join(PUBLICO, arq));
    if (!/\.(png|ico)$/.test(arq)) b = Buffer.from(b.toString('utf8').replace(/\r\n/g, '\n'));
    return `${antes}${arq}?v=${createHash('sha256').update(b).digest('hex').slice(0, 10)}"`;
  });
}

/** Atualiza o index.html no disco. true = mudou. */
export function atualizarVersoes() {
  const arq = join(PUBLICO, 'index.html'), antes = readFileSync(arq, 'utf8'), depois = versionar(antes);
  if (antes !== depois) writeFileSync(arq, depois);
  return antes !== depois;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(atualizarVersoes() ? 'Versões atualizadas em public/index.html.' : 'As versões já estavam em dia.');
