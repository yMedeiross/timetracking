import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { iso, pascoa, diasUteis, calcKpis, fmtH, parseDur } = require('../public/assets/js/core.js');

test('Páscoa', () => {
  assert.equal(iso(pascoa(2026)), '2026-04-05');
  assert.equal(iso(pascoa(2025)), '2025-04-20');
});

test('dias úteis descontam feriados e folgas', () => {
  assert.equal(diasUteis('2026-11', new Set()).length, 19);
  assert.equal(diasUteis('2026-11', new Set(['2026-11-10'])).length, 18);
});

test('KPIs do mês', () => {
  const k = calcKpis({ ym: '2026-11', hoje: '2026-11-10', minimo: 120, meta: 140, folgas: [],
    entries: [{ data: '2026-11-03', horas: 8 }, { data: '2026-11-10', horas: 2 }] });
  // úteis antes de 10/11: 3, 4, 5, 6, 9 = 5 dias; esperado = 140/19*5; feito antes = 8
  assert.ok(Math.abs(k.meta.repor - (140 / 19 * 5 - 8)) < 1e-9);
  assert.equal(k.restantes, 14);
  assert.ok(Math.abs(k.meta.porDia - 130 / 14) < 1e-9);
});

test('fmtH', () => {
  assert.equal(fmtH(1.5), '1h30');
  assert.equal(fmtH(2), '2h');
});

test('parseDur', () => {
  assert.equal(parseDur('00:45'), 45);
  assert.equal(parseDur('01:20'), 80);
  assert.equal(parseDur('00:24'), 24);
  assert.equal(parseDur('24'), 24);
  assert.equal(parseDur('1h'), 60);
  assert.ok(Number.isNaN(parseDur('abc')));
});
