// A interface de verdade, num navegador sem janela, contra o servidor PHP e o banco.
// Precisa de Chrome ou Edge (TT_NAVEGADOR) e do PHP; sem eles, fica pulada.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
      await salvo(pg);
      const t = await igualAoBanco(pg); assert.equal(t.length, 3);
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

  test('nenhum erro de script nem bloqueio da política de segurança durante os testes', () => assert.deepEqual(pg.erros, []));
});
