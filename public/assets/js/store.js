'use strict';
/* ================= Estado e persistência ================= */
const ATIVIDADES = ['Avaliação Liminar', 'Acordo pós sentença', 'Revisão Liminar', 'Reunião Cliente', 'Pagamento acordo', 'Peticionamento',
  'Revisão do cálculo', 'Análise dos autos', 'Solicitação de provisão', 'Auxílio', 'Avaliar Cumprimento'];
const LS = 'horasadv.state', FILE = 'horas.xlsx';
let state = { entries: [], folgas: [], config: { minimo: 120, meta: 140 } };
let dir = null; // FileSystemDirectoryHandle
const fsOk = 'showDirectoryPicker' in window;

const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// IndexedDB mínimo só para guardar o handle da pasta
function idb(mode, fn) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('horasadv', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const tx = r.result.transaction('kv', mode), q = fn(tx.objectStore('kv')); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); };
    r.onerror = () => rej(r.error);
  });
}
const saveHandle = h => idb('readwrite', s => s.put(h, 'dir'));
const loadHandle = () => idb('readonly', s => s.get('dir')).catch(() => null);

async function writeFile(dirH, name, data) {
  const fh = await dirH.getFileHandle(name, { create: true });
  const w = await fh.createWritable(); await w.write(data); await w.close();
}
let saving = Promise.resolve();
function persist() {
  lsSet(LS, state);
  if (!dir) { render(); return; }
  lsSet('horasadv.dirty', true);
  saving = saving.then(async () => {
    try { await writeFile(dir, FILE, toWorkbook(state)); lsSet('horasadv.dirty', false); setStatus(); }
    catch (err) { console.error(err); toast('Não consegui gravar o horas.xlsx (está aberto no Excel?). Os dados ficaram guardados no navegador e serão regravados na próxima alteração.', true); setStatus('erro'); }
  });
  render();
}

async function openDir(h, interactive) {
  let perm = await h.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted' && interactive) perm = await h.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') return false;
  dir = h;
  let fromFile = null;
  try { fromFile = fromWorkbook(await (await (await h.getFileHandle(FILE)).getFile()).arrayBuffer()); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
  const local = lsGet(LS, null);
  const dirty = lsGet('horasadv.dirty', false);
  // planilha manda; une com o navegador quando houve gravação pendente ou é a primeira conexão
  if (fromFile && local && (dirty || interactive)) state = merge(fromFile, local);
  else state = fromFile || local || state;
  persist();
  return true;
}
