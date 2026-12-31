// A interface de verdade, num navegador sem janela, contra o servidor PHP e o banco.
// Precisa de Chrome ou Edge (TT_NAVEGADOR) e do PHP; sem eles, fica pulada.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Navegador, EXE } from './navegador.mjs';
import { Servidor, skip as semPhp, SENHA } from './servidor.mjs';
import { totp, passoAtual } from './totp.mjs';

const skip = semPhp || (EXE ? false : 'precisa do Chrome ou do Edge (aponte com TT_NAVEGADOR)');
const s = new Servidor(), nav = new Navegador();
let segredo = null;

async function entrar(pg) {
  await pg.ir(`http://127.0.0.1:${s.porta}/`);
  await pg.digitar('#lgLogin', 'dona'); await pg.digitar('#lgSenha', SENHA); await pg.clicar('#lgBtn');
  await pg.ate('!document.querySelector("#codForm").hidden');
  if (!segredo) {
    segredo = (await pg.js('document.querySelector("#cdChave").textContent')).replace(/ /g, '');
    await pg.digitar('#cdCodigo', totp(segredo, passoAtual()));
    await pg.ate('!document.querySelector("#recBox").hidden');
    await pg.clicar('#recGuardei'); await pg.clicar('#recBtn');
  } else { s.folga(); await pg.digitar('#cdCodigo', totp(segredo, passoAtual())); }
  await pg.ate('document.querySelector("#login").hidden');
  await salvo(pg);
}
const salvo = pg => pg.ate('!sincronizando && pendentes() === 0 && !erroSync && document.querySelector("#status").textContent === "Salvo"');
async function lancar(pg, { data, inicio, fim, processo, atividade }) {
  if (data) await pg.valor('#fData', data);
  await pg.valor('#fIni', inicio); await pg.valor('#fFim', fim);
  await pg.digitar('#fProc', processo); await pg.digitar('#fAtiv', atividade);
  await pg.js('document.querySelector("#sug").hidden = true'); await pg.clicar('#btnSave');
}
// o banco, no mesmo formato e ordem da tela
const banco = () => s.sql('SELECT id, data, inicio, fim, processo, atividade, subiu, updated_at FROM entries WHERE deleted = 0 ORDER BY id').map(e => ({ ...e, subiu: Number(e.subiu), updated_at: Number(e.updated_at) }));
const tela = async pg => JSON.parse(await pg.js('JSON.stringify([...state.entries].sort((a, b) => a.id < b.id ? -1 : 1).map(e => ({ id: e.id, data: e.data, inicio: e.inicio, fim: e.fim, processo: e.processo, atividade: e.atividade, subiu: +e.subiu, updated_at: e.updatedAt })))'));
const igualAoBanco = async pg => { const t = await tela(pg); assert.deepEqual(banco(), t); return t; };

describe('interface', { skip, concurrency: false }, () => {
  let pg;
  before(async () => { await Promise.all([s.subir().then(() => s.criar()), nav.abrir()]); pg = await nav.pagina(); await entrar(pg); });
  after(async () => { await nav.fechar(); await s.descer(); });

  describe('gravação no banco', { concurrency: false }, () => {
    test('criar, editar, marcar Subiu e apagar: banco igual à tela', async () => {
      await lancar(pg, { data: '2026-12-01', inicio: '09:00', fim: '10:30', processo: '0000101-11.2026.0.00.0001', atividade: 'Ação & "réplica" <b>x</b> 🏛' });
      await lancar(pg, { inicio: '10:30', fim: '11:00', processo: '0000202', atividade: 'Peticionamento' });
      await lancar(pg, { inicio: '14:00', fim: '15:00', processo: '0000303', atividade: 'Reunião' });
      await pg.ate('state.entries.length === 3', 3000).catch(() => {}); await salvo(pg);
      const t = await igualAoBanco(pg); assert.equal(t.length, 3, JSON.stringify({ t, avisos: pg.dialogos, tela: await pg.js('({ toast: [...document.querySelectorAll(".toast")].map(x => x.textContent), form: Object.values(f).map(i => i.value + (i.classList.contains("invalid") ? " !" : "")), foco: document.activeElement.id })') }));
      assert.ok(t.some(e => e.atividade === 'Ação & "réplica" <b>x</b> 🏛'), 'acento, aspas, sinais e emoji intactos');

      const id = p => t.find(e => e.processo === p).id;
      await pg.clicar(`#tbody [data-act="edit"][data-id="${id('0000202')}"]`);
      await pg.digitar('#fAtiv', 'Atividade corrigida'); await pg.js('document.querySelector("#sug").hidden = true'); await pg.clicar('#btnSave');
      await pg.clicar(`#tbody [data-act="subiu"][data-id="${id('0000101-11.2026.0.00.0001')}"]`);
      await pg.clicar(`#tbody [data-act="del"][data-id="${id('0000303')}"]`);
      await salvo(pg);
      const d = await igualAoBanco(pg); assert.equal(d.length, 2);
      assert.equal(d.find(e => e.id === id('0000202')).atividade, 'Atividade corrigida'); assert.equal(d.find(e => e.id === id('0000101-11.2026.0.00.0001')).subiu, 1);
      assert.equal(Number(s.sql('SELECT COUNT(*) n FROM entries WHERE deleted = 1')[0].n), 1, 'o apagado continua registrado no banco');
    });

    test('folga e metas: banco igual à tela', async () => {
      await pg.clicar('.navbar [data-tab="dash"]');
      await pg.valor('#folData', '2026-12-24'); await pg.digitar('#folMotivo', 'Véspera'); await pg.clicar('#btnFolga');
      await pg.js('salvarConfig({ minimo: 100, meta: 130.5 }); persist()'); await salvo(pg);
      assert.deepEqual(s.sql('SELECT data, motivo FROM folgas WHERE deleted = 0'), [{ data: '2026-12-24', motivo: 'Véspera' }]);
      const c = s.sql('SELECT minimo, meta FROM config')[0]; assert.deepEqual([Number(c.minimo), Number(c.meta)], [100, 130.5]);
      await pg.clicar('#folgas [data-fol="2026-12-24"]'); await salvo(pg);
      assert.equal(s.sql('SELECT data FROM folgas WHERE deleted = 0').length, 0);
      await pg.clicar('.navbar [data-tab="lancar"]');
    });

    test('sem internet: guarda no aparelho e envia tudo quando a rede volta', async () => {
      const antes = banco(); await pg.rede(false);
      await lancar(pg, { data: '2026-12-02', inicio: '08:00', fim: '09:00', processo: 'OFF-1', atividade: 'Sem rede 1' });
      await lancar(pg, { inicio: '09:00', fim: '09:45', processo: 'OFF-2', atividade: 'Sem rede 2' });
      await pg.js(`(() => { const e = state.entries.find(x => x.processo === '0000202'); salvarLancamento({ ...e, atividade: 'Editada sem rede' }); removerLancamento(state.entries.find(x => x.processo.startsWith('0000101')).id); persist(); })()`);
      await pg.ate('/Sem conexão · 4 pendentes/.test(document.querySelector("#status").textContent)');
      assert.deepEqual(banco(), antes, 'nada chegou ao banco ainda');
      assert.equal(await pg.js('Object.keys(JSON.parse(localStorage["timetracking.fila"]).entries).length'), 4, 'a fila está guardada no aparelho');
      await pg.rede(true); await pg.js('window.dispatchEvent(new Event("online"))'); await salvo(pg);
      const t = await igualAoBanco(pg); assert.equal(t.length, 3); assert.ok(t.some(e => e.atividade === 'Editada sem rede'));
    });

    test('recarregar a página e entrar em outro aparelho mostram os mesmos dados', async () => {
      await pg.ir(`http://127.0.0.1:${s.porta}/`); await salvo(pg); const t = await igualAoBanco(pg);
      const outro = await nav.pagina(390, 800); await entrar(outro);
      assert.deepEqual(await tela(outro), t);
      // e a edição feita no outro volta para o primeiro
      await outro.js(`salvarLancamento({ ...state.entries[0], atividade: 'Do celular' }); persist()`); await salvo(outro);
      await pg.js('sync()'); await salvo(pg); assert.ok((await igualAoBanco(pg)).some(e => e.atividade === 'Do celular'));
      assert.deepEqual(outro.erros, []);
    });

    test('o servidor não guarda lançamento de ano impossível, e a fila não trava', async () => {
      const n = banco().length;
      await lancar(pg, { data: '0026-12-05', inicio: '08:00', fim: '09:00', processo: 'ANO', atividade: 'x' });
      assert.equal(await pg.js('pendentes()'), 0); assert.ok(await pg.js('document.querySelector("#fData").classList.contains("invalid")'));
      await lancar(pg, { data: '2026-12-05', inicio: '08:00', fim: '09:00', processo: 'ANO', atividade: 'x' }); await salvo(pg);
      assert.equal(banco().length, n + 1);
    });
  });

  describe('sem duplicados', { concurrency: false }, () => {
    const contar = p => Number(s.sql('SELECT COUNT(*) n FROM entries WHERE deleted = 0 AND processo = ?', [p])[0].n);
    const D = { data: '2026-12-08', inicio: '08:00', fim: '09:00', atividade: 'x' };

    test('clique duplo e Enter repetido salvam uma vez', async () => {
      await lancar(pg, { ...D, processo: 'DUPLO' }); await pg.clicar('#btnSave'); await pg.clicar('#btnSave'); await salvo(pg); assert.equal(contar('DUPLO'), 1);
      await pg.valor('#fIni', '09:00'); await pg.valor('#fFim', '10:00'); await pg.digitar('#fProc', 'ENTER'); await pg.digitar('#fAtiv', 'x'); await pg.js('document.querySelector("#sug").hidden = true');
      for (let i = 0; i < 4; i++) await pg.tecla('Enter'); await salvo(pg); assert.equal(contar('ENTER'), 1);
    });

    test('o servidor gravou e a resposta se perdeu: o reenvio não duplica', async () => {
      await pg.js('window.apiReal = api; api = async (...a) => { const r = await apiReal(...a); return a[0] === "sync" ? { status: 0, json: null } : r; }');
      await lancar(pg, { ...D, inicio: '10:00', fim: '11:00', processo: 'PERDIDA' }); await pg.ate('erroSync === "rede"');
      assert.equal(contar('PERDIDA'), 1, 'já está no banco'); assert.equal(await pg.js('pendentes()'), 1, 'e continua na fila');
      await pg.js('api = apiReal; sync()'); await salvo(pg); assert.equal(contar('PERDIDA'), 1); await igualAoBanco(pg);
    });

    test('a chave do banco é usuário + id: o mesmo id nunca vira duas linhas', async () => {
      await pg.js(`await (async () => { const e = semHoras(state.entries[0]); await Promise.all([1, 2, 3].map(() => api('sync', { since: 0, entries: [e, e], folgas: [], config: null }))); })()`);
      assert.deepEqual(s.sql('SELECT id FROM entries GROUP BY user_id, id HAVING COUNT(*) > 1'), []);
    });

    test('duas abas abertas, sem rede: nada se perde nem duplica', async () => {
      const aba = await nav.pagina(1280, 800, 1, pg); await aba.ir(`http://127.0.0.1:${s.porta}/`); await salvo(aba);
      await Promise.all([pg.rede(false), aba.rede(false)]);
      await lancar(pg, { ...D, inicio: '11:00', fim: '12:00', processo: 'ABA-1' });
      await lancar(aba, { ...D, inicio: '12:00', fim: '13:00', processo: 'ABA-2' });
      await lancar(pg, { ...D, inicio: '13:00', fim: '14:00', processo: 'ABA-1B' });
      await pg.ate('pendentes() === 3'); await aba.ate('pendentes() === 3');
      await Promise.all([pg.rede(true), aba.rede(true)]); await Promise.all([pg.js('sync()'), aba.js('sync()')]); await salvo(pg); await salvo(aba);
      await pg.js('sync()'); await aba.js('sync()'); await salvo(pg); await salvo(aba);
      assert.deepEqual(['ABA-1', 'ABA-2', 'ABA-1B'].map(contar), [1, 1, 1]); assert.deepEqual(await tela(aba), await igualAoBanco(pg));
      await pg.js('gravar(); sync()'); await salvo(pg); assert.equal(contar('ABA-2'), 1);
    });

    test('dados antigos do navegador no primeiro login: entram uma vez e não passam por cima do servidor', async () => {
      const t = await tela(pg), e = t[0], outro = await nav.pagina(1000, 700);
      await outro.ir(`http://127.0.0.1:${s.porta}/`);
      await outro.js(`localStorage['horasadv.state'] = ${JSON.stringify(JSON.stringify({ entries: [{ id: e.id, data: e.data, inicio: e.inicio, fim: e.fim, processo: e.processo, atividade: 'VELHA' }, { id: 'antigo-000001', data: '2026-10-05', inicio: '09:00', fim: '10:00', processo: 'ANTIGO', atividade: 'x' }, { id: '??', data: '2026-02-31', inicio: '09:00', fim: '10:00', processo: 'INVALIDO', atividade: 'x' }], folgas: [], config: {} }))}`);
      await entrar(outro); assert.equal(contar('ANTIGO'), 1); assert.equal(contar('INVALIDO'), 0);
      assert.equal(s.sql('SELECT atividade FROM entries WHERE id = ?', [e.id])[0].atividade, e.atividade);
      await outro.js('sync()'); await salvo(outro); await pg.js('sync()'); await salvo(pg); assert.deepEqual(await tela(outro), await igualAoBanco(pg));
      // a mesma planilha, sem ID, nos dois aparelhos antes de sincronizar
      const juntar = `(() => { const e = { data: '2026-10-06', inicio: '09:00', fim: '10:00', processo: 'DOIS', atividade: 'x', subiu: false, semId: true }; e.id = idDoConteudo(e); aplicarJuncao(planejarJuncao(state, { entries: [e], folgas: [] })); persist(); })()`;
      await Promise.all([pg.rede(false), outro.rede(false)]); await pg.js(juntar); await outro.js(juntar);
      await Promise.all([pg.rede(true), outro.rede(true)]); await Promise.all([pg.js('sync()'), outro.js('sync()')]); await salvo(pg); await salvo(outro);
      assert.equal(contar('DOIS'), 1);
    });

    test('idêntico: avisa antes, respeita a escolha; depois mostra e deixa remover a cópia', async () => {
      const X = { ...D, inicio: '15:00', fim: '16:00', processo: 'IGUAL-1' };
      await lancar(pg, X); pg.dialogos.length = 0; pg.aceitar = false; await lancar(pg, { ...X, processo: 'igual 1' });
      assert.match(pg.dialogos[0], /lançamento idêntico/); assert.equal(await pg.js('state.entries.filter(e => chaveProc(e.processo) === "igual1").length'), 1, 'recusou: não salvou');
      pg.aceitar = true; await lancar(pg, X); assert.equal(await pg.js('document.querySelector("#btnIdenticos").hidden'), true, 'quem aceitou já decidiu: não insiste');
      await salvo(pg); const consulta = readFileSync(new URL('../database/conferir-identicos.sql', import.meta.url), 'utf8'); assert.deepEqual(s.sql(consulta).map(g => [g.processo, Number(g.copias)]), [['IGUAL-1', 2]]);
      await pg.js('lsDel(K.mantidos); render()'); await pg.clicar('#btnIdenticos'); await pg.clicar('#identicosLista [data-remover]'); await pg.ate('!document.querySelector("#identicosBox").open');
      await salvo(pg); assert.equal(contar('IGUAL-1'), 1); assert.deepEqual(s.sql(consulta), []); assert.equal(await pg.js('document.querySelector("#btnIdenticos").hidden'), true);
    });
  });

  describe('telas', { concurrency: false }, () => {
    before(async () => {
      await pg.js(`(() => { for (let i = 1; i <= 14; i++) salvarLancamento({ id: 'tela-0000' + pad(i), data: '2026-12-10', inicio: pad(i + 5) + ':00', fim: pad(i + 5) + ':30', processo: i < 3 ? 'REP-1' : 'P' + i, atividade: 'Atividade ' + i, subiu: false });
        salvarLancamento({ id: 'tela-000099', data: '2026-12-15', inicio: '09:00', fim: '10:00', processo: 'rep 1', atividade: 'Outro dia', subiu: false }); viewDate = '2026-12-10'; persist(); })()`); await salvo(pg);
    });
    const m = p => p.js('({ form: document.querySelector("#form").getBoundingClientRect().height, lista: document.querySelector("#listaCard").getBoundingClientRect().height, rola: document.querySelector("#lista").scrollHeight - document.querySelector("#lista").clientHeight, visiveis: [...document.querySelectorAll("#tbody tr, #cards li")].filter(e => e.offsetParent).length, lado: document.documentElement.scrollWidth - innerWidth })');

    test('repetido no mês: vermelho e contagem; no dia, o outro selo também', async () => {
      const r = await pg.js('[...document.querySelectorAll("#tbody tr")].filter(t => /REP/.test(t.textContent)).map(t => [t.className, t.querySelector(".proc-rep").textContent, [...t.querySelectorAll(".dup-tag")].map(x => x.textContent).join()])');
      assert.deepEqual(r, [['dup', 'REP-1', '3× no mês,2× no dia'], ['dup', 'REP-1', '3× no mês,2× no dia']]);
      await pg.js('viewDate = "2026-12-15"; render()'); assert.equal(await pg.js('document.querySelector("#tbody tr").className + "|" + document.querySelector("#tbody .dup-tag").textContent'), '|3× no mês', 'só no mês: sem a linha pintada');
      assert.equal(await pg.js('getComputedStyle(document.querySelector("#tbody .proc-rep")).color'), 'rgb(179, 38, 38)');
      await lancar(pg, { data: '2026-12-16', inicio: '09:00', fim: '09:30', processo: 'REP-1', atividade: 'x' }); assert.match(await pg.js('document.querySelector(".toast").textContent'), /4× em Dezembro 2026/);
      await pg.js('viewDate = "2026-12-10"; render()');
    });

    test('computador: cartões da mesma altura, rolagem só na lista; Expandir mostra tudo', async () => {
      await pg.tamanho(1366, 768); let x = await m(pg);
      assert.ok(Math.abs(x.form - x.lista) < 1, JSON.stringify(x)); assert.ok(x.rola > 50); assert.equal(await pg.js('document.documentElement.scrollHeight <= innerHeight'), true, 'a página não rola');
      await pg.clicar('#btnExpandir'); x = await m(pg); assert.equal(x.form, 0); assert.ok(x.rola <= 0, 'sem rolagem interna'); assert.equal(x.visiveis, 14);
      assert.equal(await pg.js('btnExpandir.getAttribute("aria-expanded") + btnExpandir.textContent'), 'trueRecolher');
      await pg.tecla('Escape'); assert.ok((await m(pg)).form > 0);
      await pg.clicar('#btnExpandir'); await pg.clicar('#tbody [data-act="edit"]'); assert.ok((await m(pg)).form > 0, 'editar traz o formulário de volta'); await pg.js('resetForm()');
    });

    test('celular: 5 mais recentes, sem rolagem dentro de rolagem, e "Ver todos"', async () => {
      await pg.tamanho(375, 812); let x = await m(pg); assert.equal(x.visiveis, 5); assert.ok(x.rola <= 0); assert.ok(x.lado <= 0);
      await pg.clicar('#btnVerTodos'); x = await m(pg); assert.equal(x.visiveis, 14); assert.equal(x.form, 0); assert.ok(x.lado <= 0);
      await pg.clicar('#btnExpandir'); assert.equal((await m(pg)).visiveis, 5);
    });

    test('balão de mês: abre, troca por clique e teclado, fecha com Esc e clique fora', async () => {
      await pg.clicar('.tabbar [data-tab="dash"]'); const aberto = () => pg.js('!!document.querySelector(".balao")'), mes = () => pg.js('dMes.value + "|" + document.querySelector("#mesTxt").textContent');
      await pg.js('mudarMes("2026-12"); renderDash()'); await pg.clicar('#btnMes'); assert.equal(await aberto(), true);
      const b = await pg.js('(() => { const a = document.querySelector(".balao").getBoundingClientRect(), t = document.querySelector("#btnMes").getBoundingClientRect(); return { baixo: a.top >= t.bottom, dentro: a.left >= 0 && a.right <= innerWidth }; })()'); assert.deepEqual(b, { baixo: true, dentro: true });
      await pg.tecla('Escape'); assert.equal(await aberto(), false); assert.equal(await pg.js('document.activeElement.id'), 'btnMes');
      await pg.clicar('#btnMes'); await pg.clicar('[data-ano="-1"]'); await pg.clicar('[data-mes="2025-03"]'); assert.equal(await mes(), '2025-03|Março 2025'); assert.equal(await aberto(), false);
      await pg.clicar('#btnMes'); await pg.js('document.querySelector("[data-mes=\\"2025-03\\"]").focus()'); for (const t of ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowDown']) await pg.tecla(t); await pg.tecla('Enter'); assert.equal(await mes(), '2025-05|Maio 2025');
      await pg.clicar('#btnMes'); await pg.clicar('#page-dash .display'); assert.equal(await aberto(), false); await pg.js('mudarMes("2026-12"); renderDash()');
    });

    test('Baixar Planilha: .xlsx só do mês, que volta pelo Juntar sem duplicar', async () => {
      await pg.js('window.download = (b, n) => { window.baixado = { b, n }; }'); await pg.clicar('#btnPlanilha');
      const r = await pg.js(`await (async () => { const buf = await window.baixado.b.arrayBuffer(), i = fromWorkbook(buf), p = planejarJuncao(state, i); return { nome: window.baixado.n, pk: String.fromCharCode(...new Uint8Array(buf).slice(0, 2)), meses: [...new Set(i.entries.map(e => e.data.slice(0, 7)))], n: i.entries.length, total: state.entries.filter(e => e.data.startsWith('2026-12')).length, novos: p.novos.length + p.atualizados.length + p.identicos.length, iguais: p.iguais }; })()`);
      assert.equal(r.nome, 'horas_2026-12.xlsx'); assert.equal(r.pk, 'PK'); assert.deepEqual(r.meses, ['2026-12']); assert.equal(r.n, r.total); assert.equal(r.novos, 0); assert.equal(r.iguais, r.n);
    });

    test('Juntar pela tela: resumo, confirmação e gravação no banco; de novo, nada para juntar', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tt-xlsx-')), arq = join(dir, 'p.xlsx');
      writeFileSync(arq, Buffer.from(await pg.js(`(() => { const ws = XLSX.utils.json_to_sheet([{ Data: '05/09/2026', 'Início': '09:00', Fim: '10:00', Processo: 'JUNTADO', Atividade: '<img src=x onerror=alert(1)>' }, { Data: 'x' }]), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Lancamentos'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); })()`), 'base64'));
      await salvo(pg); const antes = banco().length; await pg.arquivo('#fileIn', arq); await pg.ate('juntarBox.open');
      assert.match(await pg.js('document.querySelector("#juntarResumo").innerText'), /1 novo[\s\S]*1 linha sem data/); assert.equal(banco().length, antes, 'nada gravado antes de confirmar');
      await pg.clicar('#juntarOk'); await salvo(pg); assert.equal(banco().length, antes + 1); await igualAoBanco(pg);
      await pg.arquivo('#fileIn', arq); await pg.ate('juntarBox.open'); assert.equal(await pg.js('document.querySelector("#juntarOk").disabled'), true); await pg.clicar('#juntarCancelar');
      rmSync(dir, { recursive: true, force: true });
    });
  });

  test('nenhum erro de script nem bloqueio da política de segurança durante os testes', () => assert.deepEqual(pg.erros, []));
});
