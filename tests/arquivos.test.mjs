// Versões na URL, ícones, manifesto e o que não pode estar no repositório.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionar } from '../scripts/versionar.mjs';

const PUB = join(dirname(fileURLToPath(import.meta.url)), '../public'), html = readFileSync(join(PUB, 'index.html'), 'utf8');

test('index.html tem a versão atual de cada script, estilo e ícone', () => {
  assert.equal(versionar(html), html, 'rode: node scripts/versionar.mjs');
  const locais = [...html.matchAll(/(?:src|href)="((?!https?:|#)[^"]+)"/g)].map(m => m[1]);
  assert.ok(locais.length >= 12); for (const l of locais) assert.match(l, /\?v=[0-9a-f]{10}$/, l);
});
test('ícones do manifesto existem e têm o tamanho declarado', () => {
  const m = JSON.parse(readFileSync(join(PUB, 'manifest.webmanifest'), 'utf8'));
  assert.ok(m.icons.some(i => i.purpose === 'maskable'));
  for (const i of m.icons.filter(x => x.type === 'image/png')) { const b = readFileSync(join(PUB, i.src)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src); }
  for (const f of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']) assert.ok(existsSync(join(PUB, f)), f);
});
test('"Usar Arquivo", a saudação e o CSV saíram da tela', () => assert.doesNotMatch(html, /Usar Arquivo|Olá|Exportar CSV/));
