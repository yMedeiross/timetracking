'use strict';
/* ================= Datas, feriados e KPIs (funções puras) ================= */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const br = s => s.split('-').reverse().join('/');
const todayIso = () => iso(new Date());
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const fmtH = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}`; };

function pascoa(y) { // algoritmo de Meeus/Butcher
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mes - 1, dia);
}
function feriados(y) {
  const fixos = { '01-01': 'Confraternização Universal', '01-25': 'Aniversário de São Paulo', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho',
    '07-09': 'Revolução Constitucionalista', '09-07': 'Independência', '10-12': 'N. Sra. Aparecida', '11-02': 'Finados',
    '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
  const map = {};
  for (const k in fixos) map[`${y}-${k}`] = fixos[k];
  const p = pascoa(y), off = (n, nome) => { const d = new Date(p); d.setDate(d.getDate() + n); map[iso(d)] = nome; };
  off(-48, 'Carnaval'); off(-47, 'Carnaval'); off(-2, 'Sexta-feira Santa'); off(60, 'Corpus Christi');
  return map;
}
// lista de dias úteis (ISO) do mês "YYYY-MM", descontando feriados e folgas
function diasUteis(ym, folgasSet) {
  const [y, m] = ym.split('-').map(Number), fer = feriados(y), out = [];
  for (let d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) {
    const s = iso(d), w = d.getDay();
    if (w > 0 && w < 6 && !fer[s] && !folgasSet.has(s)) out.push(s);
  }
  return out;
}
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const segunda = s => addDays(s, -((toDate(s).getDay() + 6) % 7)); // semana começa na segunda
function calcKpis({ ym, entries, folgas, minimo, meta, hoje }) {
  const uteis = diasUteis(ym, new Set(folgas.map(f => f.data)));
  const doMes = entries.filter(e => e.data.startsWith(ym));
  const feito = doMes.reduce((s, e) => s + e.horas, 0);
  const feitoAntes = doMes.filter(e => e.data < hoje).reduce((s, e) => s + e.horas, 0);
  const passados = uteis.filter(d => d < hoje).length;
  const restantes = uteis.filter(d => d >= hoje).length;
  const trabalhouHoje = uteis.includes(hoje) && doMes.some(e => e.data === hoje);
  const decorridos = passados + (trabalhouHoje ? 1 : 0);
  const alvo = t => ({
    falta: Math.max(0, t - feito),
    porDia: restantes ? Math.max(0, t - feito) / restantes : null,
    repor: uteis.length ? Math.max(0, t / uteis.length * passados - feitoAntes) : 0,
    ideal: uteis.length ? t / uteis.length : 0,
  });
  return { uteis: uteis.length, passados, restantes, feito, media: decorridos ? feito / decorridos : 0, min: alvo(minimo), meta: alvo(meta) };
}


// "00:45", "1:20", "1h20", "0h45" → minutos; número sozinho ("24") = minutos
function parseDur(s) {
  s = s.trim().toLowerCase();
  let m = s.match(/^(\d{1,2})\s*[:h]\s*(\d{1,2})?\s*(min)?$/);
  if (m) return +m[1] * 60 + +(m[2] || 0);
  m = s.match(/^(\d{1,3})\s*(min)?$/);
  return m ? +m[1] : NaN;
}

if (typeof module === 'object' && module.exports) module.exports = { pad, iso, br, todayIso, toMin, fromMin, fmtH, pascoa, feriados, diasUteis, toDate, addDays, segunda, calcKpis, parseDur };
