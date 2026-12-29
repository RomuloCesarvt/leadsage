// A espera da abertura do WhatsApp Web: nunca pode travar o programa (3.0.10 caía com "JavaScript heap out of memory").
import test from 'node:test';
import assert from 'node:assert/strict';
import { esperarSinal } from './leadsage-conector.mjs';

test('abertura termina antes do QR: o programa continua atendendo e pega o QR', { timeout: 5000 }, async () => {
  let vivo = false; let consultas = 0;
  setTimeout(() => { vivo = true; }, 300);
  const erro = await esperarSinal({ rodando: Promise.resolve(''), chegou: () => { consultas++; return vivo; }, limiteMs: 3000, passoMs: 20 });
  assert.equal(erro, '');
  assert.equal(vivo, true);
  assert.ok(consultas < 40, `laço sem pausa: ${consultas} voltas`);
});

test('erro da abertura é devolvido na hora, sem esperar o limite', async () => {
  const t0 = Date.now();
  assert.equal(await esperarSinal({ rodando: Promise.resolve('net::ERR_FAILED'), chegou: () => false, limiteMs: 5000, passoMs: 20 }), 'net::ERR_FAILED');
  assert.ok(Date.now() - t0 < 1000);
});

test('abertura que nunca responde sai pelo limite', async () => {
  assert.equal(await esperarSinal({ rodando: new Promise(() => {}), chegou: () => false, limiteMs: 120, passoMs: 20 }), '');
});
