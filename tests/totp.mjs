// Gerador de código TOTP (RFC 6238) independente do servidor, para os testes.
import { createHmac } from 'node:crypto';

export function base32(txt) {
  const bits = [...txt.replace(/\s|=/g, '')].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) || []).map(b => parseInt(b, 2)));
}
export function totp(segredo, passo) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', base32(segredo)).update(m).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const passoAtual = () => Math.floor(Date.now() / 30000);
// próximo passo ainda não usado que o servidor já aceita (tolera uma janela à frente)
export async function esperarPasso(ultimo) {
  const p = Math.max(ultimo + 1, passoAtual());
  while (passoAtual() + 1 < p) await new Promise(r => setTimeout(r, 500));
  return p;
}
