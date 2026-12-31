// Processo repetido: o mesmo processo lançado 2 ou mais vezes NO MESMO DIA.
// Também a contagem no mês (vezesNoMes).
// As funções chaveProc e repetidos são acrescentadas a core.js pela interface;
// enquanto não existirem, esta suíte fica pulada (não falha).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../public/assets/js/core.js');
const { chaveProc, repetidos } = core;

const falta = ['chaveProc', 'repetidos'].filter(n => typeof core[n] !== 'function');
const skip = falta.length
  ? `core.js ainda não exporta ${falta.join(' e ')} (chegam com a interface responsiva); rode de novo depois da integração`
  : false;

// repetidos() pode devolver Map ou objeto simples
const qtd = (r, data, processo) => {
  const k = `${data}|${chaveProc(processo)}`;
  return (r instanceof Map ? r.get(k) : r[k]) ?? 0;
};
const tamanho = r => (r instanceof Map ? r.size : Object.keys(r).length);
const total = r => (r instanceof Map ? [...r.values()] : Object.values(r)).reduce((s, n) => s + n, 0);

let seq = 0;
const lanc = (data, processo, extra = {}) => ({
  id: `teste-${String(++seq).padStart(4, '0')}`, data, inicio: '09:00', fim: '10:00', horas: 1,
  processo, atividade: 'Peticionamento', subiu: false, ...extra,
});

const P1 = '0001234-56.2026.8.26.0100';
const P2 = '0009999-11.2026.8.26.0100';

describe('chaveProc', { skip }, () => {
  test('deixa só letras e dígitos, em minúsculas', () => {
    assert.equal(chaveProc(P1), '00012345620268260100');
    assert.equal(chaveProc('ABC 123/x'), 'abc123x');
    assert.equal(chaveProc('  Proc. N 12-A  '), 'procn12a');
  });

  test('formatações diferentes do mesmo número dão a mesma chave', () => {
    const k = chaveProc(P1);
    for (const s of ['00012345620268260100', ' 0001234-56.2026.8.26.0100 ', '0001234 56 2026 8 26 0100',
      '0001234-56.2026.8.26.0100\t', '0001234.56-2026/8/26/0100'])
      assert.equal(chaveProc(s), k, JSON.stringify(s));
    assert.equal(chaveProc('Interno-ABC'), chaveProc('INTERNO abc'));
  });

  test('números diferentes dão chaves diferentes', () => {
    assert.notEqual(chaveProc(P1), chaveProc(P2));
    assert.notEqual(chaveProc('0001234-56.2026.8.26.0100'), chaveProc('0001234-56.2026.8.26.0101'));
  });

  test('texto sem letra nem dígito vira chave vazia', () => {
    assert.equal(chaveProc(''), '');
    assert.equal(chaveProc(' -./ '), '');
  });
});

describe('repetidos', { skip }, () => {
  test('lista vazia', () => {
    const r = repetidos([]);
    assert.ok(r instanceof Map || (r !== null && typeof r === 'object'), 'devolve Map ou objeto');
    assert.equal(tamanho(r), 0);
    assert.equal(qtd(r, '2026-12-30', P1), 0);
  });

  test('um lançamento só conta 1', () => {
    const r = repetidos([lanc('2026-12-30', P1)]);
    assert.equal(qtd(r, '2026-12-30', P1), 1);
    assert.equal(tamanho(r), 1);
  });

  test('mesmo processo 2 vezes no dia conta 2', () => {
    const r = repetidos([lanc('2026-12-30', P1), lanc('2026-12-30', P1, { inicio: '14:00', fim: '15:00' })]);
    assert.equal(qtd(r, '2026-12-30', P1), 2);
    assert.equal(tamanho(r), 1);
  });

  test('mesmo processo 3 vezes no dia conta 3', () => {
    const r = repetidos([lanc('2026-12-30', P1), lanc('2026-12-30', P1), lanc('2026-12-30', P1)]);
    assert.equal(qtd(r, '2026-12-30', P1), 3);
  });

  test('mesmo processo em dias diferentes conta 1 em cada dia', () => {
    const r = repetidos([lanc('2026-12-28', P1), lanc('2026-12-29', P1), lanc('2026-12-30', P1)]);
    assert.equal(qtd(r, '2026-12-28', P1), 1);
    assert.equal(qtd(r, '2026-12-29', P1), 1);
    assert.equal(qtd(r, '2026-12-30', P1), 1);
    assert.equal(tamanho(r), 3);
  });

  test('mesmo dia do mês em meses ou anos diferentes não se mistura', () => {
    const r = repetidos([lanc('2026-11-30', P1), lanc('2026-12-30', P1), lanc('2025-12-30', P1)]);
    assert.equal(qtd(r, '2026-11-30', P1), 1);
    assert.equal(qtd(r, '2026-12-30', P1), 1);
    assert.equal(qtd(r, '2025-12-30', P1), 1);
  });

  test('formatações diferentes do mesmo número contam como o mesmo processo', () => {
    const r = repetidos([
      lanc('2026-12-30', '0001234-56.2026.8.26.0100'),
      lanc('2026-12-30', '00012345620268260100'),
      lanc('2026-12-30', ' 0001234 56 2026 8 26 0100 '),
    ]);
    assert.equal(qtd(r, '2026-12-30', P1), 3);
    assert.equal(tamanho(r), 1);
  });

  test('maiúsculas, minúsculas e espaços não separam o processo', () => {
    const r = repetidos([lanc('2026-12-30', 'Interno ABC-1'), lanc('2026-12-30', 'INTERNO abc 1'), lanc('2026-12-30', 'internoabc1')]);
    assert.equal(qtd(r, '2026-12-30', 'interno abc 1'), 3);
  });

  test('processos diferentes não se misturam', () => {
    const r = repetidos([lanc('2026-12-30', P1), lanc('2026-12-30', P2), lanc('2026-12-30', P1), lanc('2026-12-29', P2)]);
    assert.equal(qtd(r, '2026-12-30', P1), 2);
    assert.equal(qtd(r, '2026-12-30', P2), 1);
    assert.equal(qtd(r, '2026-12-29', P2), 1);
    assert.equal(qtd(r, '2026-12-29', P1), 0);
    assert.equal(tamanho(r), 3);
  });

  test('a chave é data + "|" + chaveProc(processo)', () => {
    const r = repetidos([lanc('2026-12-30', P1), lanc('2026-12-30', P1)]);
    const chaves = r instanceof Map ? [...r.keys()] : Object.keys(r);
    assert.deepEqual(chaves, ['2026-12-30|00012345620268260100']);
  });

  test('a ordem dos lançamentos não importa e a soma bate com o total', () => {
    const lista = [lanc('2026-12-30', P1), lanc('2026-12-29', P2), lanc('2026-12-30', P2), lanc('2026-12-30', P1), lanc('2026-12-29', P2)];
    const a = repetidos(lista), b = repetidos([...lista].reverse());
    for (const [d, p] of [['2026-12-30', P1], ['2026-12-30', P2], ['2026-12-29', P2]]) assert.equal(qtd(a, d, p), qtd(b, d, p));
    assert.equal(qtd(a, '2026-12-30', P1), 2);
    assert.equal(qtd(a, '2026-12-29', P2), 2);
    assert.equal(total(a), lista.length);
  });

  test('não altera a lista recebida', () => {
    const lista = [lanc('2026-12-30', P1), lanc('2026-12-30', ' ' + P1 + ' ')];
    const antes = JSON.stringify(lista);
    repetidos(lista);
    assert.equal(JSON.stringify(lista), antes);
  });

  test('regra de negócio: repetido é quando a contagem do dia é 2 ou mais', () => {
    const lista = [lanc('2026-12-30', P1), lanc('2026-12-30', P1), lanc('2026-12-30', P2), lanc('2026-12-29', P1)];
    const r = repetidos(lista);
    const destacados = lista.filter(e => qtd(r, e.data, e.processo) >= 2).map(e => e.id);
    assert.deepEqual(destacados, [lista[0].id, lista[1].id]);
  });
});

describe('repetido no mês', () => {
  const { vezesNoMes, vezesNoDia } = core;
  test('conta o mês do lançamento, com o número em qualquer grafia', () => {
    const es = [lanc('2026-12-01', '0001-23'), lanc('2026-12-09', '000123'), lanc('2026-12-09', '0001.23'), lanc('2026-11-30', '0001-23'), lanc('2025-12-01', '0001-23'), lanc('2026-12-02', 'outro')];
    const mes = repetidos(es, 'mes'), dia = repetidos(es);
    assert.deepEqual(es.map(e => vezesNoMes(mes, e)), [3, 3, 3, 1, 1, 1]);
    assert.deepEqual(es.map(e => vezesNoDia(dia, e)), [1, 2, 2, 1, 1, 1]);
  });
  test('removido e "(sem processo)" não contam', () => {
    const a = lanc('2026-12-01', '(sem processo)'), b = lanc('2026-12-02', 'X9');
    const mes = repetidos([a, { ...a }, b, lanc('2026-12-03', 'X9', { deleted: true })], 'mes');
    assert.equal(vezesNoMes(mes, a), 0); assert.equal(vezesNoMes(mes, b), 1);
  });
});
