#!/usr/bin/env node
/**
 * LeadSage Conector: o WhatsApp do seu computador conversando com o robô do LeadSage.
 *
 * Tudo em um programa só: abre o WhatsApp Web no Edge/Chrome que você já tem,
 * mostra o QR code numa página local, e depois só fica atendendo.
 *
 *   WhatsApp Web (este computador)  <-->  este Conector  <-->  LeadSage (nuvem)
 *
 * Quem liga para quem: o Conector pergunta ao LeadSage o que enviar e avisa quando
 * um lead responde. O LeadSage nunca precisa alcançar o seu computador, e nenhuma
 * porta é aberta no seu roteador.
 *
 * ATENÇÃO: é o WhatsApp Web automatizado, não a API oficial. O WhatsApp pode
 * restringir o número. Use um número secundário e não aumente o ritmo de envio.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync, rmSync, renameSync } from 'node:fs';
import { exec, execFile } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const VERSAO = '3.0.12';

// O WhatsApp Web muda de tempos em tempos e a biblioteca quebra no envio com erros como
// "Data passed to getter must include an id property (it's how we memoize) but got undefined".
// 1) o envio normal não pede o "visto" (era isso que quebrava); 2) se ainda assim falhar, a conversa é aberta e a mensagem enviada pela própria página.
export const ERRO_DE_PAGINA = /Data passed to getter|id property|memoize|Evaluation failed|Execution context was destroyed|detached Frame|is not a function|Cannot read prop/i;

export async function enviarTextoSeguro(client, chatId, texto) {
  try {
    return await client.sendMessage(chatId, texto, { sendSeen: false });
  } catch (e) {
    if (!ERRO_DE_PAGINA.test(String(e?.message || e))) throw e;
    const ok = await client.pupPage.evaluate(async (id, t) => {
      const wid = window.require('WAWebWidFactory').createWid(id);
      let chat = null;
      try { chat = window.require('WAWebCollections').Chat.get(wid); } catch (_) { /* tenta achar/criar */ }
      if (!chat) {
        const m = window.require('WAWebFindChatAction');
        const r = await (m.findOrCreateLatestChat ? m.findOrCreateLatestChat(wid) : m.findChat(wid));
        chat = r && (r.chat || r);
      }
      if (!chat) throw new Error('conversa não encontrada nesta versão do WhatsApp Web');
      await window.WWebJS.sendMessage(chat, t, { sendSeen: false });
      return true;
    }, chatId, texto);
    if (!ok) throw e;
    return { id: { _serialized: `local_${Date.now()}` } };
  }
}
const PORTA = 2790;           // a primeira porta; se estiver ocupada (outro Conector aberto), tenta as seguintes
const PORTAS_EXTRAS = 9;

// A biblioteca do WhatsApp (whatsapp-web.js) precisa acompanhar o WhatsApp Web. Em 2026-07 o WhatsApp Web trocou `_serialized` por `$1` nos
// identificadores e a versão 1.34.7 passou a falhar em TODO envio ("Data passed to getter must include an id property...").
// A 1.34.8 corrige. O instalador só roda `npm install` na primeira vez, então quem já tinha instalado ficava para sempre na versão quebrada:
// o próprio Conector confere e atualiza a biblioteca ao abrir.
export const BIBLIOTECA_MINIMA = '1.34.8';

export function versaoDaBiblioteca(pasta = AQUI) {
  try { return String(JSON.parse(readFileSync(join(pasta, 'node_modules', 'whatsapp-web.js', 'package.json'), 'utf8')).version || ''); } catch { return ''; }
}

export function versaoMenor(a, b) {
  const n = (v) => String(v || '0').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

export async function garantirBiblioteca({ pasta = AQUI, executar = null, aviso = (...a) => console.log(...a) } = {}) {
  const atual = versaoDaBiblioteca(pasta);
  if (atual && !versaoMenor(atual, BIBLIOTECA_MINIMA)) return { atualizou: false, versao: atual };
  aviso(`A biblioteca do WhatsApp (${atual || 'não instalada'}) está desatualizada e não envia mensagens. Atualizando para ${BIBLIOTECA_MINIMA} ou mais (cerca de 1 minuto)...`);
  const rodar = executar || ((cmd) => new Promise((ok, erro) => {
    exec(cmd, { cwd: pasta, windowsHide: true, timeout: 5 * 60_000, env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true' } }, (e, out, err) => (e ? erro(new Error(String(err || e.message).slice(-300))) : ok(out)));
  }));
  try {
    await rodar(`npm install whatsapp-web.js@^${BIBLIOTECA_MINIMA} --omit=dev --no-audit --no-fund`);
    const nova = versaoDaBiblioteca(pasta);
    aviso(`Biblioteca atualizada para ${nova || BIBLIOTECA_MINIMA}.`);
    return { atualizou: true, versao: nova };
  } catch (e) {
    aviso(`Não consegui atualizar a biblioteca do WhatsApp sozinho (${e.message}). Abra o Prompt de Comando na pasta do Conector e rode: npm install whatsapp-web.js@latest`);
    return { atualizou: false, versao: atual, erro: e.message };
  }
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);

// ------------------------------------------------------------- configuração

const CHAVE_RE = /^lsc_[A-Za-z0-9_-]{30,60}$/;

export async function lerConfig(arquivo = join(AQUI, 'config.json'), env = process.env) {
  let c = {};
  try { c = JSON.parse(await readFile(arquivo, 'utf8')); } catch { /* ainda não existe */ }
  return {
    arquivo,
    chave: String(env.LEADSAGE_KEY || c.chave || '').trim(),
    site: String(env.LEADSAGE_URL || c.site || 'https://leadsageofc.vercel.app').replace(/\/+$/, ''),
  };
}

export async function gravarConfig(cfg) {
  await writeFile(cfg.arquivo, JSON.stringify({ chave: cfg.chave, site: cfg.site }), 'utf8');
}

export const chaveValida = (k) => CHAVE_RE.test(String(k || '').trim());

// ------------------------------------------------------------------ LeadSage

async function http_(url, { metodo = 'GET', cabecalhos = {}, corpo, tempoMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), tempoMs);
  try {
    const r = await fetch(url, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...cabecalhos },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    const texto = await r.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = { bruto: texto }; }
    return { ok: r.ok, status: r.status, dados };
  } catch (e) {
    return { ok: false, status: 0, dados: { erro: String(e.message || e) } };
  } finally {
    clearTimeout(t);
  }
}

export function clienteLeadsage({ site, chave }) {
  const h = { 'x-conector-key': chave };
  const base = `${site}/api/conector`;
  return {
    ping: (numero, status, extra = {}) => http_(`${base}/ping`, { metodo: 'POST', cabecalhos: h, corpo: { numero: numero || '', status: status || '', versao: VERSAO, lib: versaoDaBiblioteca(), ...extra } }),
    espelho: (corpo) => http_(`${base}/espelho`, { metodo: 'POST', cabecalhos: h, corpo, tempoMs: 30000 }),
    tarefas: () => http_(`${base}/tarefas`, { cabecalhos: h }),
    resultado: (id, ok, erro = '') => http_(`${base}/tarefas/${encodeURIComponent(id)}/resultado`, { metodo: 'POST', cabecalhos: h, corpo: { ok, erro } }),
    mensagem: (m) => http_(`${base}/mensagem`, { metodo: 'POST', cabecalhos: h, corpo: m, tempoMs: 60000 }),
    // o dono escreveu direto no celular: o robô pausa nessa conversa
    humano: (m) => http_(`${base}/humano`, { metodo: 'POST', cabecalhos: h, corpo: m, tempoMs: 30000 }),
    reprocessar: (contato = '') => http_(`${base}/reprocessar`, { metodo: 'POST', cabecalhos: h, corpo: { contato }, tempoMs: 60000 }),
    /** O texto falado de um áudio (o LeadSage transcreve de graça). '' quando não deu para ouvir ou não havia fala. */
    transcrever: async (audio, mimetype = 'audio/ogg') => {
      try {
        const r = await fetch(`${base}/audio`, { method: 'POST', headers: { ...h, 'content-type': String(mimetype || 'audio/ogg') }, body: audio, signal: AbortSignal.timeout(50000) });
        if (!r.ok) return '';
        const d = await r.json().catch(() => null);
        return String(d?.texto || '').trim();
      } catch { return ''; }
    },
  };
}

// ------------------------------------------------------------------ regras

/** Atraso humano antes de enviar: o do LeadSage mais um pouco de variação. */
export function atrasoHumano(digitandoMs, aleatorio = Math.random) {
  return Math.round(Math.max(800, Number(digitandoMs) || 0) * (0.8 + aleatorio() * 0.5));
}

const ROTULO_MIDIA = { image: '[imagem]', video: '[vídeo]', audio: '[áudio]', ptt: '[áudio]', document: '[documento]', sticker: '[figurinha]', location: '[localização]', vcard: '[contato]' };

/**
 * Uma mensagem recebida vira o que o LeadSage espera, ou nada.
 * `m` tem o formato de um adaptador: { id, de (dígitos), nome, texto, tipo, grupo, minha, momento }.
 */
export function paraLeadsage(m, inicioS = 0) {
  if (!m || m.grupo || m.minha) return null;
  if (!/^\d{10,15}$/.test(String(m.de || ''))) return null;
  if (inicioS && Number(m.momento) && Number(m.momento) < inicioS - 10) return null; // histórico antigo
  const texto = String(m.texto || '').trim() || ROTULO_MIDIA[m.tipo] || '';
  if (!texto) return null;
  // o que já foi dito neste chat no WhatsApp (a oferta da prévia, por exemplo): sem isso, um "pode" do lead não tem a que responder
  const contexto = (Array.isArray(m.contexto) ? m.contexto : [])
    .filter((x) => x && String(x.texto || '').trim() && String(x.id) !== String(m.id))
    .slice(-12)
    .map((x) => ({ id: String(x.id), texto: String(x.texto).slice(0, 600), minha: Boolean(x.minha), quando: Number(x.quando) || 0 }));
  return { id: String(m.id), contato: m.de, nome: String(m.nome || ''), texto, momento: Number(m.momento) || 0, ...(contexto.length ? { contexto } : {}) };
}

// ------------------------------------------------------- ciclo: o que enviar

/**
 * Quanto esperar antes de perguntar de novo, sem nunca perguntar mais depressa do que isto. O servidor sugere o ritmo (`proxima_em`),
 * mas um servidor antigo ainda sugere 4 s/45 s, e cada pergunta custa CPU numa hospedagem gratuita (a Vercel bloqueou a conta por isso):
 * conversa em andamento (sugestão curta) nunca abaixo de 10 s, e sem movimento nunca abaixo de 90 s. Resposta de robô sai logo
 * mesmo assim, porque quem acabou de responder já pergunta de novo na hora (`proximaSaida = 0`).
 * `proxima_em` de 3 s é o celular olhando a tela: esse ritmo é preservado.
 */
export function intervaloDeConsulta(sugerido) {
  const s = Number(sugerido) || 30;
  if (s <= 3) return s;          // alguém olhando as conversas agora
  if (s < 30) return Math.max(s, 10);
  return Math.max(s, 90);
}

/**
 * Pergunta ao LeadSage o que enviar e envia, com pausa humana.
 * `wa.enviar(telefone, texto, digitandoMs)` devolve { ok, erro }.
 */
export async function enviarPendentes(ls, wa, aviso = log, dorme = dormir) {
  const t = await ls.tarefas();
  if (!t.ok) {
    if (t.status === 401) throw new Error('A chave do Conector foi revogada ou está errada. Gere outra no LeadSage.');
    return { enviadas: 0, proximaEm: intervaloDeConsulta(30) };
  }
  let enviadas = 0;
  for (const tarefa of t.dados.tarefas || []) {
    // respira antes de cada mensagem; resposta a quem acabou de escrever sai logo (o indicador de digitação já deu o tempo)
    await dorme(tarefa.tipo === 'resposta' ? 200 + Math.floor(Math.random() * 500) : 1000 + Math.floor(Math.random() * 2000));
    const r = await wa.enviar(tarefa.contato, tarefa.texto, atrasoHumano(tarefa.digitando_ms), tarefa.chat_id || '', tarefa.midia || null);
    if (r.ok) {
      enviadas++;
      await ls.resultado(tarefa.id, true);
      aviso(`Enviado (${tarefa.tipo}) para ${tarefa.contato}`);
    } else {
      await ls.resultado(tarefa.id, false, String(r.erro || 'falhou').slice(0, 200));
      aviso(`Falhou o envio para ${tarefa.contato}: ${r.erro}`);
    }
  }
  if (t.dados.motivo_sem_frio) aviso(`Abordagem fria em espera: ${t.dados.motivo_sem_frio}`);
  return {
    enviadas, proximaEm: intervaloDeConsulta(Number(t.dados.proxima_em) || 30),
    // o que o celular pediu: olhar, quais conversas, conectar pelo numero
    pedidos: { remoto: Boolean(t.dados.remoto), abrir: t.dados.abrir || [], parear: t.dados.parear || '' },
  };
}

/**
 * O que o próprio sistema (robô, fila, tela) mandou nos últimos minutos. Uma mensagem "minha" que NÃO está aqui foi digitada por
 * uma pessoa no celular: o robô precisa sair da conversa.
 */
export function criarGuardaDeEnvios({ validadeMs = 10 * 60 * 1000, agora = () => Date.now() } = {}) {
  const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const itens = new Map(); // texto normalizado -> quando
  const podar = () => { const t = agora(); for (const [k, v] of itens) if (t - v > validadeMs) itens.delete(k); };
  return {
    registrar(texto) { podar(); const k = norm(texto); if (k) itens.set(k, agora()); },
    nosso(texto) { podar(); return itens.has(norm(texto)); },
  };
}

/** Uma mensagem enviada por PESSOA (digitada no celular): avisa o LeadSage, que pausa o robô nessa conversa. */
export async function entregarMinha(ls, m, guarda, vistos, aviso = log, agora = () => Date.now()) {
  if (!m || m.grupo || !m.para || vistos.has(String(m.id))) return false;
  const idadeS = agora() / 1000 - Number(m.momento || 0);
  if (m.momento && (idadeS > 180 || idadeS < -60)) return false;       // histórico antigo que chega ao conectar não conta
  if (guarda?.nosso(m.texto)) return false;                              // foi o próprio sistema que mandou
  vistos.add(String(m.id));
  if (vistos.size > 1000) vistos.delete(vistos.values().next().value);
  const e = await ls.humano({ contato: m.para, id: String(m.id), texto: String(m.texto || '').slice(0, 2000), momento: Number(m.momento) || 0 });
  if (e.ok) aviso(`Você respondeu ${m.para} pelo celular: o robô pausou nessa conversa.`);
  else if (e.status !== 422) vistos.delete(String(m.id));
  return Boolean(e.ok);
}

/** Entrega ao LeadSage uma mensagem recebida. Devolve true se foi aceita. */
export async function entregarMensagem(ls, m, inicioS, vistos, aviso = log, aoResposta = null, { adiar = false } = {}) {
  if (vistos.has(String(m.id))) return false;
  const payload = paraLeadsage(m, inicioS);
  if (!payload) return false;            // sem marcar como vista: a mesma mensagem pode voltar legível
  vistos.add(String(m.id));
  if (vistos.size > 1000) vistos.delete(vistos.values().next().value);
  const e = await ls.mensagem(adiar ? { ...payload, adiar: true } : payload);
  if (e.ok && e.dados && !adiar) {
    if (aoResposta) aoResposta(e.dados);
    // o LeadSage diz se o robô respondeu; quando fica quieto, a janela mostra o motivo
    if (e.dados.respondeu) aviso(`Robô respondeu a ${m.de}.`);
    else if (e.dados.silencio) aviso(`Robô NÃO respondeu a ${m.de}: ${e.dados.silencio}`);
    else if (e.dados.precisa_humano) aviso(`Robô passou a conversa de ${m.de} para você.`);
  }
  if (!e.ok && e.status !== 422) {
    vistos.delete(String(m.id)); // não perde a mensagem: o WhatsApp não reenvia, então avisa
    aviso(`LeadSage não recebeu a mensagem de ${m.de} (HTTP ${e.status}).`);
    return false;
  }
  return true;
}

// ------------------------------------------------- esperar o lead terminar de escrever

/**
 * Quem escreve "boa tarde", depois "vocês fazem sites?", depois "tem preço?" em três mensagens
 * quer UMA resposta, depois que terminar. O agrupador espera `silencioMs` sem mensagem nova (e no
 * máximo `maxMs` desde a primeira) e então chama `disparar(contato)` uma vez só.
 */
export function criarAgrupador(disparar, { silencioMs = 5000, maxMs = 15000, agora = () => Date.now() } = {}) {
  const itens = new Map(); // contato -> { desde, timer }
  return {
    registrar(contato) {
      const it = itens.get(contato) || { desde: agora() };
      clearTimeout(it.timer);
      const espera = Math.max(0, Math.min(silencioMs, maxMs - (agora() - it.desde)));
      it.timer = setTimeout(() => { itens.delete(contato); Promise.resolve(disparar(contato)).catch(() => {}); }, espera);
      it.timer.unref?.();
      itens.set(contato, it);
    },
    esperando: (contato) => itens.has(contato),
  };
}

// ------------------------------------------------- tentar de novo o que ficou sem resposta

/**
 * A IA às vezes falha ou demora. Antes o lead ficava sem resposta até escrever de novo; agora o
 * Conector pede ao LeadSage para tentar outra vez, algumas vezes, com espera crescente.
 * Devolve true se o robô respondeu em alguma tentativa.
 */
export async function tentarDeNovo(ls, contato, { esperas = [15000, 45000, 120000], dorme = dormir, aviso = log } = {}) {
  for (let i = 0; i < esperas.length; i++) {
    await dorme(esperas[i]);
    const r = await ls.reprocessar(contato);
    if (r.ok && r.dados && r.dados.respondidas > 0) {
      aviso(`Robô respondeu a ${contato} na tentativa ${i + 2}.`);
      return true;
    }
    if (r.ok && r.dados && !r.dados.processadas) return false; // nada pendente: já foi resolvido
  }
  aviso(`Robô não conseguiu responder a ${contato}: responda você.`);
  return false;
}

// ------------------------------------------------- "digitando…" enquanto a IA pensa

/**
 * O indicador "digitando…" do WhatsApp. Começa assim que o lead escreve (depois de uma pausa
 * curta de "leitura"), é renovado a cada poucos segundos e some quando a resposta sai ou quando
 * fica claro que ninguém vai responder. Ao enviar, o tempo que já ficou "digitando" conta como
 * o tempo de digitação: a resposta não espera de novo o que o lead já esperou.
 */
export function criarDigitando(sinalizar, { leituraMs = 1200, renovarMs = 8000, tetoMs = 45000, agora = () => Date.now() } = {}) {
  const ativos = new Map(); // contato -> { desde, renovar, leitura, teto }

  const parar = async (contato) => {
    const a = ativos.get(contato);
    if (!a) return;
    clearTimeout(a.leitura); clearInterval(a.renovar); clearTimeout(a.teto);
    ativos.delete(contato);
    if (a.mostrou) await Promise.resolve(sinalizar(contato, 'stop')).catch(() => {});
  };

  return {
    iniciar(contato) {
      if (!contato || ativos.has(contato)) return;
      const a = { desde: agora(), mostrou: false };
      a.leitura = setTimeout(async () => {
        a.mostrou = true;
        await Promise.resolve(sinalizar(contato, 'typing')).catch(() => {});
        a.renovar = setInterval(() => Promise.resolve(sinalizar(contato, 'typing')).catch(() => {}), renovarMs);
        a.renovar.unref?.();
      }, leituraMs);
      a.teto = setTimeout(() => parar(contato), tetoMs); // nunca fica "digitando" para sempre
      a.leitura.unref?.(); a.teto.unref?.();
      ativos.set(contato, a);
    },
    /** Quanto ainda falta de "digitação" para uma resposta de `digitandoMs` (o já gasto é descontado). */
    restante(contato, digitandoMs) {
      const a = ativos.get(contato);
      if (!a) return Math.min(9000, Math.max(800, digitandoMs || 0));
      return Math.max(400, (digitandoMs || 0) - (agora() - a.desde));
    },
    ativo: (contato) => ativos.has(contato),
    parar,
  };
}

// ------------------------------------------------- histórico próprio (reserva do chat)

/**
 * Guarda no computador as conversas que o Conector viu passar (mensagens recebidas e enviadas).
 *
 * É a reserva do chat: se ler a página do WhatsApp Web falhar (o WhatsApp muda o código dele de
 * tempos em tempos), a lista de conversas e as mensagens saem daqui, em vez de a tela ficar
 * vazia. Só tem o que aconteceu depois que o Conector foi ligado.
 */
export function criarHistorico(arquivo, { maxMensagens = 300, maxGravadas = maxMensagens, maxChats = 300, ler = null, gravar = null, esperaMs = 0 } = {}) {
  let chats = {};
  // o mesmo contato pode chegar com dois endereços (o telefone e o id interno @lid): o id interno aponta para a conversa do telefone.
  // Sem isto a sua fala ficava numa conversa e a resposta do cliente em outra.
  let apelidos = {};
  const oficial = (id) => apelidos[id] || id;
  let pendente = null;
  let versao = 0;   // sobe a cada mudança: quem espelha a lista para o servidor só manda quando ela mudou

  const paraGuardar = () => JSON.stringify({
    chats: maxGravadas < maxMensagens ? Object.fromEntries(Object.entries(chats).map(([id, c]) => [id, { ...c, mensagens: c.mensagens.slice(-maxGravadas) }])) : chats,
    apelidos,
  });
  const gravarAgora = async () => {
    // `gravar`: guarda fora do disco (servidor sem arquivos); sem ele, o arquivo de sempre
    try { if (gravar) await gravar(paraGuardar()); else await writeFile(arquivo, paraGuardar(), 'utf8'); } catch { /* disco cheio ou sem permissão: segue em memória */ }
  };
  const salvar = () => {
    if ((!arquivo && !gravar) || pendente) return;
    // `esperaMs`: quem paga por tráfego (hospedagem grátis) agrupa mais mudanças por gravação
    pendente = setTimeout(() => { pendente = null; gravarAgora(); }, esperaMs || (gravar ? 6000 : 2000));
    pendente.unref?.();
  };

  return {
    /** Grava agora o que estiver pendente (antes de o serviço parar). */
    async descarregar() {
      if (!pendente) return;
      clearTimeout(pendente); pendente = null;
      await gravarAgora();
    },
    async carregar() {
      if (!arquivo && !ler) return;
      try { const d = JSON.parse(ler ? await ler() : await readFile(arquivo, 'utf8')); chats = d.chats || {}; apelidos = d.apelidos || {}; } catch { chats = {}; apelidos = {}; }
    },
    oficial,
    /** O id interno (@lid) que o WhatsApp usa para a conversa deste telefone; '' se não há. */
    interno(chatId) { return Object.keys(apelidos).find((k) => apelidos[k] === chatId) || ''; },
    /** Conversas com id interno que ainda não sabemos de qual telefone são. */
    semTelefone() { return Object.keys(chats).filter((id) => id.endsWith('@lid')); },
    /** `de` (id interno) e `para` (telefone) são a mesma pessoa: junta as duas conversas numa só, sem repetir falas. */
    unir(de, para) {
      if (!de || !para || de === para || apelidos[de] === para || (!chats[de] && !chats[para])) return false;
      const a = chats[de];
      apelidos[de] = para;
      if (a) {
        const b = chats[para] || (chats[para] = { id: para, nome: '', grupo: false, telefone: '', naoLidas: 0, quando: 0, ultima: null, mensagens: [] });
        const vistas = new Set(b.mensagens.map((m) => m.id));
        b.mensagens = [...b.mensagens, ...a.mensagens.filter((m) => !vistas.has(m.id))].sort((x, y) => x.quando - y.quando).slice(-maxMensagens);
        b.telefone = b.telefone || (/^(\d{10,15})@c\.us$/.exec(para) || [])[1] || '';
        const soNumero = (n, id) => !n || /^\d+$/.test(n) || n === id.split('@')[0];
        if (soNumero(b.nome, para)) b.nome = soNumero(a.nome, de) ? b.telefone || para.split('@')[0] : a.nome;
        b.quando = Math.max(a.quando || 0, b.quando || 0);
        const u = b.mensagens[b.mensagens.length - 1];
        if (u) b.ultima = { texto: u.texto, minha: u.minha };
        b.naoLidas = (a.naoLidas || 0) + (b.naoLidas || 0);
        delete chats[de];
      }
      // só guarda o que é de conversa que existe: o WhatsApp conhece milhares de contatos
      const ks = Object.keys(apelidos);
      if (ks.length > 2 * maxChats) for (const k of ks) if (!chats[apelidos[k]]) delete apelidos[k];
      versao++; salvar();
      return true;
    },
    /** Uma conversa que o WhatsApp avisou que existe (lista de conversas, contatos), mesmo sem nenhuma mensagem carregada:
     * ela aparece na lista com o nome e o horário; as mensagens entram quando chegam ou quando a conversa é aberta. */
    registrarChat({ chatId, nome, grupo, quando = 0, naoLidas = 0 }) {
      if (!chatId || chatId === 'status@broadcast' || String(chatId).endsWith('@newsletter') || String(chatId).endsWith('@broadcast')) return;
      chatId = oficial(chatId);
      const c = chats[chatId] || (chats[chatId] = { id: chatId, nome: '', grupo: Boolean(grupo), telefone: '', naoLidas: 0, quando: 0, ultima: null, mensagens: [] });
      c.telefone = c.telefone || (/^(\d{10,15})@c\.us$/.exec(chatId) || [])[1] || '';
      if (nome) c.nome = nome;
      c.nome = c.nome || c.telefone || chatId.split('@')[0];
      if (quando && quando > (c.quando || 0)) c.quando = quando;
      if (Number.isFinite(naoLidas) && naoLidas >= 0 && !c.mensagens.length) c.naoLidas = naoLidas;
      const ids = Object.keys(chats);
      if (ids.length > maxChats) ids.sort((a, b) => chats[a].quando - chats[b].quando).slice(0, ids.length - maxChats).forEach((i) => delete chats[i]);
      versao++; salvar();
    },
    nomear(chatId, nome) {
      chatId = oficial(chatId);
      const c = chats[chatId];
      if (!c || !nome) return;
      // não troca o nome que a própria conversa trouxe; só troca o número pelo nome da pessoa
      if (!c.nome || c.nome === c.telefone || c.nome === chatId.split('@')[0]) { c.nome = nome; versao++; salvar(); }
    },
    /** Troca o texto de uma mensagem já guardada (o áudio ganha a transcrição). */
    atualizarTexto(chatId, id, texto) {
      chatId = oficial(chatId);
      const c = chats[chatId];
      const m = c?.mensagens.find((x) => x.id === id);
      if (!m || !texto) return false;
      m.texto = texto;
      if (c.mensagens[c.mensagens.length - 1]?.id === id) c.ultima = { texto, minha: m.minha };
      versao++; salvar();
      return true;
    },
    /** Os tiques (entregue, lida). Não conta como mudança da lista: não gasta tráfego só por causa disso. */
    atualizarStatus(chatId, id, status) {
      const m = chats[oficial(chatId)]?.mensagens.find((x) => x.id === id);
      if (!m || !m.minha || !(status > (m.status || 0))) return false;
      m.status = status;
      return true;
    },
    versao() { return versao; },
    total() { return Object.keys(chats).length; },
    registrar({ chatId, nome, grupo, mensagem }) {
      if (!chatId || !mensagem || !mensagem.id || !mensagem.texto) return;   // reação, aviso do sistema: não é uma fala
      chatId = oficial(chatId);
      const c = chats[chatId] || (chats[chatId] = { id: chatId, nome: '', grupo: Boolean(grupo), telefone: '', naoLidas: 0, quando: 0, ultima: null, mensagens: [] });
      const repetida = c.mensagens.findIndex((m) => m.id === mensagem.id);
      if (repetida >= 0 && !(c.mensagens[repetida].ilegivel && !mensagem.ilegivel)) return; // o WhatsApp avisa duas vezes
      const chegouAgora = repetida < 0;
      if (!chegouAgora) c.mensagens.splice(repetida, 1);   // tinha chegado sem dar para ler e o WhatsApp mandou de novo: vale a legível
      if (nome && !mensagem.minha) c.nome = nome;
      c.telefone = c.telefone || (/^(\d{10,15})@c\.us$/.exec(chatId) || [])[1] || '';
      c.nome = c.nome || c.telefone || chatId.split('@')[0];
      c.mensagens.push(mensagem);
      c.mensagens.sort((a, b) => a.quando - b.quando);
      if (c.mensagens.length > maxMensagens) c.mensagens.splice(0, c.mensagens.length - maxMensagens);
      const u = c.mensagens[c.mensagens.length - 1];
      if (!mensagem.minha && chegouAgora) c.naoLidas += 1;
      c.quando = u.quando;
      c.ultima = { texto: u.texto, minha: u.minha };
      versao++;
      const ids = Object.keys(chats);
      if (ids.length > maxChats) {
        ids.sort((a, b) => chats[a].quando - chats[b].quando).slice(0, ids.length - maxChats).forEach((i) => delete chats[i]);
      }
      salvar();
    },
    chats(limite = 40) {
      return Object.values(chats)
        .sort((a, b) => b.quando - a.quando)
        .slice(0, limite)
        .map(({ mensagens, ...resumo }) => resumo);
    },
    mensagens(chatId, limite = 60) {
      return (chats[oficial(chatId)]?.mensagens || []).slice(-limite);
    },
    lida(chatId) {
      chatId = oficial(chatId);
      if (chats[chatId]?.naoLidas) { chats[chatId].naoLidas = 0; versao++; salvar(); }
    },
  };
}

// ------------------------------------------------------- o chat (como o WhatsApp Web)

/** Um chat da lista: nome, última mensagem, não lidas, número quando for pessoa. */
const TIPOS_DE_TEXTO = new Set(['chat', 'text', 'vcard', 'multi_vcard', 'location', 'revoked', 'unknown', 'call_log', 'e2e_notification']);

/** Em mensagem de mídia o WhatsApp põe a miniatura em base64 no campo "body". Isso não é texto. */
export function pareceBase64(texto) {
  const t = String(texto || '');
  return t.length > 120 && !/\s/.test(t.slice(0, 200)) && /^[A-Za-z0-9+/=]+$/.test(t.slice(0, 200));
}

/** O texto de verdade de uma mensagem: a legenda nas mídias, o corpo no resto, nunca a miniatura. */
export function textoDaMensagem(tipo, body, caption) {
  if (!TIPOS_DE_TEXTO.has(tipo)) return String(caption || '').trim();
  return pareceBase64(body) ? '' : String(body || '').trim();
}

/**
 * Descobre o id do número no WhatsApp.
 *
 * `client.getNumberId()` devolve `null` para números que EXISTEM quando o WhatsApp Web muda
 * (e erra o 9º dígito de celulares do Brasil), e o Conector tratava `null` como "não tem
 * WhatsApp" sem nem tentar enviar. Agora: tenta o número como veio e a variante com/sem o 9;
 * se a biblioteca ainda assim não souber, tenta o envio direto para `número@c.us` (é o que o
 * WhatsApp faz ao abrir wa.me/número). Se o número realmente não existe, o envio falha e aí
 * sim vira "não está no WhatsApp".
 */
export function variantesDoNumero(telefone) {
  const t = String(telefone || '').replace(/\D/g, '');
  const out = [t];
  if (/^55\d{2}9\d{8}$/.test(t)) out.push(t.slice(0, 4) + t.slice(5));        // com o 9 -> sem o 9
  else if (/^55\d{2}[2-9]\d{7}$/.test(t)) out.push(t.slice(0, 4) + '9' + t.slice(4)); // sem o 9 -> com o 9
  return out;
}

export async function resolverNumero(client, telefone) {
  for (const v of variantesDoNumero(telefone)) {
    try {
      const id = await client.getNumberId(v);
      if (id) return id;
    } catch (_) { /* biblioteca quebrada nesta versão: segue para o envio direto */ }
  }
  const limpo = String(telefone || '').replace(/\D/g, '');
  return limpo.length >= 10 && limpo.length <= 13 ? { _serialized: `${limpo}@c.us`, presumido: true } : null;
}

/** "+55 11 96462-3668" -> "5511964623668"; nome de pessoa ou grupo -> "". */
export function telefoneDoTitulo(titulo) {
  const t = String(titulo || '').trim();
  if (!/^\+?[\d\s().-]{10,24}$/.test(t)) return '';
  const d = t.replace(/\D/g, '');
  return d.length >= 10 && d.length <= 13 ? d : '';
}

/** Em contato novo o WhatsApp usa um id interno (@lid), que não é telefone: a resposta TEM de ir para esse id. */
export const ehLid = (chatId) => String(chatId || '').endsWith('@lid');

export function resumoDoChat(chat) {
  const id = chat.id?._serialized || '';
  const grupo = Boolean(chat.isGroup) || id.endsWith('@g.us');
  const ultima = chat.lastMessage || null;
  const telefone = id.endsWith('@c.us') ? String(chat.id.user || '').replace(/\D/g, '') : (ehLid(id) ? (/^\d{10,15}$/.test(chat.telefone || '') ? chat.telefone : telefoneDoTitulo(chat.name)) : '');
  return {
    id,
    nome: chat.name || telefone || id.split('@')[0],
    grupo,
    telefone,
    naoLidas: Number(chat.unreadCount) || 0,
    quando: Number(chat.timestamp) || Number(ultima?.timestamp) || 0,
    ultima: ultima
      ? { texto: textoDaMensagem(ultima.type, ultima.body, ultima.caption) || ROTULO_MIDIA[ultima.type] || '', minha: Boolean(ultima.fromMe) }
      : null,
  };
}

export function resumoDaMensagem(msg) {
  const tipo = msg.type === 'chat' ? 'text' : msg.type;
  return {
    id: msg.id?._serialized || msg.id?.id || '',
    texto: textoDaMensagem(tipo, msg.body, msg.caption) || ROTULO_MIDIA[tipo] || '',
    minha: Boolean(msg.fromMe),
    quando: Number(msg.timestamp) || 0,
    tipo,
    midia: Boolean(msg.hasMedia),
    // a miniatura que o próprio WhatsApp já mandou junto (pequena); a foto inteira não é baixada
    miniatura: ['image', 'video', 'sticker'].includes(tipo) && pareceBase64(msg.body) && String(msg.body).length < 90000
      ? `data:${tipo === 'sticker' ? 'image/webp' : 'image/jpeg'};base64,${String(msg.body)}`
      : '',
    // 0 pendente, 1 enviada, 2 entregue, 3 lida
    status: Number.isFinite(msg.ack) ? msg.ack : 0,
  };
}

const CHAT_ID_RE = /^[0-9A-Za-z._-]{1,40}@(c\.us|g\.us|lid)$/;

/**
 * As rotas do chat. Devolve { status, json }; fica separada do servidor para ser testada
 * sem rede: `wa` é o adaptador do WhatsApp (ou null enquanto não conectou).
 */
export async function tratarChat(wa, metodo, caminho, consulta, corpo) {
  if (!wa) return { status: 503, json: { erro: 'O WhatsApp ainda não está conectado.' } };
  const partes = caminho.split('/').filter(Boolean); // ['chats', id, 'mensagens']
  try {
    if (metodo === 'GET' && partes.length === 1 && partes[0] === 'diagnostico') {
      return { status: 200, json: wa.diagnostico ? wa.diagnostico() : {} };
    }
    if (metodo === 'GET' && partes.length === 1) {
      const limite = Math.min(100, Math.max(1, Number(consulta.get('limite')) || 40));
      return { status: 200, json: await (async () => { const chats = await comLimite(wa.chats(limite), 30000); return { chats, fonte: wa.diagnostico?.().fonteChats || '' }; })() };
    }
    const id = decodeURIComponent(partes[1] || '');
    if (!CHAT_ID_RE.test(id)) return { status: 400, json: { erro: 'Conversa inválida.' } };
    if (metodo === 'GET' && partes[2] === 'mensagens') {
      const limite = Math.min(400, Math.max(1, Number(consulta.get('limite')) || 60));
      return { status: 200, json: await (async () => { const mensagens = await comLimite(wa.mensagens(id, limite), 30000); return { mensagens, fonte: wa.diagnostico?.().fonteMensagens || '' }; })() };
    }
    if (metodo === 'POST' && partes[2] === 'enviar') {
      const texto = String(corpo?.texto || '').trim();
      if (!texto) return { status: 400, json: { erro: 'Mensagem vazia.' } };
      return { status: 200, json: { mensagem: await comLimite(wa.enviarNoChat(id, texto.slice(0, 4096)), 45000) } };
    }
    if (metodo === 'POST' && partes[2] === 'lida') {
      await comLimite(wa.lida(id), 15000);
      return { status: 200, json: { ok: true } };
    }
    return { status: 404, json: { erro: 'Rota desconhecida.' } };
  } catch (e) {
    const erro = String((e && e.message) || e).slice(0, 200) || 'erro desconhecido';
    log(`Chat: falha em ${metodo} ${caminho}: ${erro}`); // aparece na janela do Conector
    return { status: 502, json: { erro } };
  }
}

/** Uma chamada ao WhatsApp que não responde não pode deixar a tela carregando para sempre. */
export function comLimite(promessa, ms, rotulo = 'O WhatsApp') {
  let t;
  const limite = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${rotulo} demorou demais para responder.`)), ms); });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(t));
}

// ------------------------------------------------------- WhatsApp (navegador)

export function acharNavegador(existe = existsSync, plataforma = process.platform, env = process.env) {
  const lista = plataforma === 'win32'
    ? [
        `${env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'}/Microsoft/Edge/Application/msedge.exe`,
        `${env.ProgramFiles || 'C:/Program Files'}/Microsoft/Edge/Application/msedge.exe`,
        `${env.ProgramFiles || 'C:/Program Files'}/Google/Chrome/Application/chrome.exe`,
        `${env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'}/Google/Chrome/Application/chrome.exe`,
        `${env.LOCALAPPDATA || ''}/Google/Chrome/Application/chrome.exe`,
      ]
    : plataforma === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return lista.find((p) => p && existe(p)) || '';
}

/** Fecha navegadores (Edge/Chrome) que estão usando a pasta da sessão e apaga os travas que eles deixaram. Só mexe nesta pasta. */
export async function liberarPastaDaSessao(pasta, plataforma = process.platform) {
  const cmd = plataforma === 'win32'
    ? ['powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${pasta.replace(/'/g, "''")}') -and $_.Name -match 'msedge|chrome' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`]]
    : ['pkill', ['-f', pasta]];
  await new Promise((resolver) => { execFile(cmd[0], cmd[1], () => resolver()); });
  await new Promise((r) => setTimeout(r, 1500));
  for (const trava of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try { rmSync(join(pasta, 'session', trava), { force: true }); } catch { /* ok */ }
  }
}

/**
 * Espera o sinal de vida (QR, código ou login), o erro da abertura ou o limite. Devolve o erro ('' se não houve).
 *
 * A pausa entre as conferências é sempre de verdade. Antes o laço disputava a promessa da abertura com a pausa: quando a abertura
 * terminava bem ANTES de o QR chegar, a disputa se resolvia na hora, para sempre. O Node nunca voltava a atender eventos (nem o QR)
 * e cada volta criava um temporizador novo, até cair com "JavaScript heap out of memory".
 */
export async function esperarSinal({ rodando, chegou, limiteMs, passoMs = 500 }) {
  let erro = '';
  Promise.resolve(rodando).then((r) => { erro = r || ''; }, (e) => { erro = String(e?.message || e); });
  const inicio = Date.now();
  while (!chegou() && !erro && Date.now() - inicio < limiteMs) await dormir(passoMs);
  return erro;
}

/** Liga o WhatsApp Web. Devolve um adaptador { enviar, parar } e chama os ouvintes. */
async function iniciarWhatsApp({ aoQr, aoPronto, aoCair, aoReceber, aoMinha = () => {}, aoCodigo = () => {}, aoEtapa = () => {}, parear = '' }) {
  const envios = criarGuardaDeEnvios();
  const historico = criarHistorico(join(AQUI, 'historico.json'));
  await historico.carregar();
  const diag = { fonteChats: '', fonteMensagens: '', erros: {} };
  // telefone (ou id interno) -> id da conversa de verdade, para a resposta ir para o lugar certo
  const destinos = new Map();
  const digitando = criarDigitando(async (contato, st) => {
    const chat = destinos.get(contato);
    if (chat) await client.pupPage.evaluate((i, e) => window.WWebJS.sendChatstate(e, i), chat, st);
  });
  const navegador = acharNavegador();
  if (!navegador) throw new Error('Não achei o Microsoft Edge nem o Google Chrome neste computador. Instale um deles e abra de novo.');
  await garantirBiblioteca({ aviso: log });
  const { default: pkg } = await import('whatsapp-web.js');
  const { Client, LocalAuth, MessageMedia } = pkg;
  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: join(AQUI, 'sessao') }),
    // conectar pelo numero do telefone: o WhatsApp devolve um codigo para digitar no proprio celular (sem 2o aparelho)
    ...(parear ? { pairWithPhoneNumber: { phoneNumber: parear, showNotification: true } } : {}),
    // A biblioteca (1.34.x) espera só 30 s o WhatsApp Web sair de "abrindo" e desiste com "Waiting failed: 30000ms exceeded".
    // Em computador/internet mais lentos, ou com sessão grande, isso demora mais: dá 2,5 minutos.
    authTimeoutMs: 150_000,
    puppeteer: { executablePath: navegador, headless: true, args: ['--no-sandbox', '--disable-gpu'] },
  });

  // sinais de que o WhatsApp Web abriu de verdade (QR, código, autenticado ou pronto); sem nenhum, a abertura travou
  let vivo = false;
  for (const ev of ['qr', 'code', 'authenticated', 'ready']) client.on(ev, () => { vivo = true; });
  client.on('qr', (qr) => aoQr(qr));
  client.on('code', (codigo) => aoCodigo(String(codigo)));
  client.on('ready', () => aoPronto(String(client.info?.wid?.user || '')));
  client.on('disconnected', (motivo) => aoCair(String(motivo || 'desconectado')));
  client.on('auth_failure', (m) => aoCair(`falha de autenticação: ${m}`));
  // todas as mensagens que passam (recebidas, enviadas por você, pelo celular ou pelo LeadSage)
  // alimentam o histórico próprio, que é a reserva do chat
  client.on('message_create', async (msg) => {
    try {
      const id = msg.fromMe ? msg.to : msg.from;
      if (!id || msg.isStatus || String(id).includes('broadcast') || String(id).includes('@newsletter')) return;
      if (msg.fromMe && !String(id).endsWith('@g.us') && ['chat', 'image', 'video', 'audio', 'ptt', 'document', 'sticker', 'location', 'vcard'].includes(String(msg.type)) && (msg.body || msg.type !== 'chat')) {
        // escrita por uma pessoa no celular? espera o envio do sistema (se foi ele) se registrar, e então decide
        const para = [...destinos.entries()].find(([, v]) => v === id)?.[0] || String(id).split('@')[0].replace(/\D/g, '');
        setTimeout(() => { Promise.resolve(aoMinha({ id: msg.id?._serialized || msg.id?.id, para, texto: msg.body || `[${msg.type || 'mensagem'}]`, momento: msg.timestamp, grupo: false, guarda: envios })).catch(() => {}); }, 1500);
      }
      historico.registrar({
        chatId: id,
        grupo: String(id).endsWith('@g.us'),
        nome: msg._data?.notifyName || '',
        mensagem: resumoDaMensagem(msg),
      });
    } catch (e) {
      log('Aviso ao guardar mensagem no histórico:', e.message);
    }
  });
  client.on('message', async (msg) => {
    try {
      if (msg.fromMe || msg.isStatus || (msg.from || '').endsWith('@g.us') || (msg.from || '').includes('broadcast')) return;
      const contato = await msg.getContact().catch(() => null);
      let digitos = String(contato?.number || (msg.from || '').split('@')[0]).replace(/\D/g, '');
      if (ehLid(msg.from)) {
        // contato novo (@lid): o telefone aparece no título da conversa quando ele não está salvo
        try {
          const titulo = await client.pupPage.evaluate((id) => {
            const col = window.require('WAWebCollections').Chat;
            const ch = col.get(id) || col.getModelsArray().find((c) => c.id._serialized === id);
            return ch ? String(ch.formattedTitle || ch.name || '') : '';
          }, msg.from);
          const fone = telefoneDoTitulo(titulo);
          if (fone) digitos = fone;
        } catch (e) { /* segue com o id interno */ }
      }
      destinos.set(digitos, msg.from);
      aoReceber({
        id: msg.id?._serialized || msg.id?.id, de: digitos, nome: contato?.pushname || contato?.name || '',
        texto: msg.body, tipo: msg.type === 'chat' ? 'text' : msg.type, grupo: false, minha: false, momento: msg.timestamp, chatId: msg.from,
      });
    } catch (e) {
      log('Aviso ao ler mensagem:', e.message);
    }
  });

  const abrir = async () => {
    try {
      await client.initialize();
    } catch (e) {
      if (!/already running|userDataDir/i.test(String(e?.message))) throw e;
      // sobrou um navegador de uma execução anterior segurando a pasta da sessão: fecha só o que usa ESTA pasta e tenta de novo
      log('O navegador desta pasta ficou aberto de antes; fechando e tentando de novo.');
      await liberarPastaDaSessao(join(AQUI, 'sessao'));
      await client.initialize();
    }
  };
  // A abertura roda em segundo plano, vigiada. Antes o Conector ESPERAVA o `initialize()` terminar: se o WhatsApp Web travava ao abrir
  // (sessão antiga que a biblioteca nova não aceita, navegador preso, página que não carrega), o Conector ficava mudo para sempre,
  // sem QR, sem erro e sem avisar o LeadSage. Agora: sem QR/código/login em 5 minutos, fecha tudo, guarda a sessão antiga de lado
  // e tenta de novo (até 3 vezes), contando ao LeadSage em que etapa está e qual foi o erro.
  const LIMITE_MS = 5 * 60_000;
  const supervisor = async () => {
    let ultimoErro = '';
    for (let n = 1; n <= 3 && !parado; n++) {
      aoEtapa(n === 1 ? 'Abrindo o WhatsApp Web…' : `Abrindo o WhatsApp Web de novo (tentativa ${n} de 3)…`);
      const rodando = abrir().then(() => '', (e) => String(e?.message || e).slice(0, 200));
      // espera o sinal de vida ou o erro, até o limite
      ultimoErro = await esperarSinal({ rodando, chegou: () => vivo || parado, limiteMs: LIMITE_MS }) || ultimoErro;
      if (vivo || parado) return;
      ultimoErro = ultimoErro || 'o WhatsApp Web não abriu em 5 minutos';
      log(`Abertura do WhatsApp Web falhou (${ultimoErro}).`);
      aoEtapa(`Falhou ao abrir (${ultimoErro}). Reiniciando…`);
      try { await client.destroy(); } catch { /* já caiu */ }
      try { await liberarPastaDaSessao(join(AQUI, 'sessao')); } catch { /* ok */ }
      // lentidão/internet/DNS não é culpa da sessão: guardar a sessão de lado só faria a pessoa ler o QR de novo à toa
      if (n >= 2 && !/net::ERR_|ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT|Waiting failed|timeout|timed out/i.test(ultimoErro)) {
        // a sessão antiga pode ser a causa: guarda de lado (não apaga) para ler um QR novo
        try { renameSync(join(AQUI, 'sessao'), join(AQUI, `sessao-antiga-${Date.now()}`)); log('Sessão antiga guardada de lado.'); } catch { /* sem sessão */ }
      }
    }
    if (!vivo && !parado) aoCair(`não consegui abrir o WhatsApp Web em 3 tentativas (${ultimoErro}). Confira a internet e se o Edge/Chrome abre; depois feche e abra o Conector`);
  };
  let parado = false;
  supervisor().catch((e) => aoCair(`erro ao abrir: ${String(e?.message || e).slice(0, 200)}`));

  return {
    async enviar(telefone, texto, digitandoMs, chatId = '', midia = null) {
      try {
        // Quem já escreveu para nós tem o id da conversa guardado: responde para ele, sem procurar o número.
        // Para número novo (abordagem), confere se existe no WhatsApp: número inválido é sinal ruim para a conta.
        let id = null;
        const conhecido = chatId || destinos.get(telefone) || (telefone.length >= 14 ? `${telefone}@lid` : '');
        if (conhecido) id = { _serialized: conhecido };
        else id = await resolverNumero(client, telefone);
        if (!id) return { ok: false, erro: 'esse número não está no WhatsApp' };
        // "digitando…" direto pela página: client.getChatById quebra nas versões atuais do WhatsApp Web
        // ("r"), e antes isso derrubava TODO envio do robô. O indicador é só um detalhe humano.
        const estado = (e) => client.pupPage.evaluate((i, st) => window.WWebJS.sendChatstate(st, i), id._serialized, e).catch(() => {});
        // se já está "digitando" desde que o lead escreveu, só falta o resto do tempo
        if (!digitando.ativo(telefone)) await estado('typing');
        await dormir(digitando.restante(telefone, digitandoMs));
        envios.registrar(texto);
        if (midia && midia.url) {
          // flyer, card ou PDF do dono: vai como imagem/documento e o texto vira a legenda
          const arquivo = await MessageMedia.fromUrl(midia.url, { unsafeMime: true, filename: midia.nome || undefined });
          await client.sendMessage(id._serialized, arquivo, { caption: texto, sendMediaAsDocument: midia.mime === 'application/pdf', sendSeen: false });
        } else {
          await enviarTextoSeguro(client, id._serialized, texto);
        }
        await digitando.parar(telefone);
        await estado('stop');
        return { ok: true };
      } catch (e) {
        const msg = String(e.message || e);
        // erro da página do WhatsApp Web (e não do número): o servidor não conta isso como número restrito
        return { ok: false, erro: ((ERRO_DE_PAGINA.test(msg) ? '[tecnico] ' : '') + msg).slice(0, 160) };
      }
    },
    // ---- o chat: o que o usuário vê no LeadSage, como no WhatsApp Web
    // Leitura direta do que o WhatsApp Web já carregou na página: leve e sem as chamadas
    // que a biblioteca faz por conversa (atualizar os dados de cada grupo, por exemplo),
    // que travam ou quebram quando o WhatsApp muda. Se falhar, cai na biblioteca.
    async chats(limite = 40) {
      try {
        const brutos = await client.pupPage.evaluate((max) => {
          // nas versões atuais do WhatsApp Web as coleções vêm do require; window.Store era o caminho antigo
          let colecao = null;
          try { colecao = window.require('WAWebCollections').Chat; } catch (_) { /* tenta o antigo */ }
          if (!colecao && window.Store) colecao = window.Store.Chat;
          if (!colecao) throw new Error('coleção de conversas indisponível nesta versão do WhatsApp Web');
          const lista = colecao.getModelsArray()
            .filter((c) => c && c.id && !/status@broadcast|@newsletter|@broadcast$/.test(String(c.id._serialized)))
            .sort((a, b) => (b.t || 0) - (a.t || 0))
            .slice(0, max);
          // contato que o WhatsApp trata por id interno (@lid): o telefone de verdade fica na tabela de contatos
          const fone = (c) => {
            if (c.id.server !== 'lid') return '';
            try { return String(window.require('WAWebApiContact').getPhoneNumber(c.id)?.user || ''); } catch (_) { return ''; }
          };
          return lista.map((c) => {
            const ms = c.msgs && c.msgs.getModelsArray ? c.msgs.getModelsArray() : [];
            let u = null;
            for (const m of ms) if (!m.isNotification && (!u || (m.t || 0) >= (u.t || 0))) u = m;
            return {
              id: { _serialized: String(c.id._serialized), user: String(c.id.user || '') },
              name: String(c.formattedTitle || c.name || ''),
              telefone: fone(c),
              isGroup: c.id.server === 'g.us',
              unreadCount: c.unreadCount || 0,
              timestamp: c.t || (u && u.t) || 0,
              lastMessage: u ? { body: String(u.body || ''), caption: String(u.caption || ''), type: u.type, fromMe: !!(u.id && u.id.fromMe), timestamp: u.t || 0 } : null,
            };
          });
        }, limite);
        diag.fonteChats = 'pagina';
        return brutos.map(resumoDoChat);
      } catch (e) {
        diag.erros.chatsPagina = String(e.message || e).slice(0, 300);
        log('Aviso: leitura direta das conversas falhou, tentando a biblioteca:', diag.erros.chatsPagina.slice(0, 160));
      }
      try {
        const todos = await client.getChats();
        diag.fonteChats = 'biblioteca';
        return todos
          .filter((c) => !(c.id?._serialized || '').includes('status@broadcast'))
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
          .slice(0, limite)
          .map(resumoDoChat);
      } catch (e) {
        diag.erros.chatsBiblioteca = String(e.message || e).slice(0, 300);
        log('Aviso: a biblioteca também falhou; mostrando o histórico guardado:', diag.erros.chatsBiblioteca.slice(0, 160));
      }
      diag.fonteChats = 'historico';
      return historico.chats(limite);
    },
    async mensagens(chatId, limite = 60) {
      try {
        const brutas = await client.pupPage.evaluate(async (id, max) => {
          const chat = await window.WWebJS.getChat(id, { getAsModel: false });
          let msgs = chat.msgs.getModelsArray().filter((m) => !m.isNotification);
          try {
            // poucas mensagens carregadas: pede as anteriores, como o WhatsApp Web ao rolar
            for (let i = 0; i < 8 && msgs.length < max; i++) {
              const mais = await window.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat });
              if (!mais || !mais.length) break;
              msgs = chat.msgs.getModelsArray().filter((m) => !m.isNotification);
            }
          } catch (_) { /* segue com o que já tem */ }
          msgs.sort((a, b) => (a.t || 0) - (b.t || 0));
          return msgs.slice(-max).map((m) => ({
            id: { _serialized: String((m.id && m.id._serialized) || '') },
            body: String(m.body || ''),
            caption: String(m.caption || ''),
            type: m.type,
            fromMe: !!(m.id && m.id.fromMe),
            timestamp: m.t || 0,
            ack: typeof m.ack === 'number' ? m.ack : 0,
            hasMedia: !!(m.mediaData || m.mediaObject || m.isMedia),
          }));
        }, chatId, limite);
        diag.fonteMensagens = 'pagina';
        return brutas.map(resumoDaMensagem);
      } catch (e) {
        diag.erros.mensagensPagina = String(e.message || e).slice(0, 300);
        log('Aviso: leitura direta das mensagens falhou, tentando a biblioteca:', diag.erros.mensagensPagina.slice(0, 160));
      }
      try {
        const chat = await client.getChatById(chatId);
        const msgs = await chat.fetchMessages({ limit: limite });
        diag.fonteMensagens = 'biblioteca';
        return msgs.map(resumoDaMensagem);
      } catch (e) {
        diag.erros.mensagensBiblioteca = String(e.message || e).slice(0, 300);
      }
      diag.fonteMensagens = 'historico';
      return historico.mensagens(chatId, limite);
    },
    digitar: (contato, ligado) => (ligado ? digitando.iniciar(contato) : digitando.parar(contato)),
    diagnostico: () => ({ ...diag, historicoChats: historico.chats(1000).length }),
    async enviarNoChat(chatId, texto) {
      envios.registrar(texto);
      const enviada = await enviarTextoSeguro(client, chatId, texto);
      // nas versões atuais a biblioteca pode devolver nada mesmo com a mensagem enviada;
      // falhar aqui faria a tela mostrar erro e a pessoa reenviar (mensagem em dobro)
      if (!enviada || !enviada.id) {
        return { id: `local_${Date.now()}`, texto, minha: true, quando: Math.floor(Date.now() / 1000), tipo: 'text', midia: false, miniatura: '', status: 1 };
      }
      const resumo = resumoDaMensagem(enviada);
      historico.registrar({ chatId, grupo: chatId.endsWith('@g.us'), mensagem: resumo });
      return resumo;
    },
    async lida(chatId) {
      historico.lida(chatId);
      try {
        await client.sendSeen(chatId);
      } catch (e) { diag.erros.lida = String(e.message || e).slice(0, 200); }
    },
    parar: () => { parado = true; return client.destroy().catch(() => {}); },
    /** Sai do número atual e apaga a sessão, para conectar outro número (pelo código ou pelo QR). */
    async sair() {
      try { await client.logout(); } catch { /* já estava fora */ }
      await client.destroy().catch(() => {});
      rmSync(join(AQUI, 'sessao'), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    },
  };
}

// ------------------------------------------------------ página local (QR)

const PAGINA = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LeadSage · WhatsApp pelo computador</title>
<body style="margin:0;font:16px system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:grid;place-items:center;min-height:100vh">
<main style="background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:32px;max-width:420px;width:calc(100% - 32px);text-align:center;box-shadow:0 20px 50px -30px rgba(15,23,42,.4)">
<h1 style="font-size:20px;margin:0 0 6px">LeadSage · WhatsApp</h1>
<p id="msg" style="color:#64748b;margin:0 0 18px">Iniciando…</p>
<div id="area"></div>
<p style="color:#94a3b8;font-size:12px;margin:18px 0 0">Deixe esta janela do programa aberta. Você pode fechar esta página.</p>
</main>
<script>
const $ = (id) => document.getElementById(id);
async function atualizar() {
  let e; try { e = await (await fetch('/estado')).json(); } catch { $('msg').textContent = 'Programa fechado. Abra o Conector de novo.'; return; }
  $('msg').textContent = e.mensagem;
  const a = $('area');
  if (e.fase === 'qr') a.innerHTML = '<img alt="QR code" style="width:260px;height:260px" src="' + e.qr + '"><p style="font-size:14px;color:#475569">No celular: WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b> e aponte para o código.</p>';
  else if (e.fase === 'pronto') a.innerHTML = '<div style="font-size:54px">✅</div><p style="color:#047857;font-weight:700">Conectado' + (e.numero ? ' · ' + e.numero : '') + '</p>';
  else if (e.fase === 'sem_chave') a.innerHTML = '<input id="k" placeholder="lsc_..." style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:10px"><button onclick="salvar()" style="margin-top:10px;width:100%;padding:11px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font-weight:700;cursor:pointer">Conectar</button>';
  else if (e.fase === 'erro') a.innerHTML = '<div style="font-size:44px">⚠️</div>';
  else a.innerHTML = '<div style="font-size:44px">⏳</div>';
}
async function salvar() {
  const r = await fetch('/chave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chave: $('k').value }) });
  const d = await r.json(); if (!d.ok) alert(d.erro || 'Chave inválida');
}
atualizar(); setInterval(atualizar, 2000);
</script></body></html>`;

/** Origens que podem ler o estado: o LeadSage mostra o QR code dentro do próprio app. */
export function origensPermitidas(site, extras = process.env.CONECTOR_ORIGENS_EXTRA || '') {
  const lista = new Set(['https://leadsageofc.vercel.app']);
  // só para desenvolvimento e testes automáticos (ex.: http://localhost:5173), separadas por vírgula
  for (const o of String(extras).split(',').map((x) => x.trim()).filter(Boolean)) lista.add(o);
  try { lista.add(new URL(site).origin); } catch { /* site inválido: fica só o padrão */ }
  return lista;
}

/** O chat só atende o LeadSage: com Origin tem de ser uma permitida; sem Origin, só a própria página local. */
export function chatPermitido(origem, host, permitidas) {
  if (origem) return permitidas.has(origem);
  return /^(127\.0\.0\.1|localhost):\d+$/.test(host || '');
}

function servidorLocal(estado, aoReceberChave, permitidas, obterWa) {
  return http.createServer(async (req, res) => {
    const origem = req.headers.origin || '';
    const cors = permitidas.has(origem)
      ? { 'access-control-allow-origin': origem, vary: 'Origin', 'access-control-allow-private-network': 'true',
          'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' }
      : {};
    const saida = (status, tipo, corpo) => { res.writeHead(status, { 'content-type': tipo, 'cache-control': 'no-store', ...cors }); res.end(corpo); };
    if (req.method === 'OPTIONS') return saida(204, 'text/plain', '');
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/diagnostico' || url.pathname === '/chats' || url.pathname.startsWith('/chats/')) {
      if (!chatPermitido(origem, req.headers.host, permitidas)) return saida(403, 'application/json', JSON.stringify({ erro: 'Acesso negado.' }));
      let corpo = null;
      if (req.method === 'POST') {
        let bruto = '';
        for await (const parte of req) bruto += parte;
        try { corpo = bruto ? JSON.parse(bruto) : {}; } catch { return saida(400, 'application/json', JSON.stringify({ erro: 'Corpo inválido.' })); }
      }
      const r = await tratarChat(obterWa(), req.method, url.pathname, url.searchParams, corpo);
      return saida(r.status, 'application/json', JSON.stringify(r.json));
    }
    if (req.url === '/estado') return saida(200, 'application/json', JSON.stringify(estado));
    if (req.method === 'POST' && req.url === '/chave') {
      let corpo = '';
      for await (const parte of req) corpo += parte;
      let k = '';
      try { k = String(JSON.parse(corpo).chave || '').trim(); } catch { /* corpo inválido */ }
      if (!chaveValida(k)) return saida(200, 'application/json', JSON.stringify({ ok: false, erro: 'Essa chave não parece a do LeadSage.' }));
      await aoReceberChave(k);
      return saida(200, 'application/json', JSON.stringify({ ok: true }));
    }
    return saida(200, 'text/html; charset=utf-8', PAGINA);
  });
}

function abrirNoNavegador(url) {
  if (process.env.CONECTOR_SEM_ABRIR) return;
  if (process.platform === 'win32') exec(`start "" "${url}"`);
  else if (process.platform === 'darwin') exec(`open "${url}"`);
  else exec(`xdg-open "${url}"`);
}

// ---------------------------------------------------------------- principal

export async function executar() {
  const cfg = await lerConfig();
  const estado = { fase: chaveValida(cfg.chave) ? 'iniciando' : 'sem_chave', mensagem: 'Iniciando…', qr: '', codigo: '', numero: '', versao: VERSAO };
  let iniciarTudo = () => {};
  let waAtual = null;

  const srv = servidorLocal(estado, async (k) => {
    cfg.chave = k;
    await gravarConfig(cfg);
    estado.fase = 'iniciando';
    estado.mensagem = 'Chave salva. Ligando o WhatsApp…';
    iniciarTudo();
  }, origensPermitidas(cfg.site), () => waAtual);
  // Dois Conectors no mesmo computador (por exemplo, o da agência e o da empresa, cada um com o seu número): o segundo não pode fechar por a
  // porta estar ocupada. Ele procura a próxima livre (2790, 2791, ...) e segue.
  let portaEscolhida = PORTA;
  await new Promise((resolve) => {
    const tentar = (porta) => {
      const falhou = (e) => {
        if (e.code === 'EADDRINUSE' && porta < PORTA + PORTAS_EXTRAS) { log(`A porta ${porta} está ocupada por outro Conector; tentando a ${porta + 1}.`); tentar(porta + 1); return; }
        console.error(e.code === 'EADDRINUSE' ? 'Não achei porta livre (2790 a 2799). Feche algum Conector e abra de novo.' : e.message);
        process.exit(1);
      };
      srv.once('error', falhou);
      srv.listen(porta, '127.0.0.1', () => { srv.off('error', falhou); portaEscolhida = porta; resolve(); });
    };
    tentar(PORTA);
  });
  const url = `http://127.0.0.1:${portaEscolhida}`;
  // Abre o próprio LeadSage (a aba onde o usuário já está logado): o QR code aparece lá dentro.
  // A página local continua disponível como reserva.
  abrirNoNavegador(`${cfg.site}/?tela=robo&aba=configurar`);
  log(`LeadSage Conector ${VERSAO}. O QR code aparece no LeadSage. Se não aparecer, abra ${url}`);

  if (estado.fase === 'sem_chave') estado.mensagem = 'Cole a chave que o LeadSage mostrou.';

  let ligado = false;
  iniciarTudo = async () => {
    if (ligado || !chaveValida(cfg.chave)) return;
    ligado = true;
    const ls = clienteLeadsage(cfg);
    const vistos = new Set();
    const vistosMinhas = new Set();
    const inicioS = Math.floor(Date.now() / 1000);
    const QRCode = (await import('qrcode')).default;
    let wa = null;
    let pronto = false;
    let proximaSaida = 0;
    let ultimoPing = 0;
    let ultimaVarredura = Date.now();
    let pedidos = { remoto: false, abrir: [], parear: '' };
    let pareando = '';
    let ultimoEspelhoChats = 0;
    const ultimoEspelhoMsgs = new Map();
    const assinaturasAbertas = new Map();
    const responderAgora = async (contato) => {
      if (roboAtivo) waAtual?.digitar(contato, true); // "digitando…" enquanto a IA pensa
      const r = await ls.reprocessar(contato);
      const d = r.dados || {};
      if (d.respondidas > 0) { log(`Robô respondeu a ${contato}.`); proximaSaida = 0; return; }
      waAtual?.digitar(contato, false);
      if (d.silencio) log(`Robô NÃO respondeu a ${contato}: ${d.silencio}`);
      if (d.tentar_de_novo) tentarDeNovo(ls, contato).catch(() => {});
    };
    const agrupador = criarAgrupador(responderAgora);
    let roboAtivo = true; // o ping diz; com o robô desligado não faz sentido mostrar "digitando…"
    const lerPing = (p) => {
      if (!p?.dados) return;
      if (typeof p.dados.robo_ativo === 'boolean') roboAtivo = p.dados.robo_ativo;
      if ('remoto' in p.dados) pedidos = { remoto: Boolean(p.dados.remoto), abrir: p.dados.abrir || [], parear: p.dados.parear || '' };
    };
    // a tela do celular enxerga a conexão pelo servidor: QR code, código de pareamento, pronto
    const empurrarEstado = async () => {
      const p = await ls.ping(estado.numero, estado.fase === 'pronto' ? 'ready' : estado.fase, {
        fase: estado.fase, qr: estado.fase === 'qr' ? estado.qr : '', codigo: estado.codigo || '',
        mensagem: String(estado.mensagem || '').slice(0, 200),
      });
      ultimoPing = Date.now();
      lerPing(p);
      return p;
    };

    const ligarWhatsApp = async (parear = '') => {
      estado.mensagem = parear ? 'Pedindo o código ao WhatsApp…' : 'Abrindo o WhatsApp Web…';
      wa = await iniciarWhatsApp({
        parear,
        aoQr: async (qr) => {
          estado.fase = 'qr'; estado.codigo = ''; estado.mensagem = 'Escaneie o QR code com o celular.';
          estado.qr = await QRCode.toDataURL(qr, { width: 300, margin: 1 });
          empurrarEstado().catch(() => {});
        },
        aoCodigo: (codigo) => {
          estado.fase = 'codigo'; estado.codigo = codigo; estado.qr = '';
          estado.mensagem = `No WhatsApp: Aparelhos conectados > Conectar com número de telefone > digite ${codigo}.`;
          log(`Código de pareamento: ${codigo}`);
          empurrarEstado().catch(() => {});
        },
        aoPronto: async (numero) => {
          pronto = true; estado.fase = 'pronto'; estado.numero = numero; estado.qr = ''; estado.codigo = '';
          estado.mensagem = 'Tudo certo. O robô está atendendo.';
          const p = await empurrarEstado();
          if (p.status === 401) { estado.fase = 'erro'; estado.mensagem = 'A chave é inválida ou foi revogada. Gere outra no LeadSage.'; }
          setTimeout(() => ls.reprocessar('').then((r) => { if (r.dados?.respondidas) log(`Robô respondeu a ${r.dados.respondidas} conversa(s) que estavam sem resposta.`); }).catch(() => {}), 10000);
          log(`WhatsApp pronto${numero ? ` (${numero})` : ''}.`);
        },
        aoEtapa: (msg) => { if (!pronto) { estado.mensagem = msg; log(msg); empurrarEstado().catch(() => {}); } },
        aoCair: (motivo) => {
          pronto = false; pareando = ''; estado.fase = 'erro'; estado.mensagem = `WhatsApp desconectado (${motivo}). Feche e abra o Conector.`; log(estado.mensagem);
          empurrarEstado().catch(() => {});
        },
        aoMinha: async (m) => {
          if (!pronto) return;
          await entregarMinha(ls, m, m.guarda, vistosMinhas, log);
        },
        aoReceber: async (m) => {
          if (!pronto) return;
          try { m.contexto = await waAtual?.mensagens?.(m.chatId, 14); } catch { /* sem contexto: segue como antes */ }
          // guarda a mensagem; a resposta vem quando o lead parar de escrever
          const guardada = await entregarMensagem(ls, m, inicioS, vistos, log, null, { adiar: true });
          if (guardada) agrupador.registrar(m.de);
        },
      });
      waAtual = wa;
    };

    try {
      // um pedido de pareamento feito antes de ligar vale já na primeira vez
      const p0 = await ls.ping(estado.numero, 'iniciando', { fase: 'iniciando' });
      lerPing(p0);
      pareando = pedidos.parear || '';
      await ligarWhatsApp(pareando);
    } catch (e) {
      estado.fase = 'erro'; estado.mensagem = e.message; log('Erro:', e.message); ligado = false;
      await empurrarEstado().catch(() => {});   // o LeadSage precisa saber POR QUE não abriu (antes só a tela do PC mostrava)
      return;
    }

    // o celular está olhando: manda a lista de conversas e as mensagens das conversas abertas
    const espelhar = async () => {
      const agora = Date.now();
      if (agora - ultimoEspelhoChats > 5000) {
        ultimoEspelhoChats = agora;
        await ls.espelho({ chats: await wa.chats(80) });
      }
      for (const id of pedidos.abrir) {
        if (agora - (ultimoEspelhoMsgs.get(id) || 0) > 3000) {
          ultimoEspelhoMsgs.set(id, agora);
          // a conversa inteira (até 120 falas), reenviada só quando mudou ou de 30 em 30 s
          const msgs = await wa.mensagens(id, 120);
          const u = msgs[msgs.length - 1];
          const assinatura = `${msgs.length}|${u?.id || ''}|${u?.status ?? ''}`;
          const anterior = assinaturasAbertas.get(id);
          if (!anterior || anterior.assinatura !== assinatura || agora - anterior.em > 30000) {
            assinaturasAbertas.set(id, { assinatura, em: agora });
            await ls.espelho({ chat_id: id, mensagens: msgs });
          }
        }
      }
    };

    for (;;) {
      try {
        if (pronto && Date.now() >= proximaSaida) {
          const r = await enviarPendentes(ls, wa);
          proximaSaida = Date.now() + r.proximaEm * 1000;
          pedidos = r.pedidos || pedidos;
        }
        if (pronto && pedidos.remoto) await espelhar();
        if (pronto && Date.now() - ultimaVarredura > 15 * 60 * 1000) { ultimaVarredura = Date.now(); ls.reprocessar('').catch(() => {}); }
        // sem conexão ainda: mostra o QR no celular e fica de olho num pedido de pareamento
        if (!pronto && Date.now() - ultimoPing > 15000) await empurrarEstado();
        // conectado, o sinal de vida vem das perguntas por tarefas (de 2 em 2 min no máximo); o ping só conta versão e estado, de 10 em 10 min
        if (pronto && Date.now() - ultimoPing > 600_000) await empurrarEstado();
        // pedido de "conectar pelo número": vale em qualquer fase. Se já há outro número ligado, sai dele primeiro.
        const quer = pedidos.parear;
        // um número já conectado nunca é derrubado por um pedido de código: só o botão Desligar desconecta
        if (quer && quer !== pareando && !pronto) {
          pareando = quer;
          log(`Conectar pelo número ${quer}: pedindo o código ao WhatsApp...`);
          estado.fase = 'iniciando'; estado.codigo = ''; estado.qr = '';
          await wa?.parar();
          await ligarWhatsApp(quer);
          empurrarEstado().catch(() => {});
        }
      } catch (e) {
        if (/revogada|errada/.test(String(e.message))) { estado.fase = 'erro'; estado.mensagem = e.message; log(e.message); await wa?.parar(); return; }
        log('Aviso:', e.message);
      }
      await dormir(1500);
    }
  };
  await iniciarTudo();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  executar().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
}
