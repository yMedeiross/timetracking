// "Juntar planilhas": ids, duplicados, versões e apagados. Roda o código da interface num contexto isolado, com a biblioteca real.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '../public/assets');
const FONTES = ['vendor/xlsx.full.min.js', 'js/core.js', 'js/store.js', 'js/planilha.js'].map(f => [f, readFileSync(join(ASSETS, f), 'utf8')]);
// um "aparelho": estado próprio, sem rede
function aparelho() {
  const ls = {}, els = {};
  const ctx = vm.createContext({ console, crypto: webcrypto, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    localStorage: { getItem: k => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; }, removeItem: k => delete ls[k] },
    $: s => (els[s] ??= {}) });
  ctx.window = ctx;
  for (const [f, src] of FONTES) vm.runInContext(src, ctx, { filename: f });
  const run = c => vm.runInContext(c, ctx);
  run("modo = 'servidor'");
  const ap = {
    run, get entries() { return JSON.parse(run('JSON.stringify(state.entries)')); }, get fila() { return JSON.parse(run('JSON.stringify(fila)')); },
    salvar: e => { ctx.x = JSON.stringify(e); run('salvarLancamento(JSON.parse(x))'); }, apagar: id => { ctx.x = id; run('removerLancamento(x)'); },
    baixar: () => run('toWorkbook(state)'),
    juntar: (buf, trazer = false, identicos = false) => { ctx.bytes = [...new Uint8Array(buf)]; run("buf = new Uint8Array(bytes).buffer"); ctx.trazer = trazer; ctx.identicos = identicos; return JSON.parse(run('(() => { const i = fromWorkbook(buf), p = planejarJuncao(state, i); aplicarJuncao(p, trazer, identicos); return JSON.stringify({ novos: p.novos.length, atualizados: p.atualizados.length, iguais: p.iguais, mantidos: p.mantidos, identicos: p.identicos.length, apagados: p.apagados.length, folgas: p.folgas.length, ignorados: i.ignorados }); })()')); },
    planilha: (linhas, aba = 'Lancamentos') => { ctx.x = JSON.stringify(linhas); ctx.aba = aba; return run("(() => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(JSON.parse(x)), aba); return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); })()"); },
  };
  return ap;
}
const L = (id, o = {}) => ({ id, data: '2026-12-01', inicio: '09:00', fim: '10:00', processo: '0000101-11.2026', atividade: 'Peticionamento', subiu: false, ...o });
const P = (o = {}) => ({ Data: '01/12/2026', 'Início': '09:00', Fim: '10:00', Processo: '0000101-11.2026', Atividade: 'Peticionamento', Subiu: 'Não', ...o });
const zero = { novos: 0, atualizados: 0, iguais: 0, mantidos: 0, identicos: 0, apagados: 0, folgas: 0, ignorados: 0 };

describe('Juntar planilhas', () => {
  test('cada lançamento novo recebe um id único', () => {
    const a = aparelho(), ids = new Set(JSON.parse(a.run('JSON.stringify([...Array(5000)].map(uid))')));
    assert.equal(ids.size, 5000);
  });

  test('ida e volta: a planilha baixada devolve tudo igual, com o mesmo id e a mesma versão', () => {
    const a = aparelho(), b = aparelho();
    a.salvar(L('aaaaaaaa-1', { atividade: 'Ação & "réplica" <b> 🏛', subiu: true })); a.salvar(L('aaaaaaaa-2', { processo: '=1+1', inicio: '10:00', fim: '11:20' }));
    assert.deepEqual(b.juntar(a.baixar()), { ...zero, novos: 2 });
    assert.deepEqual(b.entries, a.entries);
  });

  test('mesma planilha duas vezes: a segunda não muda nada', () => {
    const a = aparelho(), b = aparelho(); a.salvar(L('aaaaaaaa-1')); a.salvar(L('aaaaaaaa-2', { data: '2026-12-02' }));
    const x = a.baixar(); b.juntar(x); const antes = b.entries;
    assert.deepEqual(b.juntar(x), { ...zero, iguais: 2 });
    assert.deepEqual(b.entries, antes);
  });

  test('duas planilhas com registros em comum: o comum entra uma vez', () => {
    const a = aparelho(), b = aparelho(), c = aparelho();
    a.salvar(L('aaaaaaaa-1')); b.juntar(a.baixar()); a.salvar(L('aaaaaaaa-2', { data: '2026-12-02' })); b.salvar(L('aaaaaaaa-3', { data: '2026-12-03' }));
    c.juntar(a.baixar()); assert.deepEqual(c.juntar(b.baixar()), { ...zero, novos: 1, iguais: 1 });
    assert.deepEqual(c.entries.map(e => e.id).sort(), ['aaaaaaaa-1', 'aaaaaaaa-2', 'aaaaaaaa-3']);
  });

  test('mesmo id com conteúdo diferente: vence a edição mais recente, em qualquer ordem', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); const velha = a.baixar();
    a.salvar(L('aaaaaaaa-1', { atividade: 'Editada' })); const nova = a.baixar();
    const b = aparelho(); b.juntar(velha); assert.deepEqual(b.juntar(nova), { ...zero, atualizados: 1 });
    const c = aparelho(); c.juntar(nova); assert.deepEqual(c.juntar(velha), { ...zero, mantidos: 1 });
    for (const x of [b, c]) { assert.equal(x.entries.length, 1); assert.equal(x.entries[0].atividade, 'Editada'); }
  });

  test('célula corrigida à mão na planilha atual vale; em planilha antiga, não', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); const v = a.entries[0].updatedAt;
    const mao = a.planilha([P({ ID: 'aaaaaaaa-1', 'Versão': v, Atividade: 'Corrigida no Excel' })]);
    assert.deepEqual(a.juntar(mao), { ...zero, atualizados: 1 });
    assert.equal(a.entries[0].atividade, 'Corrigida no Excel'); assert.ok(a.entries[0].updatedAt > v);
    a.salvar(L('aaaaaaaa-1', { atividade: 'Depois, no sistema' }));
    assert.deepEqual(a.juntar(mao), { ...zero, mantidos: 1 });
  });

  test('planilha antiga, com ID e sem Versão: o que está no sistema é mantido', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1'));
    assert.deepEqual(a.juntar(a.planilha([P({ ID: 'aaaaaaaa-1', Atividade: 'Outra' })])), { ...zero, mantidos: 1 });
  });

  test('planilha sem ID: repetir não duplica, nem em outro aparelho, nem depois de editar', () => {
    const a = aparelho(), b = aparelho(), x = a.planilha([P(), P({ Data: '02/12/2026' })]);
    assert.deepEqual(a.juntar(x), { ...zero, novos: 2 }); assert.deepEqual(a.juntar(x), { ...zero, iguais: 2 });
    b.juntar(x); assert.deepEqual(a.entries.map(e => e.id), b.entries.map(e => e.id));
    a.salvar({ ...a.entries[0], atividade: 'Editada' });
    assert.deepEqual(a.juntar(x), { ...zero, iguais: 1, mantidos: 1 }); assert.equal(a.entries.length, 2);
  });

  test('linha sem ID igual a um lançamento digitado no sistema não duplica (acento, caixa e pontuação não importam)', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1', { atividade: 'Análise dos autos' }));
    assert.deepEqual(a.juntar(a.planilha([P({ Processo: '0000101 11 2026', Atividade: 'ANALISE  dos autos' })])), { ...zero, identicos: 1 });
    assert.equal(a.entries.length, 1);
  });

  test('ID repetido na mesma planilha (linha copiada): a cópia igual sai, a diferente entra', () => {
    const a = aparelho(), x = a.planilha([P({ ID: 'aaaaaaaa-1' }), P({ ID: 'aaaaaaaa-1' }), P({ ID: 'aaaaaaaa-1', Data: '05/12/2026' })]);
    assert.deepEqual(a.juntar(x), { ...zero, novos: 2, iguais: 1 }); assert.deepEqual(a.juntar(x), { ...zero, iguais: 3 });
  });

  test('idêntico com outro ID: não entra sozinho; entra se a pessoa pedir', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); const x = a.planilha([P({ ID: 'bbbbbbbb-1' })]);
    assert.deepEqual(a.juntar(x), { ...zero, identicos: 1 }); assert.equal(a.entries.length, 1);
    a.juntar(x, false, true); assert.equal(a.entries.length, 2); assert.equal(a.run('gruposIdenticos(state.entries).length'), 1);
  });

  test('sem versão conhecida, o que entra perde para o que o servidor já tiver', () => {
    const a = aparelho(); a.juntar(a.planilha([P()])); assert.equal(Object.values(a.fila.entries)[0].updatedAt, 1);
    a.salvar({ ...a.entries[0], atividade: 'x' }); assert.ok(a.entries[0].updatedAt > 1e12, 'a edição seguinte vale normalmente');
  });

  test('duas abas: a fila de uma não apaga a da outra, e o que já foi enviado não volta', () => {
    const a = aparelho();
    const r = JSON.parse(a.run(`JSON.stringify(unirFilas({ entries: { x: { id: 'x', updatedAt: 5 } }, folgas: {}, config: null }, { entries: { x: { id: 'x', updatedAt: 3 }, y: { id: 'y', updatedAt: 4 }, z: { id: 'z', updatedAt: 9 } }, folgas: {}, config: null }, { entriesz: 9 }))`));
    assert.deepEqual(Object.keys(r.fila.entries), ['x', 'y']); assert.equal(r.fila.entries.x.updatedAt, 5); assert.deepEqual(r.veio.entries.map(e => e.id), ['y']);
  });

  test('dois lançamentos idênticos com ids próprios são fiéis na ida e volta', () => {
    const a = aparelho(), b = aparelho(); a.salvar(L('aaaaaaaa-1')); a.salvar(L('aaaaaaaa-2'));
    assert.equal(b.juntar(a.baixar()).novos, 2); assert.equal(b.juntar(a.baixar()).iguais, 2);
  });

  test('apagado no sistema só volta se a pessoa pedir', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); const x = a.baixar(); a.apagar('aaaaaaaa-1');
    assert.deepEqual(a.juntar(x), { ...zero, apagados: 1 }); assert.equal(a.entries.length, 0);
    const t = a.fila.entries['aaaaaaaa-1'].updatedAt;
    a.juntar(x, true); assert.equal(a.entries.length, 1);
    assert.equal(a.fila.entries['aaaaaaaa-1'].deleted, false); assert.ok(a.fila.entries['aaaaaaaa-1'].updatedAt > t, 'vence a remoção no servidor');
  });

  test('apagado em outro aparelho também é reconhecido, pela sincronização', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); const x = a.baixar();
    a.run(`(() => { const o = aplicarSync(state, filaVazia(), montarLote(filaVazia(), 9), { rev: 5, entries: [{ ...semHoras(state.entries[0]), updatedAt: Date.now() + 5, deleted: true }] }); state = normalizar(JSON.parse(JSON.stringify(o.state))); fila = o.fila; })()`);
    assert.deepEqual(a.juntar(x), { ...zero, apagados: 1 });
  });

  test('Juntar nunca apaga: o que só existe no sistema continua', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1')); a.run("salvarFolga('2026-12-24', 'Ponte')");
    a.juntar(a.planilha([P({ Data: '09/12/2026' })]));
    assert.equal(a.entries.length, 2); assert.equal(a.run('state.folgas.length'), 1); assert.ok(Object.values(a.fila.entries).every(e => !e.deleted));
    assert.equal(a.run('typeof substituirTudo'), 'undefined');
  });

  test('títulos sem acento, outra aba e datas/horas de verdade do Excel', () => {
    const a = aparelho();
    assert.equal(a.juntar(a.planilha([{ data: '2026-12-05', inicio: '8:30', FIM: '09:00', processo: 'x', atividade: 'y' }], 'Plan1')).novos, 1);
    a.run(`buf = (() => { const ws = XLSX.utils.aoa_to_sheet([['Data','Início','Fim','Processo','Atividade'],[0,0,0,'P','A']]); ws.A2 = { t:'n', v:46361, z:'dd/mm/yyyy' }; ws.B2 = { t:'n', v:9.5/24, z:'hh:mm' }; ws.C2 = { t:'n', v:10.75/24, z:'hh:mm' }; const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'X'); return XLSX.write(wb, { type:'array', bookType:'xlsx' }); })()`);
    a.juntar(a.run('buf')); const e = a.entries.at(-1);
    assert.deepEqual([e.data, e.inicio, e.fim, e.horas], ['2026-12-05', '09:30', '10:45', 1.25]);
  });

  test('o que o servidor recusaria não entra (travaria a sincronização inteira)', () => {
    const a = aparelho();
    const r = a.juntar(a.planilha([P({ Data: '31/02/2026' }), P({ Data: '01/01/0026' }), P({ Fim: '25:00' }), P({ Fim: '08:00' }), P({ Data: '' }), P({ Processo: 'a\u000bb', Atividade: '🏛'.repeat(400) })]));
    assert.deepEqual(r, { ...zero, novos: 1, ignorados: 5 });
    assert.equal(a.entries[0].processo, 'a b'); assert.equal([...a.entries[0].atividade].length, 300);
  });

  test('arquivo que não é .xlsx ou não tem as colunas: erro claro, nada muda', () => {
    const a = aparelho();
    assert.throws(() => a.juntar(new TextEncoder().encode('Data;Início;Fim\n05/12/2026;09:00;10:00').buffer), /\.xlsx/);
    assert.throws(() => a.juntar(a.planilha([{ nome: 'x' }])), /Data, Início e Fim/);
    assert.equal(a.entries.length, 0);
  });

  test('texto que parece fórmula vai como texto, sem fórmula na planilha', () => {
    const a = aparelho(); a.salvar(L('aaaaaaaa-1', { processo: '=HYPERLINK("http://x")', atividade: '+cmd|1' }));
    a.run('w = XLSX.read(toWorkbook(state), { type: "array", cellFormula: true }).Sheets.Lancamentos');
    assert.equal(a.run('Object.values(w).some(c => c && c.f)'), false); assert.equal(a.run('w.E2.t + w.F2.t'), 'ss');
  });
});
