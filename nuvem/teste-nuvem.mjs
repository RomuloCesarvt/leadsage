// Testes do serviço da nuvem (sem rede e sem WhatsApp de verdade).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paraChatId, paraJid, lerConteudo, resumoBaileys, telefoneDoRemetente, desembrulhar, criarRastreadorDeEntrega,
  infoDoAudio, podeTranscrever, textoDeAudio, LIMITE_AUDIO,
} from './adaptador-baileys.mjs';
import { clienteLeadsage } from '../conector/leadsage-conector.mjs';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { criarGerente, criarApiChat, uidDoToken } from './servidor.mjs';

test('ids: o formato do Baileys vira o do Conector e volta', () => {
  assert.equal(paraChatId('5511999990000@s.whatsapp.net'), '5511999990000@c.us');
  assert.equal(paraChatId('5511999990000:12@s.whatsapp.net'), '5511999990000@c.us');
  assert.equal(paraChatId('120363@g.us'), '120363@g.us');
  assert.equal(paraChatId('128625865191513@lid'), '128625865191513@lid');
  assert.equal(paraJid('5511999990000@c.us'), '5511999990000@s.whatsapp.net');
  assert.equal(paraJid('128625865191513@lid'), '128625865191513@lid');
});

test('mensagens: texto, legenda de mídia e embrulhos', () => {
  assert.deepEqual(lerConteudo({ conversation: 'oi' }), { tipo: 'text', texto: 'oi' });
  assert.deepEqual(lerConteudo({ extendedTextMessage: { text: 'link aqui' } }), { tipo: 'text', texto: 'link aqui' });
  assert.deepEqual(lerConteudo({ imageMessage: { caption: 'minha foto' } }), { tipo: 'image', texto: 'minha foto' });
  assert.equal(lerConteudo({ audioMessage: { ptt: true } }).tipo, 'ptt');
  assert.deepEqual(lerConteudo({ ephemeralMessage: { message: { conversation: 'temporária' } } }), { tipo: 'text', texto: 'temporária' });
  assert.equal(lerConteudo({}).tipo, 'unknown');
  assert.deepEqual(desembrulhar(undefined), {});
});

test('resumo: mídia sem legenda ganha rótulo; minha e status', () => {
  const r = resumoBaileys({ key: { id: 'A1', fromMe: false }, message: { imageMessage: {} }, messageTimestamp: 1760000000 });
  assert.equal(r.texto, '[imagem]'); assert.equal(r.midia, true); assert.equal(r.minha, false); assert.equal(r.quando, 1760000000);
  const m = resumoBaileys({ key: { id: 'A2', fromMe: true }, message: { conversation: 'ola' }, messageTimestamp: { low: 1760000001 }, status: 4 });
  assert.equal(m.minha, true); assert.equal(m.status, 3); assert.equal(m.quando, 1760000001);
});

test('telefone: contato novo (@lid) usa o número que o WhatsApp mandou à parte', () => {
  assert.equal(telefoneDoRemetente({ remoteJid: '5511999990000@s.whatsapp.net' }), '5511999990000');
  assert.equal(telefoneDoRemetente({ remoteJid: '128625865191513@lid', remoteJidAlt: '5511964623668@s.whatsapp.net' }), '5511964623668');
  assert.equal(telefoneDoRemetente({ remoteJid: '128625865191513@lid' }), '128625865191513');
});

// ------------------------------------------------------------------ o gerente

function gerenteFalso(respostas) {
  const eventos = [];
  const sessoes = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async () => {
    const r = respostas.shift();
    if (r === 'rede') throw new Error('sem rede');
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.corpo };
  };
  const g = criarGerente({
    site: 'https://x.test', segredo: 's'.repeat(20), dados: '/tmp/x', aviso: (...a) => eventos.push(a.join(' ')),
    fabricaSessao: ({ uid, chave }) => {
      const s = { uid, chave, paradas: [], rodar: () => new Promise(() => {}), parar: async (o = {}) => { s.paradas.push(o); } };
      sessoes.push(s);
      return s;
    },
  });
  return { g, sessoes, eventos, restaurar: () => { globalThis.fetch = antes; } };
}

test('gerente: liga quem entrou na lista e não repete', async () => {
  const t = gerenteFalso([{ corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }] } }, { corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }] } }]);
  await t.g.sincronizar(); await t.g.sincronizar();
  assert.equal(t.sessoes.length, 1); assert.equal(t.g.total(), 1);
  t.restaurar();
});

test('gerente: sem resposta do LeadSage, ninguém é desligado', async () => {
  const t = gerenteFalso([{ corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }] } }, 'rede', { ok: false, status: 503, corpo: {} }]);
  await t.g.sincronizar(); await t.g.sincronizar(); await t.g.sincronizar();
  assert.equal(t.g.total(), 1); assert.deepEqual(t.sessoes[0].paradas, []);
  t.restaurar();
});

test('gerente: sumir da lista (falha do banco) NÃO desconecta o WhatsApp, só para de atender aqui', async () => {
  const t = gerenteFalso([{ corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }, { uid: 'u2', chave: 'k2' }] } }, { corpo: { sessoes: [{ uid: 'u2', chave: 'k2' }] } }]);
  await t.g.sincronizar(); await t.g.sincronizar();
  assert.equal(t.g.total(), 1);
  assert.deepEqual(t.sessoes[0].paradas, [{}]);      // parou de atender, sem sair do WhatsApp
  assert.deepEqual(t.sessoes[1].paradas, []);
  t.restaurar();
});

test('gerente: só quem pediu para desligar é desconectado, e o LeadSage é avisado', async () => {
  const t = gerenteFalso([{ corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }, { uid: 'u2', chave: 'k2' }] } },
    { corpo: { sessoes: [{ uid: 'u2', chave: 'k2' }], desligar: ['u1'] } }, { corpo: { ok: true } }]);
  await t.g.sincronizar(); await t.g.sincronizar();
  assert.equal(t.g.total(), 1);
  assert.deepEqual(t.sessoes[0].paradas, [{ sair: true }]);
  assert.deepEqual(t.sessoes[1].paradas, []);
  t.restaurar();
});

test('gerente: quem pediu para desligar sem sessão ativa (reinício) é desconectado pela sessão guardada', async () => {
  const antes = globalThis.fetch;
  const chamadas = [];
  globalThis.fetch = async (url) => { chamadas.push(String(url)); return { ok: true, status: 200, json: async () => ({ sessoes: [], desligar: ['u9'] }) }; };
  const desconectados = [];
  const g = criarGerente({ site: 'https://x.test', segredo: 's'.repeat(20), dados: '/tmp/x', aviso: () => {}, desconectar: async (u) => desconectados.push(u), fabricaSessao: () => ({}) });
  await g.sincronizar();
  globalThis.fetch = antes;
  assert.deepEqual(desconectados, ['u9']);
  assert.ok(chamadas.some((c) => c.endsWith('/api/worker/desligadas/u9')));
});

test('gerente: chave nova recomeça a sessão sem desconectar o WhatsApp', async () => {
  const t = gerenteFalso([{ corpo: { sessoes: [{ uid: 'u1', chave: 'k1' }] } }, { corpo: { sessoes: [{ uid: 'u1', chave: 'k9' }] } }]);
  await t.g.sincronizar(); await t.g.sincronizar();
  assert.equal(t.sessoes.length, 2); assert.deepEqual(t.sessoes[0].paradas, [{}]);
  assert.equal(t.g.ativas.get('u1').chave, 'k9');
  t.restaurar();
});

// ------------------------------------------------------------------ uma sessão inteira

import { Sessao } from './servidor.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('sessão: conecta, avisa o LeadSage, envia a tarefa e atende pedido de código', async () => {
  const chamadas = [];
  const antes = globalThis.fetch;
  let entregue = false;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const corpo = init?.body ? JSON.parse(init.body) : null;
    chamadas.push([u.split('/api/conector')[1], corpo]);
    const json = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
    if (u.endsWith('/ping')) return json({ ok: true, robo_ativo: true, remoto: false, abrir: [], parear: entregue ? '5514999019705' : '' });
    if (u.endsWith('/tarefas')) {
      const tarefas = entregue ? [] : [{ id: 't1', tipo: 'resposta', contato: '5511911112222', texto: 'Oi!', digitando_ms: 1000, chat_id: '5511911112222@c.us' }];
      entregue = true;
      return json({ tarefas, proxima_em: 1, remoto: false, abrir: [], parear: '5514999019705' });
    }
    return json({ ok: true });
  };
  const enviados = [];
  const ciclos = [];
  const fabrica = async (o) => {
    ciclos.push({ parear: o.parear });
    setTimeout(() => o.aoPronto(ciclos.length === 1 ? '5511900000000' : '5514999019705'), 20);
    return {
      enviar: async (c, t, ms, chat) => { enviados.push([c, t, chat]); return { ok: true }; },
      chats: async () => [], mensagens: async () => [], digitar() {}, parar: async () => {}, sair: async () => { ciclos.sairam = true; },
    };
  };
  const s = new Sessao({ uid: 'u1', chave: 'lsc_x', site: 'https://x.test', dados: mkdtempSync(join(tmpdir(), 'nv-')), aviso: () => {}, fabrica });
  const rodando = s.rodar();
  // espera o que o teste confere acontecer (e não um tempo fixo: com a máquina ocupada 2,5 s não bastava), com limite de 15 s
  const limiteMs = Date.now() + 15000;
  while (Date.now() < limiteMs && !(enviados.length && chamadas.some(([rota]) => rota === '/tarefas/t1/resultado') && ciclos.length >= 1)) {
    await new Promise((r) => setTimeout(r, 50));
  }
  await new Promise((r) => setTimeout(r, 300));   // dá a vez a qualquer pedido de código ainda em curso
  await s.parar();
  await rodando;
  globalThis.fetch = antes;

  assert.deepEqual(enviados[0], ['5511911112222', 'Oi!', '5511911112222@c.us']);
  assert.ok(chamadas.some(([rota, b]) => rota === '/ping' && b.fase === 'pronto' && b.numero === '5511900000000'));
  assert.ok(chamadas.some(([rota]) => rota === '/tarefas/t1/resultado'));
  // pediram o código para outro número com um já conectado: NUNCA derruba o que está conectado
  assert.equal(ciclos.sairam, undefined);
  assert.equal(ciclos.length, 1);
});

// ------------------------------------------------------------------ sessão guardada no banco

import { authRemoto, cifrar, decifrar } from './auth-remoto.mjs';

function bancoFalso(inicial = '') {
  const b = { blob: inicial, puts: 0, deletes: 0, falhaLeitura: false };
  b.buscar = async (url, init = {}) => {
    const ok = (corpo) => ({ ok: true, status: 200, json: async () => corpo });
    if (init.method === 'PUT') { b.blob = JSON.parse(init.body).blob; b.puts++; return ok({ ok: true }); }
    if (init.method === 'DELETE') { b.blob = ''; b.deletes++; return ok({ ok: true }); }
    if (b.falhaLeitura) return { ok: false, status: 503, json: async () => ({}) };
    return ok({ blob: b.blob });
  };
  return b;
}

test('sessão guardada: cifra e decifra, e o texto cifrado não mostra o conteúdo', () => {
  const c = cifrar('credenciais secretas', 'segredo-1234567890123456');
  assert.ok(!c.includes('secretas'));
  assert.equal(decifrar(c, 'segredo-1234567890123456'), 'credenciais secretas');
  assert.throws(() => decifrar(c, 'outro-segredo-1234567890123'));
});

test('sessão guardada: sem nada no banco começa do zero; ao mudar, grava cifrado e volta igual', async () => {
  const b = bancoFalso('');
  const seg = 'segredo-1234567890123456';
  const a1 = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', esperaMs: 10, buscar: b.buscar });
  assert.ok(a1.state.creds.noiseKey);                       // credenciais novas
  a1.state.creds.account = { details: 'x' };                // o WhatsApp confirmou o aparelho
  await a1.state.keys.set({ 'pre-key': { 7: { public: Buffer.from('abc'), private: Buffer.from('def') } } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.puts, 1);
  const a2 = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', esperaMs: 10, buscar: b.buscar });
  const k = (await a2.state.keys.get('pre-key', ['7']))['7'];
  assert.equal(Buffer.from(k.public).toString(), 'abc');
  assert.deepEqual(a2.state.creds.noiseKey.public, a1.state.creds.noiseKey.public);  // a mesma sessão
});

test('sessão guardada: se não consegue LER, não começa uma nova (apagaria a que existe)', async () => {
  const b = bancoFalso('');
  b.falhaLeitura = true;
  await assert.rejects(() => authRemoto({ site: 'https://x.test', segredo: 'segredo-1234567890123456', uid: 'u1', buscar: b.buscar }), /Não consegui ler/);
});

test('sessão guardada: pareamento pela metade não é guardado nem carregado', async () => {
  const b = bancoFalso('');
  const seg = 'segredo-1234567890123456';
  const a = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', esperaMs: 10, buscar: b.buscar });
  a.state.creds.me = { id: '5514999019705@s.whatsapp.net', name: '~' };   // o que o pedido de código deixa
  await a.saveCreds();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(b.puts, 0);
  const velho = bancoFalso(cifrar(JSON.stringify({ creds: { me: { id: 'x' } }, keys: {} }), seg));
  const c = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', buscar: velho.buscar });
  assert.ok(!c.state.creds.me && c.state.creds.noiseKey);   // recomeça do zero
});

test('sessão guardada: depois de apagar, nada ressuscita a sessão', async () => {
  const b = bancoFalso('');
  const a = await authRemoto({ site: 'https://x.test', segredo: 'segredo-1234567890123456', uid: 'u1', esperaMs: 10, buscar: b.buscar });
  a.state.creds.account = { details: 'x' };
  await a.apagar();
  assert.ok(!a.state.creds.account);                       // zerou na memória
  await a.saveCreds();                                      // o Baileys ainda avisa depois do logout
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(b.deletes, 1); assert.equal(b.puts, 0); assert.equal(b.blob, '');
});

test('tráfego: compactado encolhe, e blob antigo (sem compactar) continua legível', () => {
  const seg = 'segredo-1234567890123456';
  const texto = JSON.stringify({ chats: Array.from({ length: 200 }, (_, i) => ({ id: `55119${i}@c.us`, nome: 'Contato de teste', mensagens: ['boa tarde, tudo bem?', 'quero saber o preço'] })) });
  const puro = cifrar(texto, seg);
  const zip = cifrar(texto, seg, true);
  assert.equal(decifrar(zip, seg), texto);
  assert.equal(decifrar(puro, seg), texto);                 // formato antigo
  assert.ok(zip.length < puro.length / 3, `compactado ${zip.length} vs ${puro.length}`);
});

test('tráfego: a sessão só vai ao banco quando mudou de verdade, e vem compactada', async () => {
  const b = bancoFalso('');
  const seg = 'segredo-1234567890123456';
  const a = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', esperaMs: 10, buscar: b.buscar });
  a.state.creds.account = { details: 'x' };
  await a.saveCreds();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.puts, 1);
  await a.saveCreds();                                      // o Baileys avisa sem ter mudado nada
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.puts, 1);
  await a.state.keys.set({ 'pre-key': { 9: { public: Buffer.from('a'), private: Buffer.from('b') } } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.puts, 2);
  const lida = await authRemoto({ site: 'https://x.test', segredo: seg, uid: 'u1', buscar: b.buscar });
  assert.ok((await lida.state.keys.get('pre-key', ['9']))['9']);
});

test('tráfego: várias mudanças seguidas viram uma gravação só; descarregar grava o pendente', async () => {
  const b = bancoFalso('');
  const a = await authRemoto({ site: 'https://x.test', segredo: 'segredo-1234567890123456', uid: 'u1', esperaMs: 200, buscar: b.buscar });
  a.state.creds.account = { details: 'x' };
  for (let i = 0; i < 20; i++) await a.state.keys.set({ 'pre-key': { [i]: { public: Buffer.from('a'), private: Buffer.from('b') } } });
  assert.equal(b.puts, 0);
  await a.descarregar();                                    // o serviço vai parar
  assert.equal(b.puts, 1);
});

// ------------------------------------------------------------------ o historico das conversas sobrevive a reinicios

test('historico: descarregar grava o que estava agendado, sem esperar', async () => {
  const gravados = [];
  const h = criarHistorico('', { esperaMs: 60000, ler: async () => '{"chats":{}}', gravar: async (t) => { gravados.push(t); } });
  await h.carregar();
  h.registrar({ chatId: '5511999990000@c.us', nome: 'Gabriel', mensagem: { id: 'a1', texto: 'oi', minha: false, quando: 100, tipo: 'text', midia: false, status: 0 } });
  assert.equal(gravados.length, 0);
  await h.descarregar();
  assert.equal(gravados.length, 1);
  assert.ok(gravados[0].includes('Gabriel'));
});

import { criarHistorico } from '../conector/leadsage-conector.mjs';
import { guardaRemota } from './auth-remoto.mjs';

test('historico: grava no banco (cifrado) e volta igual depois de um reinício', async () => {
  const b = bancoFalso('');
  const seg = 'segredo-1234567890123456';
  const guarda = guardaRemota({ site: 'https://x.test', segredo: seg, uid: 'u1', buscar: async (url, init = {}) => {
    if (init.method === 'PUT') { b.blob = JSON.parse(init.body).blob; b.puts++; return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => ({ blob: b.blob }) };
  } });
  const h1 = criarHistorico('', { maxMensagens: 40, maxChats: 60, ...guarda });
  await h1.carregar();
  assert.deepEqual(h1.chats(), []);                                   // primeira vez: nada
  h1.registrar({ chatId: '5511999990000@c.us', nome: 'Gabriel', mensagem: { id: 'a1', texto: 'boa tarde', minha: false, quando: 100, tipo: 'text', midia: false, status: 0 } });
  await new Promise((r) => setTimeout(r, 6300));                      // a gravação é adiada em alguns segundos
  assert.equal(b.puts, 1);
  assert.ok(!b.blob.includes('Gabriel'));                             // o banco só vê texto cifrado
  const h2 = criarHistorico('', { ...guarda });                       // o serviço reiniciou
  await h2.carregar();
  assert.equal(h2.chats()[0].nome, 'Gabriel');
  assert.equal(h2.mensagens('5511999990000@c.us')[0].texto, 'boa tarde');
});

const segredoTeste = 'segredo-de-teste-1234567890';
const tokenDe = (uid, exp) => `${uid}.${exp}.${createHmac('sha256', segredoTeste).update(`${uid}.${exp}`).digest('hex')}`;

test('token do chat: vale só com a assinatura certa e dentro do prazo', () => {
  const agora = 1000;
  assert.equal(uidDoToken(tokenDe('u1', 2000), segredoTeste, agora), 'u1');
  assert.equal(uidDoToken(tokenDe('u1', 500), segredoTeste, agora), '');            // vencido
  assert.equal(uidDoToken(tokenDe('u1', 2000).replace('u1', 'u2'), segredoTeste, agora), ''); // outro dono
  assert.equal(uidDoToken('lixo', segredoTeste, agora), '');
});

test('API do chat: lê e envia direto da sessão do dono, e ninguém vê a do outro', async () => {
  const enviadas = [];
  const wa = {
    pronto: true,
    chats: async () => [{ id: '5511999990000@c.us', nome: 'Gabriel' }],
    mensagens: async () => [{ id: 'm1', texto: 'oi' }],
    enviarNoChat: async (id, texto) => { enviadas.push([id, texto]); return { id: 'm2', texto, minha: true }; },
    lida: async () => {},
  };
  const gerente = { total: () => 1, ativas: new Map([['u1', { sessao: { wa } }]]) };
  const servidor = http.createServer(criarApiChat({ gerente, segredo: segredoTeste }));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const exp = Math.floor(Date.now() / 1000) + 600;
  const auth = (uid) => ({ authorization: `Bearer ${tokenDe(uid, exp)}` });
  try {
    assert.equal((await fetch(`${base}/chat`)).status, 401);
    const lista = await (await fetch(`${base}/chat?limite=10`, { headers: auth('u1') })).json();
    assert.equal(lista.chats[0].nome, 'Gabriel');
    const msgs = await (await fetch(`${base}/chat/5511999990000%40c.us/mensagens`, { headers: auth('u1') })).json();
    assert.equal(msgs.mensagens[0].texto, 'oi');
    const env = await (await fetch(`${base}/chat/5511999990000%40c.us/enviar`, { method: 'POST', headers: { ...auth('u1'), 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'olá' }) })).json();
    assert.equal(env.mensagem.texto, 'olá');
    assert.deepEqual(enviadas, [['5511999990000@c.us', 'olá']]);
    assert.equal((await fetch(`${base}/chat`, { headers: auth('u2') })).status, 503); // u2 não tem sessão: nunca vê a de u1
    const pre = await fetch(`${base}/chat`, { method: 'OPTIONS', headers: { origin: 'https://leadsageofc.vercel.app' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://leadsageofc.vercel.app');
  } finally { servidor.close(); }
});

test('lista parcial (banco principal sem cota): liga quem aparece e não para ninguém', async () => {
  const paradas = [];
  const fabricaSessao = ({ uid }) => ({ rodar: () => new Promise(() => {}), parar: async () => { paradas.push(uid); } });
  let resposta = { sessoes: [{ uid: 'a', chave: 'k1' }, { uid: 'b', chave: 'k2' }], desligar: [] };
  const antes = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => resposta });
  try {
    const g = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao });
    await g.sincronizar();
    assert.deepEqual([...g.ativas.keys()].sort(), ['a', 'b']);
    resposta = { sessoes: [{ uid: 'c', chave: 'k3' }], desligar: [], parcial: true };   // só o novo aparece
    await g.sincronizar();
    assert.deepEqual([...g.ativas.keys()].sort(), ['a', 'b', 'c']);                      // a e b continuam
    assert.deepEqual(paradas, []);
    resposta = { sessoes: [{ uid: 'c', chave: 'k3' }], desligar: [] };                   // lista completa: aí sim, quem sumiu para
    await g.sincronizar();
    assert.deepEqual([...g.ativas.keys()], ['c']);
  } finally { globalThis.fetch = antes; }
});

// ---- vários serviços da nuvem: só um atende cada número, e o outro assume quando o primeiro some
function tabelaDeConcessoes() {
  const t = new Map(); // uid -> quem
  const para = (quem) => ({
    quem,
    tomar: async (uid) => { const d = t.get(uid); if (!d || d === quem) { t.set(uid, quem); return true; } return false; },
    liberar: async (uid) => { if (t.get(uid) === quem) t.delete(uid); return true; },
  });
  return { t, para, vencer: (uid) => t.delete(uid) };
}
const fabricaFalsa = (paradas) => ({ uid }) => ({ rodar: () => new Promise(() => {}), parar: async () => { paradas.push(uid); } });
const listaFalsa = (corpo) => { globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => corpo }); };

test('dois serviços: só um liga o número; quando o primeiro some, o segundo assume', async () => {
  const antes = globalThis.fetch;
  listaFalsa({ sessoes: [{ uid: 'u1', chave: 'k1' }], desligar: [] });
  const c = tabelaDeConcessoes();
  const pA = [], pB = [];
  try {
    const A = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao: fabricaFalsa(pA), concessao: c.para('render') });
    const B = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao: fabricaFalsa(pB), concessao: c.para('reserva') });
    await A.sincronizar(); await B.sincronizar();
    assert.equal(A.total(), 1); assert.equal(B.total(), 0);                 // só o primeiro atende
    await B.sincronizar(); assert.equal(B.total(), 0);                       // enquanto o primeiro vive, o segundo espera
    // o primeiro some (hospedagem fora do ar): a concessão vence sem ele renovar
    c.vencer('u1');
    await B.sincronizar();
    assert.equal(B.total(), 1);                                              // o segundo assume sozinho
    // o primeiro volta: percebe que perdeu e para (sem desconectar o número)
    await A.renovar();
    assert.equal(A.total(), 0); assert.deepEqual(pA, ['u1']);
  } finally { globalThis.fetch = antes; }
});

test('serviço desligando devolve a concessão e o outro assume na hora', async () => {
  const antes = globalThis.fetch;
  listaFalsa({ sessoes: [{ uid: 'u1', chave: 'k1' }], desligar: [] });
  const c = tabelaDeConcessoes();
  const pA = [], pB = [];
  try {
    const A = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao: fabricaFalsa(pA), concessao: c.para('render') });
    const B = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao: fabricaFalsa(pB), concessao: c.para('reserva') });
    await A.sincronizar(); await B.sincronizar();
    await A.liberarTodas();                                                  // deploy/desligamento
    assert.equal(A.total(), 0);
    await B.sincronizar();
    assert.equal(B.total(), 1);
  } finally { globalThis.fetch = antes; }
});

test('pedido de desligar: só o serviço que atende (ou consegue a concessão) cuida dele', async () => {
  const antes = globalThis.fetch;
  const avisadas = [];
  globalThis.fetch = async (url) => { if (String(url).includes('/desligadas/')) { avisadas.push(url); return { ok: true, json: async () => ({}) }; } return { ok: true, status: 200, json: async () => ({ sessoes: [], desligar: ['u1'] }) }; };
  const c = tabelaDeConcessoes();
  c.t.set('u1', 'render');
  const desconectados = [];
  try {
    const B = criarGerente({ site: 'https://x.test', segredo: 'x'.repeat(20), dados: '/tmp/x', aviso: () => {}, fabricaSessao: fabricaFalsa([]), concessao: c.para('reserva'), desconectar: async (uid) => { desconectados.push(uid); } });
    await B.sincronizar();
    assert.deepEqual(desconectados, []);                                     // o reserva nao mexe no numero que e do outro
    assert.equal(avisadas.length, 0);
  } finally { globalThis.fetch = antes; }
});

test('envio só vale quando o WhatsApp confirma: confirmou, recusou ou ficou sem resposta', async () => {
  const r = criarRastreadorDeEntrega();
  // confirmou antes de alguém esperar: vale na hora
  r.registrar('A', 2);
  assert.equal(await r.aguardar('A', 50), 2);
  // confirma durante a espera
  const espera = r.aguardar('B', 2000);
  setTimeout(() => r.registrar('B', 3), 20);
  assert.equal(await espera, 3);
  // recusou
  const recusa = r.aguardar('C', 2000);
  setTimeout(() => r.registrar('C', 0), 20);
  assert.equal(await recusa, 0);
  // pendente (1) nao basta: sem confirmacao no prazo, devolve null
  r.registrar('D', 1);
  assert.equal(await r.aguardar('D', 80), null);
  // um status menor nao rebaixa o maior ja visto
  r.registrar('E', 3); r.registrar('E', 2);
  assert.equal(r.nivel('E'), 3);
});

test('sessão: chave revogada fecha o WhatsApp desta sessão (sem socket órfão brigando com a nova: 440 sem fim)', async () => {
  const antes = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const json = (o, status = 200) => ({ ok: status === 200, status, text: async () => JSON.stringify(o) });
    if (u.endsWith('/ping')) return json({ ok: true, robo_ativo: true, remoto: false, abrir: [], parear: '' });
    if (u.endsWith('/tarefas')) return json({ detail: 'Chave do Conector inválida ou revogada.' }, 401);
    return json({ ok: true });
  };
  let fechou = 0;
  const fabrica = async (o) => {
    setTimeout(() => o.aoPronto('5511900000000'), 10);
    return { enviar: async () => ({ ok: true }), chats: async () => [], mensagens: async () => [], digitar() {}, parar: async () => { fechou++; }, sair: async () => {} };
  };
  const s = new Sessao({ uid: 'u2', chave: 'lsc_y', site: 'https://x.test', dados: mkdtempSync(join(tmpdir(), 'nv-')), aviso: () => {}, fabrica });
  try {
    await Promise.race([s.rodar(), new Promise((_, rej) => setTimeout(() => rej(new Error('a sessão não saiu do laço')), 8000))]);
  } finally { globalThis.fetch = antes; }
  assert.equal(fechou, 1, 'o WhatsApp da sessão que saiu foi fechado');
  assert.equal(s.parou, true);
});

test('histórico: conversa avisada pelo WhatsApp aparece na lista mesmo sem mensagem carregada; nome do contato troca o número; versão sobe', async () => {
  const h = criarHistorico('', { maxMensagens: 25, maxChats: 120 });
  assert.equal(h.versao(), 0);
  h.registrarChat({ chatId: '5514990000001@c.us', nome: '', quando: 1700000100, naoLidas: 2 });      // só o número
  h.registrarChat({ chatId: '5514990000002@c.us', nome: 'Padaria Estrela', quando: 1700000200 });
  h.registrarChat({ chatId: 'status@broadcast', nome: 'x', quando: 1 });                              // status e canais não são conversas
  h.registrarChat({ chatId: '123@newsletter', nome: 'x', quando: 1 });
  assert.equal(h.total(), 2);
  assert.deepEqual(h.chats(10).map((c) => c.nome), ['Padaria Estrela', '5514990000001']);            // mais recente primeiro
  h.nomear('5514990000001@c.us', 'Doceria Aurora');                                                    // o contato trouxe o nome
  h.nomear('5514990000002@c.us', 'Outro Nome');                                                        // não troca o nome que a conversa já tinha
  assert.deepEqual(h.chats(10).map((c) => c.nome).sort(), ['Doceria Aurora', 'Padaria Estrela']);
  const antes = h.versao();
  h.registrar({ chatId: '5514990000001@c.us', nome: 'Doceria Aurora', mensagem: { id: 'm1', texto: 'oi', minha: false, quando: 1700000300, tipo: 'text' } });
  assert.ok(h.versao() > antes);
  assert.equal(h.chats(10)[0].ultima.texto, 'oi');
});

// ------------------------------------------------------------------ o robô entende áudio

test('áudio: lê duração, tamanho e tipo; respeita os limites; marca o texto com 🎤', () => {
  const ptt = { audioMessage: { ptt: true, seconds: 42, fileLength: { low: 90000 }, mimetype: 'audio/ogg; codecs=opus' } };
  assert.deepEqual(infoDoAudio(ptt), { ptt: true, segundos: 42, bytes: 90000, mimetype: 'audio/ogg; codecs=opus' });
  assert.deepEqual(infoDoAudio({ ephemeralMessage: { message: ptt } }).segundos, 42);          // dentro de mensagem temporária
  assert.equal(infoDoAudio({ conversation: 'oi' }), null);
  assert.equal(podeTranscrever(infoDoAudio(ptt)), true);
  assert.equal(podeTranscrever({ ptt: true, segundos: LIMITE_AUDIO.segundos + 1, bytes: 1000, mimetype: 'audio/ogg' }), false);   // áudio de mais de 4 min
  assert.equal(podeTranscrever({ ptt: true, segundos: 30, bytes: LIMITE_AUDIO.bytes + 1, mimetype: 'audio/ogg' }), false);        // pesado demais para a função
  assert.equal(podeTranscrever({ ptt: true, segundos: 30, bytes: 0, mimetype: 'audio/ogg' }), true);                            // tamanho desconhecido: tenta
  assert.equal(podeTranscrever(null), false);
  assert.equal(textoDeAudio('  oi, pode mandar sim  '), '🎤 oi, pode mandar sim');
  assert.equal(textoDeAudio(''), '');
  assert.equal(textoDeAudio(null), '');
});

test('áudio: a transcrição aparece na conversa guardada (aba WhatsApp) e na última mensagem', () => {
  const h = criarHistorico('', { maxMensagens: 25, maxChats: 60 });
  const chatId = '5514990000001@c.us';
  h.registrar({ chatId, nome: 'Marcelly', mensagem: { id: 'a1', texto: '[áudio]', minha: false, quando: 100, tipo: 'ptt', midia: true, status: 0 } });
  const antes = h.versao();
  assert.equal(h.atualizarTexto(chatId, 'a1', '🎤 pode mandar o link que eu mostro para a doutora'), true);
  assert.equal(h.chats(5)[0].ultima.texto, '🎤 pode mandar o link que eu mostro para a doutora');
  assert.equal(h.mensagens(chatId, 5)[0].texto, '🎤 pode mandar o link que eu mostro para a doutora');
  assert.ok(h.versao() > antes);                                                                // o espelho para o servidor é refeito
  assert.equal(h.atualizarTexto(chatId, 'nao-existe', 'x'), false);
  assert.equal(h.atualizarTexto('outro@c.us', 'a1', 'x'), false);
  assert.equal(h.atualizarTexto(chatId, 'a1', ''), false);                                      // sem texto não apaga o que existe
});

test('áudio: o cliente do LeadSage manda os bytes puros e devolve só o texto (vazio se falhar)', async () => {
  const recebidos = [];
  const srv = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => {
      recebidos.push({ url: req.url, tipo: req.headers['content-type'], chave: req.headers['x-conector-key'], corpo: Buffer.concat(partes) });
      if (req.headers['x-conector-key'] === 'ruim') { res.statusCode = 503; res.end('{"detail":"sem motor"}'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ texto: '  oi, tudo bem?  ', motor: 'groq' }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const site = `http://127.0.0.1:${srv.address().port}`;
  try {
    const audio = Buffer.from([1, 2, 3, 4, 5]);
    assert.equal(await clienteLeadsage({ site, chave: 'lsc_boa' }).transcrever(audio, 'audio/ogg; codecs=opus'), 'oi, tudo bem?');
    assert.equal(recebidos[0].url, '/api/conector/audio');
    assert.equal(recebidos[0].tipo, 'audio/ogg; codecs=opus');
    assert.equal(recebidos[0].chave, 'lsc_boa');
    assert.deepEqual([...recebidos[0].corpo], [1, 2, 3, 4, 5]);
    assert.equal(await clienteLeadsage({ site, chave: 'ruim' }).transcrever(audio), '');                       // o servidor recusou: sem texto, sem erro
    assert.equal(await clienteLeadsage({ site: 'http://127.0.0.1:1', chave: 'x' }).transcrever(audio), '');     // sem rede: idem
  } finally { srv.close(); }
});

// ------------------------------------------------------------------ vários serviços: cada um diz o seu endereço
import { enderecoPublico, criarConcessao } from './servidor.mjs';

test('endereço público: cada hospedagem informa o seu; sem https nada é enviado', () => {
  assert.equal(enderecoPublico({ PUBLIC_URL: 'https://meu.exemplo.com/' }), 'https://meu.exemplo.com');
  assert.equal(enderecoPublico({ RENDER_EXTERNAL_URL: 'https://leadsage-nuvem.onrender.com' }), 'https://leadsage-nuvem.onrender.com');
  assert.equal(enderecoPublico({ SPACE_HOST: 'usuario-reserva.hf.space' }), 'https://usuario-reserva.hf.space');
  assert.equal(enderecoPublico({ PUBLIC_URL: 'http://inseguro.com' }), '');
  assert.equal(enderecoPublico({}), '');
});

test('a concessão leva o endereço do serviço para o LeadSage', async () => {
  const corpos = [];
  const srv = http.createServer((req, res) => {
    const p = []; req.on('data', (c) => p.push(c));
    req.on('end', () => { corpos.push({ url: req.url, corpo: JSON.parse(Buffer.concat(p).toString()), seg: req.headers['x-worker-secret'] }); res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  try {
    const c = criarConcessao({ site: `http://127.0.0.1:${srv.address().port}`, segredo: 'segredo-bem-longo-123', quem: 'hf-1', url: 'https://usuario-reserva.hf.space' });
    assert.equal(await c.tomar('uid1'), true);
    assert.deepEqual(corpos[0].corpo, { quem: 'hf-1', ttl_s: 120, url: 'https://usuario-reserva.hf.space' });
    assert.equal(corpos[0].url, '/api/worker/lease/uid1');
    assert.equal(corpos[0].seg, 'segredo-bem-longo-123');
  } finally { srv.close(); }
});

// ------------------------------------------------------------------ o número existe no WhatsApp?

import { conferirNumero, iniciarBaileys } from './adaptador-baileys.mjs';
import { VERSAO_NUVEM } from './servidor.mjs';

/** O WhatsApp de mentira: `respostas` são as listas devolvidas a cada consulta (função = lança erro). */
const sockQueResponde = (...respostas) => {
  const s = { user: { id: '5514999019705:12@s.whatsapp.net' }, consultas: [], executeUSyncQuery: async (q) => {
    s.consultas.push(q.users.map((u) => u.phone));
    const r = respostas[Math.min(s.consultas.length, respostas.length) - 1];
    if (typeof r === 'function') return r();
    return r && { list: r.map(([n, contact]) => ({ id: `${n}@s.whatsapp.net`, contact })) };
  } };
  return s;
};
const NOS = ['5514999019705', true];
const rapido = { dorme: async () => {}, prazoMs: 50 };

test('número: existe com o 9 ou só sem o 9, e a mensagem vai para o endereço que o WhatsApp devolveu', async () => {
  assert.deepEqual(await conferirNumero(sockQueResponde([['5514998003784', true], NOS]), '5514998003784', rapido), { jid: '5514998003784@s.whatsapp.net' });
  const s = sockQueResponde([['5581998003784', false], ['558198003784', true], NOS]);
  assert.deepEqual(await conferirNumero(s, '5581998003784', rapido), { jid: '558198003784@s.whatsapp.net' });
  assert.deepEqual(s.consultas[0], ['+5581998003784', '+558198003784', '+5514999019705']);
});

test('número: "não tem WhatsApp" só quando o WhatsApp respondeu e o nosso número confirma que a consulta vale', async () => {
  const s = sockQueResponde([['551432221100', false], NOS]);
  assert.deepEqual(await conferirNumero(s, '551432221100', rapido), { nao: true });
  assert.equal(s.consultas.length, 1);
});

test('número: lista vazia, erro, demora ou consulta que nega até o nosso número é "não sei", nunca "não tem"', async () => {
  for (const r of [[], undefined, () => { throw new Error('rate-overlimit'); }, () => new Promise(() => {}), [['5514998003784', false], ['5514999019705', false]], [['5514998003784', false]]]) {
    const s = sockQueResponde(r);
    assert.deepEqual(await conferirNumero(s, '5514998003784', rapido), { incerto: true });
    assert.equal(s.consultas.length, 3);
  }
});

test('número: sem resposta na primeira consulta, a segunda resolve', async () => {
  assert.deepEqual(await conferirNumero(sockQueResponde([], [['5514998003784', true], NOS]), '5514998003784', rapido), { jid: '5514998003784@s.whatsapp.net' });
});

test('versão da nuvem cabe no aviso ao LeadSage e não parece um Conector antigo', () => {
  assert.match(VERSAO_NUVEM, /^\d+\.\d+\.\d+\.\d+$/);
  assert.ok(VERSAO_NUVEM.length <= 20);
});

// ------------------------------------------------------------------ a conversa inteira: a sua fala e a do cliente, juntas

import { ehIlegivel, ILEGIVEL } from './adaptador-baileys.mjs';
import { entregarMensagem } from '../conector/leadsage-conector.mjs';

const LID = '128625865191513@lid', FONE = '5511964623668@c.us';
const fala = (id, texto, minha, quando, extra = {}) => ({ id, texto, minha, quando, tipo: 'text', status: 1, ...extra });

test('conversa partida em duas (telefone e id interno) vira uma só, em ordem e sem repetir', () => {
  const h = criarHistorico('');
  h.registrar({ chatId: FONE, mensagem: fala('a', 'Oi, posso te mostrar uma ideia?', true, 100) });
  h.registrar({ chatId: LID, nome: 'Luiz', mensagem: fala('b', 'Pode sim', false, 200) });
  assert.equal(h.chats().length, 2, 'era assim que a fala do cliente sumia');
  assert.equal(h.unir(LID, FONE), true);
  assert.equal(h.unir(LID, FONE), false, 'juntar de novo não muda nada (nem gasta tráfego)');
  const [c] = h.chats();
  assert.equal(h.chats().length, 1);
  assert.deepEqual([c.id, c.nome, c.telefone, c.naoLidas, c.ultima.texto], [FONE, 'Luiz', '5511964623668', 1, 'Pode sim']);
  h.registrar({ chatId: LID, mensagem: fala('c', 'Quanto custa?', false, 300) });          // as próximas já entram no lugar certo
  for (const id of [FONE, LID]) assert.deepEqual(h.mensagens(id).map((m) => m.id), ['a', 'b', 'c']);
  assert.equal(h.interno(FONE), LID, 'a resposta sai pelo id interno');
});

test('a junção sobrevive a um reinício, e só as falas mais recentes vão para o banco', async () => {
  let banco = '';
  const op = { maxMensagens: 50, maxGravadas: 3, gravar: async (t) => { banco = t; }, ler: async () => banco };
  const h = criarHistorico('', op);
  for (let i = 0; i < 10; i++) h.registrar({ chatId: LID, mensagem: fala(`m${i}`, `t${i}`, false, i + 1) });
  h.unir(LID, FONE);
  assert.equal(h.mensagens(FONE).length, 10);
  await h.descarregar();
  const h2 = criarHistorico('', op); await h2.carregar();
  assert.deepEqual(h2.mensagens(LID).map((m) => m.id), ['m7', 'm8', 'm9']);
});

test('mensagem que chegou ilegível é trocada pela legível, na tela e para o robô', async () => {
  const cifrada = { key: { id: 'x', remoteJid: LID }, messageStubType: 2 };
  assert.equal(ehIlegivel(cifrada), true);
  assert.equal(ehIlegivel({ ...cifrada, message: { conversation: 'oi' } }), false);
  const h = criarHistorico('');
  h.registrar({ chatId: FONE, mensagem: fala('x', ILEGIVEL, false, 10, { ilegivel: true }) });
  h.registrar({ chatId: FONE, mensagem: fala('x', 'Tenho interesse', false, 10) });
  h.registrar({ chatId: FONE, mensagem: fala('x', ILEGIVEL, false, 10, { ilegivel: true }) });
  assert.deepEqual(h.mensagens(FONE).map((m) => m.texto), ['Tenho interesse']);
  assert.equal(h.chats()[0].naoLidas, 1);
  const idos = [], vistos = new Set(), ls = { mensagem: async (p) => { idos.push(p.texto); return { ok: true, dados: {} }; } };
  const m = { id: 'x', de: '5511964623668', texto: '', tipo: 'unknown', momento: 10 };
  assert.equal(await entregarMensagem(ls, m, 0, vistos, () => {}, null, { adiar: true }), false);
  assert.equal(await entregarMensagem(ls, { ...m, texto: 'Tenho interesse' }, 0, vistos, () => {}, null, { adiar: true }), true);
  assert.deepEqual(idos, ['Tenho interesse']);
});

test('menus, botões e respostas a eles aparecem com o texto; reação não vira balão vazio', () => {
  assert.equal(lerConteudo({ buttonsResponseMessage: { selectedDisplayText: 'Falar com vendas' } }).texto, 'Falar com vendas');
  assert.equal(lerConteudo({ interactiveMessage: { header: { title: 'Olá' }, body: { text: 'Escolha uma opção' } } }).texto, 'Olá\nEscolha uma opção');
  assert.equal(lerConteudo({ listMessage: { title: 'Menu', description: '1 Agendar' } }).texto, 'Menu\n1 Agendar');
  const h = criarHistorico('');
  h.registrar({ chatId: FONE, mensagem: fala('r', lerConteudo({ reactionMessage: { text: '👍' } }).texto, false, 1) });
  assert.equal(h.mensagens(FONE).length, 0);
});

test('adaptador: resposta pelo id interno entra na conversa do telefone, chega ao robô e a volta sai pelo id interno', async () => {
  const { EventEmitter } = await import('node:events');
  const ev = new EventEmitter(), enviados = [], recebidas = [];
  let n = 0;
  const sock = {
    ev, user: { id: '5511900000000:3@s.whatsapp.net' }, end() {}, sendPresenceUpdate: async () => {},
    signalRepository: { lidMapping: { getPNForLID: async (l) => (l === '777@lid' ? '5519988887777:0@s.whatsapp.net' : null) } },
    sendMessage: async (jid, c) => { const id = `E${++n}`; enviados.push([jid, c.text]); setTimeout(() => ev.emit('messages.update', [{ key: { id, remoteJid: jid, fromMe: true }, update: { status: 2 } }]), 5); return { key: { id, remoteJid: jid, fromMe: true }, messageTimestamp: Math.floor(Date.now() / 1000) }; },
  };
  const historico = criarHistorico('');
  historico.registrar({ chatId: '777@lid', mensagem: fala('velha', 'resposta antiga', false, 5) });
  const wa = await iniciarBaileys({ dir: '.', historico, criarSocket: () => sock, auth: { state: { creds: { registered: true } }, saveCreds() {}, descarregar: async () => {} },
    aoQr() {}, aoCodigo() {}, aoPronto() {}, aoCair() {}, aoReceber: (m) => recebidas.push(m) });
  ev.emit('connection.update', { connection: 'open' });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(historico.mensagens('5519988887777@c.us').map((m) => m.id), ['velha'], 'conversa antiga partida é juntada ao conectar');
  const ts = Math.floor(Date.now() / 1000);
  await wa.enviarNoChat(FONE, 'Oi! Posso te mostrar?');
  ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: 'R1', remoteJid: LID, remoteJidAlt: '5511964623668@s.whatsapp.net' }, messageStubType: 2, messageTimestamp: ts }] });
  assert.equal(recebidas.length, 0);
  ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: 'R1', remoteJid: LID, remoteJidAlt: '5511964623668@s.whatsapp.net' }, message: { conversation: 'Pode!' }, messageTimestamp: ts }] });
  ev.emit('messages.upsert', { type: 'append', messages: [{ key: { id: 'R2', remoteJid: LID }, message: { conversation: 'Chegou no reinício' }, messageTimestamp: ts + 1 }, { key: { id: 'R3', remoteJid: LID }, message: { conversation: 'antiga' }, messageTimestamp: ts - 7200 }] });
  assert.deepEqual(recebidas.map((m) => m.id), ['R1', 'R2']);
  assert.equal(recebidas[0].de, '5511964623668');
  await wa.enviarNoChat(FONE, 'Segue');
  assert.deepEqual(enviados.map((e) => e[0]), ['5511964623668@s.whatsapp.net', LID]);
  assert.deepEqual((await wa.mensagens(FONE)).map((m) => m.texto).sort(), ['Chegou no reinício', 'Oi! Posso te mostrar?', 'Pode!', 'Segue', 'antiga'].sort());
  ev.emit('message-receipt.update', [{ key: { id: 'E2', remoteJid: LID, fromMe: true }, receipt: { readTimestamp: 1 } }]);
  assert.equal((await wa.mensagens(LID)).find((m) => m.id === 'E2').status, 3, 'tique azul');
  assert.equal(recebidas[1].de, '5511964623668', 'sem o telefone na mensagem, usa o que já se sabe');
  await wa.parar();
});
