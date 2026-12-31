import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { exemplos, calcKpis, idValido, dataValida, repetidos } = createRequire(import.meta.url)('../public/assets/js/core.js');

for (const hoje of ['2026-12-31', '2027-01-01', '2027-01-04', '2026-03-01', '2028-02-29', '2026-10-17'])
  test('exemplos da demonstração em ' + hoje, () => {
    const l = exemplos(hoje), anterior = new Date(+hoje.slice(0, 4), +hoje.slice(5, 7) - 2, 15);
    const mes = `${anterior.getFullYear()}-${String(anterior.getMonth() + 1).padStart(2, '0')}`;
    assert.equal(new Set(l.map(e => e.id)).size, l.length, 'ids sem repetição');
    assert.ok(l.every(e => idValido(e.id) && dataValida(e.data) && e.horas > 0 && e.data <= hoje));
    assert.ok(l.every(e => /^\d{7}-\d{2}\.\d{4}\.0\.00\.\d{4}$/.test(e.processo)), 'só números de processo fictícios');
    assert.ok(l.filter(e => e.data.startsWith(mes)).reduce((t, e) => t + e.horas, 0) > 110, 'mês anterior preenchido');
    assert.equal(l.filter(e => e.data === hoje).length, 3);
    assert.deepEqual(exemplos(hoje), l, 'mesma data, mesmos exemplos');
  });
