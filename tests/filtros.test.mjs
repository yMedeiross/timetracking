// Período Total, busca, datas e duplo clique na lista expandida.
// A parte da tela abre public/index.html direto do disco (modo demonstração): precisa só do Chrome ou Edge.
import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { Navegador, EXE } from './navegador.mjs';

const raiz = join(import.meta.dirname, '..');
const { filtrarLancamentos, repetidos, vezesNoMes, vezesNoTotal } = createRequire(import.meta.url)('../public/assets/js/core.js');
const L = (id, data, processo, inicio = '09:00') => ({ id, data, inicio, fim: '10:00', horas: 1, processo, atividade: 'x' });

describe('filtrarLancamentos', () => {
  const es = [L('a', '2025-12-31', '0001234-56.2026.8.26.0100'), L('b', '2026-01-01', '00012345620268260100'), L('c', '2026-01-31', '777'), L('d', '2026-02-01', '777', '08:00'), L('e', '2026-02-01', '777', '11:00'), L('f', '2026-02-10', '(sem processo)')];
  const ids = o => filtrarLancamentos(es, o).map(e => e.id).join('');
  test('total vem do mais recente para o mais antigo, atravessando mês e ano', () => assert.equal(ids(), 'fedcba'));
  test('dia e mês', () => { assert.equal(ids({ periodo: 'mes', ref: '2026-01-15' }), 'cb'); assert.equal(ids({ periodo: 'dia', ref: '2026-02-01' }), 'ed'); });
  test('datas são inclusivas; uma só também vale', () => {
    assert.equal(ids({ de: '2025-12-31', ate: '2026-01-01' }), 'ba'); assert.equal(ids({ de: '2026-02-01' }), 'fed'); assert.equal(ids({ ate: '2025-12-31' }), 'a');
  });
  test('busca por parte do número, com e sem pontuação', () => {
    for (const b of ['0001234-56', '000123456', '1234 56.2026', '8.26.0100']) assert.equal(ids({ busca: b }), 'ba', b);
    assert.equal(ids({ busca: '999' }), ''); assert.equal(ids({ busca: ' - ' }), 'fedcba', 'só pontuação não filtra');
  });
  test('filtros se combinam; exato não pega número que só contém o outro', () => {
    assert.equal(ids({ busca: '1234', de: '2026-01-01' }), 'b'); assert.equal(ids({ busca: '777', periodo: 'mes', ref: '2026-01-01' }), 'c');
    assert.equal(filtrarLancamentos([L('x', '2026-01-01', '12-3'), L('y', '2026-01-01', '91234')], { exato: '123' }).map(e => e.id).join(''), 'x');
  });
  test('não altera a lista recebida', () => { const antes = JSON.stringify(es); ids({ busca: '7' }); assert.equal(JSON.stringify(es), antes); });
  test('vezes no mês é do mês do lançamento; no total soma tudo', () => {
    const m = repetidos(es, 'mes'), t = repetidos(es, 'total');
    assert.deepEqual(es.map(e => vezesNoMes(m, e)), [1, 1, 1, 2, 2, 0]); assert.deepEqual(es.map(e => vezesNoTotal(t, e)), [2, 2, 3, 3, 3, 0]);
  });
});

describe('lista expandida', { skip: EXE ? false : 'precisa do Chrome ou do Edge (aponte com TT_NAVEGADOR)', concurrency: false }, () => {
  const nav = new Navegador(); let pg;
  const A = '0001111-11.2026.0.00.0001';
  before(async () => { await nav.abrir(); pg = await nav.pagina(1366, 768); await pg.ir(pathToFileURL(join(raiz, 'public/index.html')).href); });
  after(() => nav.fechar());
  beforeEach(async () => {
    await pg.tamanho(1366, 768);
    await pg.js(`(() => { expandir(false); trocarPeriodo('dia'); state.entries = []; const add = (id, data, inicio, processo) => salvarLancamento({ id: 'filtro-' + id, data, inicio, fim: inicio.slice(0, 2) + ':30', processo, atividade: 'Ação ' + id, subiu: false });
      add('01', '2026-03-10', '09:00', '${A}'); add('02', '2026-03-10', '10:00', 'UNICO-<b>1</b>'); add('03', '2026-03-02', '09:00', '00011111120260000001');
      add('04', '2026-02-20', '09:00', '${A}'); add('05', '2025-12-31', '09:00', '${A}'); add('06', '2025-12-31', '10:00', 'OUTRO'); add('07', '2026-02-20', '11:00', 'OUTRO');
      saltouEm = 0; viewDate = '2026-03-10'; persist(); window.scrollTo(0, 0); })()`);
  });
  const ids = () => pg.js('[...document.querySelectorAll("#tbody [data-act=edit]")].map(b => b.dataset.id.slice(-2)).join()');
  const txt = s => pg.js(`document.querySelector(${JSON.stringify(s)}).textContent`);
  const periodo = () => pg.js('document.querySelector("#seg .on").textContent');
  const buscar = async t => { await pg.digitar('#qProc', t); await pg.tecla('Enter'); };
  const duplo = async sel => { // duplo clique de mouse de verdade
    const p = await pg.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + 12, y: b.y + b.height / 2 }; })()`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await pg.cmd('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount });
  };

  test('Total só aparece no Expandir: todos os meses, separados e com horas', async () => {
    assert.equal(await pg.js('getComputedStyle(document.querySelector("[data-view=total]")).display + getComputedStyle(filtros2 = document.querySelector("#filtros")).display'), 'nonenone');
    await pg.clicar('#btnExpandir'); await pg.clicar('[data-view="total"]');
    assert.equal(await ids(), '02,01,03,07,04,06,05');
    assert.deepEqual(await pg.js('[...document.querySelectorAll("#tbody .mes-cab")].map(x => x.textContent)'), ['Março 2026 3 lançamentos · 1h30', 'Fevereiro 2026 2 lançamentos · 1h', 'Dezembro 2025 2 lançamentos · 1h']);
    assert.equal(await txt('#filtroInfo'), '7 lançamentos · 3h30 · em todos os meses'); assert.equal(await pg.js('listTitle.disabled'), true);
    await pg.clicar('#btnExpandir'); assert.equal(await periodo(), 'Dia'); assert.equal(await ids(), '02,01');
  });

  test('buscar passa para Total; limpar volta ao período anterior', async () => {
    await pg.clicar('#btnExpandir'); await pg.clicar('[data-view="mes"]'); await buscar('1111 11.2026');
    assert.equal(await periodo(), 'Total'); assert.equal(await ids(), '01,03,04,05'); assert.match(await txt('#filtroInfo'), /^4 lançamentos · 2h · em todos os meses · processo com “1111 11\.2026”$/);
    await pg.clicar('[data-view="mes"]'); assert.equal(await ids(), '01,03'); assert.match(await txt('#btnVerFora'), /Há mais 2 em outras datas/);
    await pg.clicar('#btnVerFora'); assert.equal(await ids(), '01,03,04,05');
    await pg.clicar('#btnLimpar'); assert.equal(await periodo(), 'Mês'); assert.equal(await ids(), '02,01,03'); assert.equal(await pg.js('qProc.value + btnLimpar.hidden'), 'true');
    await buscar('nada-aqui'); assert.match(await txt('#tbody .empty'), /Nenhum lançamento encontrado em todos os meses · processo com “nada-aqui”/);
    await pg.tecla('Escape'); assert.equal(await ids(), '02,01,03', 'Esc limpa'); assert.equal(await pg.js('pgLancar.classList.contains("expandida")'), true, 'e não recolhe');
  });

  test('datas: intervalo na virada do ano, uma só, invertidas e combinadas com a busca', async () => {
    await pg.clicar('#btnExpandir'); await pg.valor('#qDe', '2025-12-31'); assert.equal(await periodo(), 'Total'); assert.equal((await ids()).split(',').length, 7);
    await pg.valor('#qAte', '2026-02-20'); assert.equal(await ids(), '07,04,06,05'); assert.match(await txt('#filtroInfo'), /de 31\/12\/2025 até 20\/02\/2026/);
    await buscar('outro'); assert.equal(await ids(), '07,06');
    await pg.valor('#qAte', '2025-01-01'); assert.match(await txt('#filtroInfo'), /“De” é depois/); assert.equal(await ids(), ''); assert.equal(await pg.js('qDe.getAttribute("aria-invalid")'), 'true');
    await pg.valor('#qDe', ''); await pg.valor('#qAte', '2025-12-31'); assert.equal(await ids(), '06');
    await pg.clicar('[data-view="dia"]'); assert.equal(await pg.js('qDe.value + qAte.value'), '', 'escolher Dia substitui as datas');
  });

  test('duplo clique em repetido abre só aquele processo; limpar e recolher voltam ao que era', async () => {
    await duplo('#tbody tr[data-rep]');
    assert.equal(await pg.js('pgLancar.classList.contains("expandida") + getSelection().toString()'), 'true', 'expandiu sem selecionar texto');
    assert.equal(await ids(), '01,03,04,05'); assert.equal(await pg.js('qProc.value'), A); assert.match(await txt('#filtroInfo'), /só o processo 0001111/);
    await pg.clicar('#btnLimpar'); assert.equal(await periodo(), 'Dia'); assert.equal(await ids(), '02,01');
    await duplo('#tbody tr[data-rep]'); await pg.clicar('#btnExpandir'); assert.equal(await periodo(), 'Dia'); assert.equal(await pg.js('qProc.value'), '');
  });

  test('sem repetição, ou nos botões da linha, o duplo clique não filtra', async () => {
    await duplo('#tbody tr:not([data-rep])'); assert.equal(await pg.js('pgLancar.classList.contains("expandida")'), false);
    await duplo('#tbody tr[data-rep] [data-act="subiu"]'); assert.equal(await pg.js('pgLancar.classList.contains("expandida")'), false);
    assert.equal(await pg.js('state.entries.find(e => e.id === "filtro-01").subiu'), false, 'dois cliques: marcou e desmarcou');
  });

  // dois cliques no mesmo ponto da tela, com "ms" entre eles, como faz um mouse de verdade
  const doisCliques = async (sel, ms, dx) => {
    const p = await pg.js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.x + ${dx ?? 'b.width / 2'}, y: b.y + b.height / 2 }; })()`);
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) await pg.cmd('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount });
      if (clickCount === 1) await new Promise(r => setTimeout(r, ms));
    }
  };
  const estado = () => pg.js('({ aberta: pgLancar.classList.contains("expandida"), busca: qProc.value, subiu: state.entries.find(e => e.id === "filtro-01").subiu, n: state.entries.length })');

  for (const ms of [30, 100, 150, 300]) test(`Subiu: dois cliques com ${ms} ms marcam e desmarcam, sem abrir o filtro`, async () => {
    for (const [largura, lista] of [[1366, '#tbody'], [375, '#cards']]) {
      await pg.tamanho(largura, 812); const sel = `${lista} [data-id="filtro-01"][data-act="subiu"]`;
      await pg.js(`document.querySelector('${sel}').scrollIntoView({ block: 'center' }); cliques = 0; $('#lista').addEventListener('click', contar = () => cliques++, true)`);
      for (let i = 0; i < 6; i++) { // no centro e na borda do botão
        await doisCliques(sel, ms, i % 2 ? 2 : undefined);
        assert.deepEqual(await estado(), { aberta: false, busca: '', subiu: false, n: 7 }, `${lista}, vez ${i + 1}`);
      }
      assert.equal(await pg.js('$("#lista").removeEventListener("click", contar, true); cliques'), 12);
    }
  });

  test('Subiu muda no lugar: mesma linha, foco, texto para leitor de tela, nas duas listas', async () => {
    await pg.js('linha1 = document.querySelector("#tbody tr[data-rep]"); titulo1 = listTitle.textContent; versao1 = state.entries.find(e => e.id === "filtro-01").updatedAt; linha1.querySelector(".subiu").focus()');
    await pg.tecla('Enter');
    const ver = () => pg.js('({ mesma: linha1 === document.querySelector("#tbody tr[data-rep]"), foco: document.activeElement === linha1.querySelector(".subiu"), botoes: [...document.querySelectorAll("#lista [data-id=\'filtro-01\'][data-act=subiu]")].map(b => [b.classList.contains("on"), b.getAttribute("aria-pressed"), b.getAttribute("aria-label"), b.title, b.textContent].join("|")) })');
    assert.deepEqual(await ver(), { mesma: true, foco: true, botoes: ['true|true|Subiu no sistema: sim|Subiu|', 'true|true|Subiu no sistema: sim||Subiu'] });
    assert.equal(await pg.js('listTitle.textContent === titulo1 && state.entries.find(e => e.id === "filtro-01").updatedAt > versao1'), true);
    await pg.tecla('Enter'); assert.deepEqual((await ver()).botoes, ['false|false|Subiu no sistema: não|Ainda não subiu|', 'false|false|Subiu no sistema: não||Não subiu']);
    const html = 'document.querySelector("#tbody").innerHTML + document.querySelector("#cards").innerHTML';
    await pg.tecla('Enter'); assert.equal(await pg.js(`(() => { const a = ${html}; render(); return a === ${html}; })()`), true, 'igual à lista desenhada do zero');
  });

  test('editar e apagar: o segundo clique não abre filtro nem age em outro lançamento', async () => {
    for (const ms of [30, 100, 150, 300]) {
      await pg.js('resetForm(); expandir(true); trocarPeriodo("total"); renderLinhas(); window.scrollTo(0, 0)');
      await doisCliques('#tbody [data-id="filtro-01"][data-act="edit"]', ms);
      assert.deepEqual(await estado(), { aberta: false, busca: '', subiu: false, n: 7 }, 'editar, ' + ms); assert.equal(await pg.js('editing'), 'filtro-01');
      await pg.js('resetForm(); pedidos = 0; confirm = () => { pedidos++; return false; }; expandir(true); trocarPeriodo("total"); renderLinhas(); window.scrollTo(0, 0)');
      await doisCliques('#tbody [data-id="filtro-01"][data-act="del"]', ms); assert.deepEqual(await estado(), { aberta: true, busca: '', subiu: false, n: 7 }, 'desistir de apagar, ' + ms);
      await pg.js('confirm = () => { pedidos++; return true; }; pedidos = 0'); await doisCliques('#tbody [data-id="filtro-01"][data-act="del"]', ms);
      assert.deepEqual(await pg.js('({ pedidos, n: state.entries.length, busca: qProc.value })'), { pedidos: 1, n: 6, busca: '' }, 'apagar, ' + ms);
      await pg.js(`salvarLancamento({ id: 'filtro-01', data: '2026-03-10', inicio: '09:00', fim: '09:30', processo: '${A}', atividade: 'Ação 01', subiu: false }); persist()`);
    }
  });

  test('selos: mês do lançamento, total e abertura por teclado', async () => {
    await pg.clicar('#btnExpandir'); await pg.clicar('[data-view="total"]');
    assert.deepEqual(await pg.js('[...document.querySelectorAll("#tbody tr:not(.mes-cab)")].map(t => [...t.querySelectorAll(".dup-tag")].map(x => x.textContent).join())'),
      ['', '2× no mês,4× no total', '2× no mês,4× no total', '2× no total', '4× no total', '2× no total', '4× no total']);
    await pg.js('document.querySelector("#tbody .dup-tag").focus()'); await pg.tecla('Enter');
    assert.equal(await ids(), '01,03,04,05'); assert.equal(await pg.js('document.activeElement.id'), 'btnLimpar');
    await pg.clicar('#btnLimpar'); assert.equal(await periodo(), 'Total', 'volta ao período em que estava');
  });

  test('editar pelo resultado abre o formulário no dia do lançamento', async () => {
    await pg.clicar('#btnExpandir'); await buscar('outro'); await pg.clicar('#tbody [data-id="filtro-06"][data-act="edit"]');
    assert.equal(await pg.js('fData.value + fProc.value + qProc.value'), '2025-12-31OUTRO'); assert.equal(await ids(), '06,05'); await pg.js('resetForm()');
  });

  test('celular de 375 px: tocar no selo filtra, sem rolagem lateral e com alvos de 44 px', async () => {
    await pg.tamanho(375, 812); await pg.clicar('#cards button.dup-tag');
    const r = await pg.js('({ n: document.querySelectorAll("#cards .lanc").length, lado: document.documentElement.scrollWidth - innerWidth, baixos: [...document.querySelectorAll("#filtros input, #filtros button, #seg button, #btnExpandir")].filter(e => e.offsetParent && e.getBoundingClientRect().height < 44).map(e => e.id) })');
    assert.deepEqual(r, { n: 4, lado: 0, baixos: [] });
    await pg.clicar('#btnLimpar'); await pg.clicar('[data-view="total"]'); assert.ok(await pg.js('document.documentElement.scrollWidth <= innerWidth'));
  });

  test('5.000 lançamentos: desenha em partes, responde rápido e não altera os dados', async () => {
    const r = await pg.js(`(() => { const es = []; for (let i = 0; i < 5000; i++) { const data = addDays('2026-12-30', -Math.floor(i / 4)), h = 8 + i % 4; es.push({ id: 'mil-' + pad(i) + 'xxxxxx', data, inicio: pad(h) + ':00', fim: pad(h + 1) + ':00', horas: 1, processo: 'P-' + (i % 900), atividade: 'x', subiu: false, updatedAt: 1 }); }
      state.entries = es; viewDate = '2026-12-30'; antes5 = JSON.stringify(state); expandir(true); const t = []; for (const f of [() => { trocarPeriodo('total'); renderLinhas(); }, () => { q.proc.value = 'p1'; filtroMudou(); }, () => limparFiltros()]) { const a = performance.now(); f(); document.body.offsetHeight; t.push(Math.round(performance.now() - a)); }
      return { t, linhas: document.querySelectorAll('#tbody [data-act=edit]').length }; })()`);
    assert.ok(r.linhas <= 150, String(r.linhas)); assert.ok(Math.max(...r.t) < 1000, 'ms: ' + r.t); console.log('ms para Total, busca e limpar:', r.t.join(', '));
    for (let i = 0; i < 60 && await pg.js('!btnMais.hidden'); i++) { await pg.js('window.scrollTo(0, document.documentElement.scrollHeight)'); await new Promise(x => setTimeout(x, 60)); }
    const f = await pg.js('({ n: document.querySelectorAll("#tbody [data-act=edit]").length, unicos: new Set([...document.querySelectorAll("#tbody [data-act=edit]")].map(b => b.dataset.id)).size, meses: document.querySelectorAll("#tbody .mes-cab").length, esperados: new Set(state.entries.map(e => e.data.slice(0, 7))).size, igual: JSON.stringify(state) === antes5 })');
    assert.deepEqual(f, { n: 5000, unicos: 5000, meses: f.esperados, esperados: f.esperados, igual: true });
  });

  test('nenhum erro de script', () => assert.deepEqual(pg.erros, []));
});
