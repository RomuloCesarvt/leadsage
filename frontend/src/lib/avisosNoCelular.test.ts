import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { bytesDaChave, mesmaChave, situacaoInicial } from './avisosNoCelular';

const b = bytesDaChave('BCVx-_8');
assert.deepEqual([...b], [4, 37, 113, 251, 255]);
assert.ok(mesmaChave(b.buffer, b) && !mesmaChave(null, b) && !mesmaChave(new Uint8Array([1]).buffer, b));

const tudo = { sw: true, push: true, permissao: 'default', iphone: false, instalado: false };
assert.equal(situacaoInicial(tudo), 'desligado');
assert.equal(situacaoInicial({ ...tudo, permissao: 'denied' }), 'bloqueado');
assert.equal(situacaoInicial({ ...tudo, push: false }), 'indisponivel');
assert.equal(situacaoInicial({ ...tudo, iphone: true, push: false }), 'instalar');
assert.equal(situacaoInicial({ ...tudo, iphone: true, instalado: true }), 'desligado');

// o service worker de verdade: mostra o aviso e abre a tela certa no toque
const ouvir: Record<string, (e: any) => void> = {};
const mostrados: any[] = [], abertos: string[] = [], recados: any[] = [];
let janelas: any[] = [];
const self = {
  location: { origin: 'https://app.test' }, addEventListener: (n: string, f: any) => { ouvir[n] = f; }, skipWaiting() {},
  registration: { showNotification: async (t: string, o: any) => { mostrados.push([t, o]); } },
  clients: { matchAll: async () => janelas, openWindow: async (u: string) => { abertos.push(u); }, claim() {} },
};
vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, caches: {}, fetch: null, URL, console });
const disparar = async (nome: string, e: any) => { let p: any; ouvir[nome]({ ...e, waitUntil: (x: any) => { p = x; } }); await p; };
await disparar('push', { data: { json: () => ({ titulo: 'Bela respondeu', texto: 'Oi', url: '/?tela=conversas&modo=empresa', marca: 'conversa:1' }) } });
await disparar('push', { data: { json: () => { throw new Error('quebrado'); } } });
assert.equal(mostrados[0][0], 'Bela respondeu');
assert.equal(mostrados[0][1].tag, 'conversa:1');
assert.equal(mostrados[1][0], 'LeadSage');
const toque = (url: string) => disparar('notificationclick', { notification: { data: { url }, close() {} } });
janelas = [{ url: 'https://app.test/s/loja', postMessage: () => assert.fail('a prévia não é o app') }];
await toque('/?tela=conversas&modo=empresa');
assert.deepEqual(abertos, ['https://app.test/?tela=conversas&modo=empresa']);
janelas = [{ url: 'https://app.test/?x=1', postMessage: (m: any) => recados.push(m), focus: async () => {} }];
await toque('/?tela=conversas&modo=empresa');
assert.deepEqual({ ...recados[0] }, { tipo: 'leadsage-abrir', tela: 'conversas', modo: 'empresa' });
await toque('https://mau.com/');
assert.equal(abertos.length, 1);
console.log('avisosNoCelular: ok');
