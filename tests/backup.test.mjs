// Backup.gs (Google Apps Script) rodando contra imitações do Drive, das Planilhas e do e-mail.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../scripts/apps-script/Backup.gs'), 'utf8');
function google(resposta) {
  const props = { TT_URL: 'https://exemplo.com.br', TT_TOKEN: 't' }, arquivos = [], planilhas = {}, emails = [], gatilhos = []; let dia = 0, seq = 0;
  const it = l => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const arq = (nome, texto) => { const a = { id: 'a' + ++seq, nome, texto, lixo: false, getName: () => a.nome, getId: () => a.id, setContent: t => { a.texto = t; }, isTrashed: () => a.lixo, setTrashed: v => { a.lixo = v; }, moveTo: () => {} }; arquivos.push(a); return a; };
  const vivos = f => it(arquivos.filter(a => !a.lixo && f(a)));
  const pasta = { getId: () => 'p', isTrashed: () => false, getFilesByName: n => vivos(a => a.nome === n), getFiles: () => vivos(() => true), createFile: arq };
  const aba = nome => { const s = { nome, l: [], getName: () => nome, getLastRow: () => s.l.length, clearContents: () => { s.l = []; }, getMaxRows: () => 9999, getMaxColumns: () => 26, setFrozenRows() {}, appendRow: r => s.l.push(r),
    getRange: (r, c, n) => { const g = { setNumberFormat: () => g, setFontWeight: () => g, setValues: v => { v.forEach((x, i) => { s.l[r - 1 + i] = [...x]; }); return g; } }; return g; } }; return s; };
  const livro = id => { const w = { id, abas: [aba('Página1')], getId: () => id, getSheets: () => [...w.abas], getSheetByName: n => w.abas.find(a => a.nome === n) || null, insertSheet: n => { const a = aba(n); w.abas.push(a); return a; }, deleteSheet: a => { w.abas = w.abas.filter(x => x !== a); } }; return w; };
  const ctx = vm.createContext({ console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => ({ ...props }) }) },
    UrlFetchApp: { fetch: () => { const r = resposta(); return { getResponseCode: () => r.status ?? 200, getContentText: () => r.texto ?? JSON.stringify(r.json) }; } },
    DriveApp: { getFolderById: () => pasta, getFoldersByName: () => it([pasta]), createFolder: () => pasta, getFileById: id => arquivos.find(a => a.id === id) },
    SpreadsheetApp: { create: n => { const a = arq(n); return planilhas[a.id] = livro(a.id); }, openById: id => planilhas[id], flush() {} },
    Utilities: { formatDate: (d, f, m) => { const x = new Date(Date.UTC(2026, 0, 1 + dia)).toISOString(); return m === 'yyyy-MM-dd' ? x.slice(0, 10) : x.slice(0, 10).split('-').reverse().join('/') + ' 21:10'; } },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'dona@exemplo.com.br' }) }, MailApp: { sendEmail: (...a) => emails.push(a) },
    ScriptApp: { getProjectTriggers: () => [...gatilhos], deleteTrigger: g => gatilhos.splice(gatilhos.indexOf(g), 1), newTrigger: f => { const g = { f, getHandlerFunction: () => f, timeBased: () => g, everyDays: n => { g.dias = n; return g; }, atHour: () => g, inTimezone: () => g, create: () => gatilhos.push(g) }; return g; } } });
  vm.runInContext(FONTE, ctx);
  return { rodar: () => vm.runInContext('executarBackup()', ctx), run: c => vm.runInContext(c, ctx), dia: n => { dia = n; }, emails, gatilhos, jsons: () => arquivos.filter(a => !a.lixo && /^backup_/.test(a.nome)), espelho: () => Object.values(planilhas)[0] };
}
const E = n => ({ id: 'aaaaaaaa-' + n, data: '2026-12-01', inicio: '09:00', fim: '10:00', horas: 1, processo: '0001', atividade: 'x', subiu: false, updatedAt: 1798679470481 });
const dados = (...es) => ({ json: { usuarios: [{ login: 'dona', config: { minimo: 120, meta: 140 }, entries: es, folgas: [{ data: '2026-12-24', motivo: 'Ponte' }] }] } });

describe('backup no Drive', () => {
  test('grava o arquivo, o espelho com ID e Versão e uma linha OK no registro, sem e-mail', () => {
    const g = google(() => dados(E(1), E(2))); g.rodar();
    assert.equal(g.jsons().length, 1); assert.equal(g.emails.length, 0);
    const l = g.espelho().getSheetByName('Lancamentos').l; assert.equal(l.length, 3);
    assert.deepEqual([...l[0]].slice(-2), ['ID', 'Versão']); assert.deepEqual([...l[1]].slice(-2), ['aaaaaaaa-1', '1798679470481']);
    assert.deepEqual(g.espelho().getSheetByName('Registro').l.map(x => [...x]), [['Data', 'Lançamentos', 'Folgas', 'Resultado', 'Detalhe'], ['01/01/2026 21:10', 2, 1, 'OK', 'backup_2026-01-01.json']]);
    assert.deepEqual(g.espelho().abas.map(a => a.nome).sort(), ['Config', 'Folgas', 'Lancamentos', 'Registro']);
  });
  test('falha do servidor: linha FALHOU, um e-mail, e o histórico do registro continua', () => {
    let r = dados(E(1)); const g = google(() => r); g.rodar(); r = { status: 500, texto: '' }; g.dia(3);
    assert.throws(() => g.rodar(), /500/);
    const l = g.espelho().getSheetByName('Registro').l; assert.deepEqual(l.map(x => x[3]), ['Resultado', 'OK', 'FALHOU']); assert.match(l[2][4], /500/);
    assert.equal(g.emails.length, 1); assert.equal(g.jsons().length, 1);
  });
  test('backup vazio não toca no espelho nem no arquivo do dia', () => {
    let r = dados(E(1)); const g = google(() => r); g.rodar(); const antes = g.jsons()[0].texto; r = dados();
    assert.throws(() => g.rodar(), /sem lançamentos/);
    assert.equal(g.espelho().getSheetByName('Lancamentos').l.length, 2); assert.equal(g.jsons()[0].texto, antes); assert.equal(g.emails.length, 1);
  });
  test('guarda os 60 mais recentes; o registro guarda tudo', () => {
    const g = google(() => dados(E(1))); for (let i = 0; i < 65; i++) { g.dia(i * 3); g.rodar(); }
    assert.equal(g.jsons().length, 60); assert.equal(g.espelho().getSheetByName('Registro').l.length, 66);
  });
  test('o gatilho é um só, a cada 3 dias', () => { const g = google(() => dados(E(1))); g.run('instalarGatilho(); instalarGatilho()'); assert.deepEqual(g.gatilhos.map(x => x.dias), [3]); });
});
