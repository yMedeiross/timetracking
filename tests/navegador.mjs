// Controle mínimo de um Chrome/Edge sem janela, pelo protocolo de depuração (sem dependências).
// Outro navegador: TT_NAVEGADOR=/caminho/do/chrome
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const EXE = [process.env.TT_NAVEGADOR, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
const espera = ms => new Promise(r => setTimeout(r, ms));

export class Navegador {
  async abrir() {
    this.dir = mkdtempSync(join(tmpdir(), 'tt-nav-'));
    this.p = spawn(EXE, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + this.dir, '--no-first-run', '--disable-extensions', '--hide-scrollbars=false', 'about:blank'], { stdio: 'ignore' });
    const arq = join(this.dir, 'DevToolsActivePort');
    for (let i = 0; i < 200 && !existsSync(arq); i++) await espera(50);
    await espera(100);
    const [porta, caminho] = readFileSync(arq, 'utf8').split('\n');
    this.ws = new WebSocket(`ws://127.0.0.1:${porta}${caminho}`);
    await new Promise((ok, no) => { this.ws.onopen = ok; this.ws.onerror = no; });
    this.n = 0; this.pend = new Map(); this.ouvintes = [];
    this.ws.onmessage = m => {
      const j = JSON.parse(m.data);
      if (j.id) { const p = this.pend.get(j.id); this.pend.delete(j.id); if (j.error) p.no(new Error(j.error.message)); else p.ok(j.result); }
      else this.ouvintes.forEach(f => f(j));
    };
    return this;
  }
  cmd(method, params = {}, sessionId) { const id = ++this.n; return new Promise((ok, no) => { this.pend.set(id, { ok, no }); this.ws.send(JSON.stringify({ id, method, params, sessionId })); }); }
  // cada página tem cookies e armazenamento próprios: vale como outro aparelho
  // (com "irma", abre outra aba do mesmo aparelho)
  async pagina(largura = 1280, altura = 800, escala = 1, irma = null) {
    const browserContextId = irma ? irma.contexto : (await this.cmd('Target.createBrowserContext')).browserContextId;
    const { targetId } = await this.cmd('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.cmd('Target.attachToTarget', { targetId, flatten: true });
    const pg = new Pagina(this, sessionId); pg.contexto = browserContextId;
    this.ouvintes.push(j => { if (j.sessionId === sessionId) pg.evento(j); });
    for (const d of ['Page', 'Runtime', 'Network', 'Log', 'DOM']) await pg.cmd(d + '.enable');
    await pg.tamanho(largura, altura, escala);
    return pg;
  }
  async fechar() {
    const fim = new Promise(r => this.p.once('exit', r));
    try { this.cmd('Browser.close').catch(() => {}); } catch { this.p.kill(); }
    await Promise.race([fim, espera(5000)]);
    try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* o Windows às vezes segura a pasta temporária */ }
  }
}

class Pagina {
  constructor(nav, sid) { this.nav = nav; this.sid = sid; this.erros = []; this.dialogos = []; this.aceitar = true; }
  cmd(m, p) { return this.nav.cmd(m, p, this.sid); }
  evento({ method, params }) {
    if (method === 'Runtime.exceptionThrown') this.erros.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    if (method === 'Log.entryAdded' && params.entry.level === 'error' && params.entry.source === 'security') this.erros.push(params.entry.text);
    if (method === 'Page.javascriptDialogOpening') { this.dialogos.push(params.message); this.cmd('Page.handleJavaScriptDialog', { accept: this.aceitar }).catch(() => {}); }
  }
  tamanho(width, height, deviceScaleFactor = 1) { return this.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: width < 700 }); }
  async ir(url) { await this.cmd('Page.navigate', { url }); await this.ate('document.readyState === "complete" && !document.body.classList.contains("boot")'); }
  async js(codigo) {
    const r = await this.cmd('Runtime.evaluate', { expression: codigo, awaitPromise: true, returnByValue: true, userGesture: true, replMode: true });
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description || r.exceptionDetails.text}\n  em: ${codigo.slice(0, 200)}`);
    return r.result.value;
  }
  async ate(codigo, ms = 8000) {
    for (const fim = Date.now() + ms; Date.now() < fim;) { try { if (await this.js(codigo)) return; } catch { /* página carregando */ } await espera(40); }
    throw new Error('esperei e não aconteceu: ' + codigo);
  }
  // clique de mouse de verdade, no meio do elemento (falha se algo estiver por cima)
  async clicar(sel) {
    // espera a animação de entrada do elemento e de quem o contém: antes disso, a posição medida não vale
    await this.js(`await Promise.race([new Promise(r => setTimeout(r, 2000)), Promise.all((() => { const l = []; for (let e = document.querySelector(${JSON.stringify(sel)}); e; e = e.parentElement) l.push(...e.getAnimations().filter(a => a.effect.getComputedTiming().endTime < 5000).map(a => a.finished.catch(() => {}))); return l; })())])`);
    const r = await this.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, t = document.elementFromPoint(x, y); return { x, y, ok: !!t && (t === e || e.contains(t)), por: t && t.outerHTML.slice(0, 120) }; })()`);
    if (!r) throw new Error('não existe: ' + sel);
    if (!r.ok) throw new Error(`${sel} está coberto por ${r.por}`);
    // confere onde o clique caiu: se a tela mudar entre a medida e o clique, o teste acusa em vez de seguir sem clicar
    await this.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), y = e.getBoundingClientRect().y; window.__clique = null; window.addEventListener('mousedown', ev => { const b = e.getBoundingClientRect(); window.__clique = { ok: e.contains(ev.target), em: ev.target.outerHTML.slice(0, 120), andou: Math.round(b.y - y), fontes: document.fonts.status, foco: document.activeElement.id }; }, { capture: true, once: true }); })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await this.cmd('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
    const c = await this.js('window.__clique').catch(() => null); // null: o clique trocou de página
    if (c && !c.ok) throw new Error(`o clique em ${sel} caiu fora: ${JSON.stringify(c)}`);
  }
  async digitar(sel, texto) { await this.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); if (e.select) e.select(); })()`); await this.cmd('Input.insertText', { text: texto }); }
  async tecla(key, code = key, vk = { Escape: 27, Enter: 13, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key]) {
    for (const type of ['keyDown', 'keyUp']) await this.cmd('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  }
  valor(sel, v) { return this.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`); }
  async arquivo(sel, caminho) {
    const { root } = await this.cmd('DOM.getDocument'); const { nodeId } = await this.cmd('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
    await this.cmd('DOM.setFileInputFiles', { nodeId, files: [caminho] });
  }
  rede(ligada) { return this.cmd('Network.emulateNetworkConditions', { offline: !ligada, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
  async foto(caminho, inteira = false) {
    const { data } = await this.cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: inteira });
    writeFileSync(caminho, Buffer.from(data, 'base64'));
  }
}
