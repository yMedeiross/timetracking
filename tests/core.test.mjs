import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { iso, pascoa, feriados, diasUteis, addDays, segunda, calcKpis, fmtH, parseDur } = require('../public/assets/js/core.js');

const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `esperado ${b}, veio ${a}`);
const diaSemana = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };

describe('Páscoa e feriados', () => {
  test('Páscoa', () => {
    assert.equal(iso(pascoa(2026)), '2026-04-05');
    assert.equal(iso(pascoa(2025)), '2025-04-20');
    assert.equal(iso(pascoa(2027)), '2027-03-28');
    assert.equal(iso(pascoa(2024)), '2024-03-31');
  });

  test('feriados móveis de 2026', () => {
    const f = feriados(2026);
    assert.equal(f['2026-02-16'], 'Carnaval');
    assert.equal(f['2026-02-17'], 'Carnaval');
    assert.equal(f['2026-04-03'], 'Sexta-feira Santa');
    assert.equal(f['2026-06-04'], 'Corpus Christi');
    // vizinhos não são feriado
    assert.equal(f['2026-02-15'], undefined);
    assert.equal(f['2026-02-18'], undefined, 'Quarta-feira de Cinzas não entra');
    assert.equal(f['2026-04-05'], undefined, 'o domingo de Páscoa não precisa estar na lista');
  });

  test('feriados móveis de 2027', () => {
    const f = feriados(2027);
    assert.equal(f['2027-02-08'], 'Carnaval');
    assert.equal(f['2027-02-09'], 'Carnaval');
    assert.equal(f['2027-03-26'], 'Sexta-feira Santa');
    assert.equal(f['2027-05-27'], 'Corpus Christi');
  });

  test('feriados móveis caem sempre no dia da semana certo', () => {
    for (let y = 2024; y <= 2035; y++) {
      const dias = Object.entries(feriados(y));
      const de = nome => dias.filter(([, n]) => n === nome).map(([d]) => d).sort();
      const carnaval = de('Carnaval');
      assert.equal(carnaval.length, 2, `Carnaval de ${y} tem dois dias`);
      assert.equal(diaSemana(carnaval[0]), 1, `Carnaval de ${y} começa na segunda`);
      assert.equal(diaSemana(carnaval[1]), 2, `Carnaval de ${y} termina na terça`);
      assert.equal(diaSemana(de('Sexta-feira Santa')[0]), 5, `Sexta-feira Santa de ${y}`);
      assert.equal(diaSemana(de('Corpus Christi')[0]), 4, `Corpus Christi de ${y} é quinta`);
    }
  });

  test('feriados fixos usam o ano pedido', () => {
    const f = feriados(2027);
    for (const d of ['01-01', '01-25', '04-21', '05-01', '07-09', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'])
      assert.ok(f[`2027-${d}`], `2027-${d} deveria ser feriado`);
    assert.equal(Object.keys(f).every(k => k.startsWith('2027-')), true);
    assert.equal(Object.keys(f).length, 15);
  });
});

describe('dias úteis', () => {
  test('descontam feriados e folgas', () => {
    assert.equal(diasUteis('2026-11', new Set()).length, 19);
    assert.equal(diasUteis('2026-11', new Set(['2026-11-10'])).length, 18);
  });

  test('mês sem feriado: só fins de semana saem', () => {
    const u = diasUteis('2026-08', new Set());
    assert.equal(u.length, 21);
    assert.equal(u[0], '2026-08-03');
    assert.equal(u.at(-1), '2026-08-31');
    assert.ok(u.every(d => diaSemana(d) >= 1 && diaSemana(d) <= 5));
  });

  test('feriado em dia útil reduz a contagem', () => {
    // abril/2026: 22 dias de semana; Sexta-feira Santa (03, sexta) e Tiradentes (21, terça)
    const abr = diasUteis('2026-04', new Set());
    assert.equal(abr.length, 20);
    assert.ok(!abr.includes('2026-04-03'));
    assert.ok(!abr.includes('2026-04-21'));
    // fevereiro/2026: 20 dias de semana menos segunda e terça de Carnaval
    const fev = diasUteis('2026-02', new Set());
    assert.equal(fev.length, 18);
    assert.ok(!fev.includes('2026-02-16') && !fev.includes('2026-02-17'));
    assert.ok(fev.includes('2026-02-18'));
    // junho/2026: 22 dias de semana menos Corpus Christi (04, quinta)
    assert.equal(diasUteis('2026-06', new Set()).length, 21);
  });

  test('feriado em fim de semana não muda a contagem', () => {
    // janeiro/2026: 22 dias de semana; 01/01 cai na quinta (sai), 25/01 cai no domingo (não muda nada)
    const jan = diasUteis('2026-01', new Set());
    assert.equal(jan.length, 21);
    assert.ok(!jan.includes('2026-01-01'));
    // novembro/2026: 15/11 cai no domingo; só 02/11 (segunda) e 20/11 (sexta) saem de 21
    const nov = diasUteis('2026-11', new Set());
    assert.equal(nov.length, 19);
    // maio/2027: 01/05 cai no sábado; só Corpus Christi (27, quinta) sai de 21
    const mai = diasUteis('2027-05', new Set());
    assert.equal(mai.length, 20);
    assert.ok(!mai.includes('2027-05-27'));
  });

  test('folga em fim de semana, em feriado ou em outro mês não desconta de novo', () => {
    assert.equal(diasUteis('2026-11', new Set(['2026-11-07'])).length, 19, 'sábado');
    assert.equal(diasUteis('2026-11', new Set(['2026-11-02'])).length, 19, 'já era feriado');
    assert.equal(diasUteis('2026-11', new Set(['2026-12-01'])).length, 19, 'outro mês');
  });

  test('fevereiro bissexto e ordem crescente', () => {
    const u = diasUteis('2024-02', new Set());
    assert.ok(u.includes('2024-02-29'), '29/02/2024 é quinta');
    assert.equal(u.length, 19); // 21 dias de semana menos o Carnaval (12 e 13)
    assert.deepEqual(u, [...u].sort());
    assert.ok(u.every(d => d.startsWith('2024-02-')));
    // em 2028 a terça de Carnaval cai justamente em 29/02
    assert.ok(!diasUteis('2028-02', new Set()).includes('2028-02-29'));
  });
});

describe('addDays e segunda', () => {
  test('addDays vira mês e ano', () => {
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-01-01', -1), '2026-12-31');
    assert.equal(addDays('2026-12-25', 7), '2027-01-01');
    assert.equal(addDays('2026-06-15', 0), '2026-06-15');
  });

  test('addDays em ano bissexto', () => {
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(addDays('2027-02-28', 1), '2027-03-01');
    assert.equal(addDays('2027-12-31', 366), '2028-12-31');
  });

  test('segunda devolve a segunda-feira da semana', () => {
    assert.equal(segunda('2026-11-30'), '2026-11-30', 'segunda é ela mesma');
    assert.equal(segunda('2026-12-02'), '2026-11-30', 'quarta, vira o mês');
    assert.equal(segunda('2026-12-06'), '2026-11-30', 'domingo pertence à semana que termina nele');
    assert.equal(segunda('2026-12-07'), '2026-12-07');
    assert.equal(segunda('2026-03-01'), '2026-02-23', 'domingo, vira o mês');
  });

  test('segunda vira o ano', () => {
    assert.equal(segunda('2027-01-01'), '2026-12-28', 'sexta');
    assert.equal(segunda('2027-01-03'), '2026-12-28', 'domingo');
    assert.equal(segunda('2027-01-04'), '2027-01-04');
    assert.equal(segunda('2026-01-01'), '2025-12-29', 'quinta');
  });

  test('segunda é sempre segunda-feira e nunca passa de 6 dias atrás', () => {
    for (let i = 0; i < 400; i++) {
      const d = addDays('2026-10-01', i), s = segunda(d);
      assert.equal(diaSemana(s), 1, d);
      assert.ok(s <= d && addDays(s, 6) >= d, d);
    }
  });
});

describe('KPIs do mês', () => {
  const base = { ym: '2026-11', hoje: '2026-11-10', minimo: 120, meta: 140, folgas: [], entries: [] };

  test('caso comum', () => {
    const k = calcKpis({ ...base, entries: [{ data: '2026-11-03', horas: 8 }, { data: '2026-11-10', horas: 2 }] });
    // úteis antes de 10/11: 3, 4, 5, 6, 9 = 5 dias; esperado = 140/19*5; feito antes = 8
    perto(k.meta.repor, 140 / 19 * 5 - 8);
    assert.equal(k.restantes, 14);
    perto(k.meta.porDia, 130 / 14);
    assert.equal(k.uteis, 19);
    assert.equal(k.passados, 5);
    assert.equal(k.feito, 10);
    perto(k.media, 10 / 6); // 5 dias passados + hoje, que já tem lançamento
    perto(k.min.falta, 110);
    perto(k.min.ideal, 120 / 19);
  });

  test('mês sem lançamentos', () => {
    const k = calcKpis(base);
    assert.equal(k.feito, 0);
    assert.equal(k.media, 0);
    assert.equal(k.meta.falta, 140);
    assert.equal(k.min.falta, 120);
    perto(k.meta.porDia, 140 / 14);
    perto(k.min.porDia, 120 / 14);
    perto(k.meta.repor, 140 / 19 * 5);
    perto(k.meta.ideal, 140 / 19);
  });

  test('lançamentos de outros meses não contam', () => {
    const k = calcKpis({ ...base, entries: [{ data: '2026-10-30', horas: 8 }, { data: '2026-12-01', horas: 8 }, { data: '2025-11-10', horas: 8 }] });
    assert.equal(k.feito, 0);
    assert.equal(k.media, 0);
  });

  test('mês já encerrado: porDia é null', () => {
    const k = calcKpis({ ...base, hoje: '2026-12-05', entries: [{ data: '2026-11-03', horas: 100 }] });
    assert.equal(k.restantes, 0);
    assert.equal(k.passados, 19);
    assert.equal(k.meta.porDia, null);
    assert.equal(k.min.porDia, null);
    assert.equal(k.meta.falta, 40);
    perto(k.meta.repor, 40);
    perto(k.min.repor, 20);
    perto(k.media, 100 / 19);
  });

  test('mês que ainda não começou', () => {
    const k = calcKpis({ ...base, hoje: '2026-10-15' });
    assert.equal(k.passados, 0);
    assert.equal(k.restantes, 19);
    assert.equal(k.meta.repor, 0);
    assert.equal(k.media, 0);
    perto(k.meta.porDia, 140 / 19);
  });

  test('meta já batida: falta 0, porDia 0, repor 0', () => {
    const k = calcKpis({ ...base, entries: [{ data: '2026-11-03', horas: 150 }] });
    assert.equal(k.meta.falta, 0);
    assert.equal(k.min.falta, 0);
    assert.equal(k.meta.porDia, 0);
    assert.equal(k.min.porDia, 0);
    assert.equal(k.meta.repor, 0);
    assert.equal(k.feito, 150);
  });

  test('mínimo batido e meta ainda não', () => {
    const k = calcKpis({ ...base, entries: [{ data: '2026-11-03', horas: 125 }] });
    assert.equal(k.min.falta, 0);
    assert.equal(k.min.porDia, 0);
    assert.equal(k.meta.falta, 15);
    perto(k.meta.porDia, 15 / 14);
  });

  test('meta batida com o mês encerrado: falta 0 e porDia null', () => {
    const k = calcKpis({ ...base, hoje: '2026-12-01', entries: [{ data: '2026-11-03', horas: 140 }] });
    assert.equal(k.meta.falta, 0);
    assert.equal(k.meta.porDia, null);
    assert.equal(k.meta.repor, 0);
  });

  test('folga no dia de hoje', () => {
    const entries = [{ data: '2026-11-03', horas: 8 }, { data: '2026-11-10', horas: 2 }];
    const k = calcKpis({ ...base, entries, folgas: [{ data: '2026-11-10', motivo: 'Ponte' }] });
    assert.equal(k.uteis, 18);
    assert.equal(k.passados, 5);
    assert.equal(k.restantes, 13, 'hoje não entra nos dias restantes');
    assert.equal(k.feito, 10, 'as horas feitas na folga contam');
    perto(k.media, 10 / 5); // hoje é folga: não entra como dia decorrido
    perto(k.meta.porDia, 130 / 13);
    perto(k.meta.repor, 140 / 18 * 5 - 8);
    perto(k.meta.ideal, 140 / 18);
  });

  test('hoje no fim de semana ou em feriado não conta como dia decorrido', () => {
    const sab = calcKpis({ ...base, hoje: '2026-11-07', entries: [{ data: '2026-11-07', horas: 3 }] });
    assert.equal(sab.passados, 4); // 3, 4, 5, 6
    assert.equal(sab.restantes, 15);
    perto(sab.media, 3 / 4);
    const fer = calcKpis({ ...base, hoje: '2026-11-20', entries: [] });
    assert.equal(fer.passados + fer.restantes, 19);
  });

  test('folgas em todos os dias úteis: nada divide por zero', () => {
    const folgas = diasUteis('2026-11', new Set()).map(data => ({ data }));
    const k = calcKpis({ ...base, folgas });
    assert.equal(k.uteis, 0);
    assert.equal(k.meta.porDia, null);
    assert.equal(k.meta.repor, 0);
    assert.equal(k.meta.ideal, 0);
    assert.equal(k.media, 0);
    assert.equal(k.meta.falta, 140);
  });

  test('primeiro e último dia útil do mês', () => {
    const ini = calcKpis({ ...base, hoje: '2026-11-03' }); // 02/11 é feriado
    assert.equal(ini.passados, 0);
    assert.equal(ini.restantes, 19);
    const fim = calcKpis({ ...base, hoje: '2026-11-30' });
    assert.equal(fim.passados, 18);
    assert.equal(fim.restantes, 1);
    assert.equal(fim.meta.porDia, 140);
  });
});

describe('fmtH', () => {
  test('horas cheias e quebradas', () => {
    assert.equal(fmtH(1.5), '1h30');
    assert.equal(fmtH(2), '2h');
    assert.equal(fmtH(0), '0h');
    assert.equal(fmtH(0.25), '0h15');
    assert.equal(fmtH(0.75), '0h45');
    assert.equal(fmtH(10.5), '10h30');
    assert.equal(fmtH(140), '140h');
  });

  test('minutos com zero à esquerda', () => {
    assert.equal(fmtH(1 / 12), '0h05');
    assert.equal(fmtH(8 + 1 / 60), '8h01');
  });

  test('arredonda para o minuto e sobe a hora quando precisa', () => {
    assert.equal(fmtH(1.9999), '2h');
    assert.equal(fmtH(0.999), '1h');
    assert.equal(fmtH(130 / 14), '9h17');
    assert.equal(fmtH(1 / 3), '0h20');
    assert.equal(fmtH(0.001), '0h');
  });

  test('valor negativo', { todo: 'fmtH(-0.5) devolve "-1h-30"; hoje nenhum chamador passa negativo, mas o formato está errado' }, () => {
    assert.equal(fmtH(-0.5), '-0h30');
    assert.equal(fmtH(-1.5), '-1h30');
  });
});

describe('parseDur', () => {
  test('formatos básicos', () => {
    assert.equal(parseDur('00:45'), 45);
    assert.equal(parseDur('01:20'), 80);
    assert.equal(parseDur('00:24'), 24);
    assert.equal(parseDur('24'), 24);
    assert.equal(parseDur('1h'), 60);
    assert.ok(Number.isNaN(parseDur('abc')));
  });

  test('com "h"', () => {
    assert.equal(parseDur('1h20'), 80);
    assert.equal(parseDur('0h45'), 45);
    assert.equal(parseDur('2h'), 120);
    assert.equal(parseDur('1H20'), 80);
    assert.equal(parseDur('1h5'), 65);
    assert.equal(parseDur('1 h 20'), 80);
    assert.equal(parseDur('1h20min'), 80);
    assert.equal(parseDur('10h00'), 600);
  });

  test('com ":"', () => {
    assert.equal(parseDur('1:20'), 80);
    assert.equal(parseDur('1:5'), 65);
    assert.equal(parseDur('1:05'), 65);
    assert.equal(parseDur('2:00'), 120);
    assert.equal(parseDur('0:00'), 0);
  });

  test('número sozinho é minuto', () => {
    assert.equal(parseDur('90'), 90);
    assert.equal(parseDur('5'), 5);
    assert.equal(parseDur('0'), 0);
    assert.equal(parseDur('120'), 120);
    assert.equal(parseDur('45min'), 45);
    assert.equal(parseDur('45 min'), 45);
  });

  test('espaços nas pontas', () => {
    assert.equal(parseDur('  45  '), 45);
    assert.equal(parseDur(' 1:20\t'), 80);
  });

  test('string vazia e lixo viram NaN', () => {
    for (const s of ['', '   ', 'h', ':', ':30', 'h30', '1h20x', '1:2:3', 'uma hora', '1,5', '1.5', '1000'])
      assert.ok(Number.isNaN(parseDur(s)), `"${s}" deveria ser NaN`);
  });

  test('negativos viram NaN', () => {
    for (const s of ['-30', '-1:20', '-1h', '1:-20', '- 5'])
      assert.ok(Number.isNaN(parseDur(s)), `"${s}" deveria ser NaN`);
  });
});
