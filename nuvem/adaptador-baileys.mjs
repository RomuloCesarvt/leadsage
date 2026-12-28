/**
 * O WhatsApp de um usuário, ligado na nuvem (sem navegador), pela biblioteca Baileys.
 *
 * Devolve o mesmo adaptador que o Conector do computador usa: { enviar, chats, mensagens, lida,
 * digitar, parar, sair }. Assim o resto (ciclo de envio, robô, agrupar mensagens) é o mesmo.
 *
 * Os ids de conversa seguem o formato do Conector (`@c.us`, `@g.us`, `@lid`); por dentro o Baileys
 * usa `@s.whatsapp.net`, e a troca fica só aqui.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import * as B from '@whiskeysockets/baileys';
import pino from 'pino';
import { criarDigitando, criarGuardaDeEnvios, variantesDoNumero } from '../conector/leadsage-conector.mjs';

const makeWASocket = B.default?.default || B.default || B.makeWASocket;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ ids

/** "5511999990000:12@s.whatsapp.net" -> "5511999990000@c.us"; grupos e @lid ficam como estão. */
/**
 * Confirmação de envio: `sendMessage` volta assim que a mensagem sai daqui, mesmo que o WhatsApp a recuse depois (número
 * restrito, conta limitada). Só vale como enviada quando o servidor do WhatsApp confirma (status 2 ou mais).
 * 0 = erro, 1 = pendente, 2 = servidor recebeu, 3 = entregue, 4 = lida.
 */
export function criarRastreadorDeEntrega() {
  const nivel = new Map();      // id -> maior status visto
  const esperando = new Map();  // id -> [resolver]
  const registrar = (id, status) => {
    if (!id) return;
    const n = Number(status);
    if (!Number.isFinite(n)) return;
    const atual = nivel.get(id);
    if (n !== 0 && atual !== undefined && n <= atual) return;
    nivel.set(id, n);
    if (nivel.size > 500) nivel.delete(nivel.keys().next().value);
    if (n === 0 || n >= 2) for (const r of esperando.get(id) || []) r(n);
    if (n === 0 || n >= 2) esperando.delete(id);
  };
  const aguardar = (id, ms = 25000) => new Promise((resolve) => {
    const ja = nivel.get(id);
    if (ja === 0 || (ja !== undefined && ja >= 2)) { resolve(ja); return; }
    const t = setTimeout(() => { esperando.set(id, (esperando.get(id) || []).filter((x) => x !== fim)); resolve(null); }, ms);
    const fim = (n) => { clearTimeout(t); resolve(n); };
    esperando.set(id, [...(esperando.get(id) || []), fim]);
  });
  return { registrar, aguardar, nivel: (id) => nivel.get(id) };
}

export function paraChatId(jid) {
  const j = String(jid || '');
  const [usuario, servidor] = j.split('@');
  const limpo = String(usuario || '').split(':')[0];
  if (servidor === 's.whatsapp.net') return `${limpo}@c.us`;
  return `${limpo}@${servidor || ''}`;
}

const finalDoNumero = (jid) => String(jid || '').split('@')[0].split(':')[0].slice(-8);
const comPrazo = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, nao) => { t = setTimeout(() => nao(new Error('sem resposta')), ms); })]).finally(() => clearTimeout(t));
};

/**
 * Este número tem WhatsApp? Devolve { jid } (tem), { nao: true } (o WhatsApp disse que não) ou { incerto: true } (não deu para saber).
 *
 * `sock.onWhatsApp` devolve a mesma lista vazia quando o número não existe e quando o WhatsApp não respondeu sobre ele (consultas demais, conexão
 * instável): números bons saíam como "não está no WhatsApp". Aqui a resposta crua é lida, com e sem o 9, e o NOSSO número vai junto na
 * consulta: ele com certeza tem WhatsApp, então se nem ele volta como existente, o "não" dos outros não vale nada.
 */
export async function conferirNumero(sock, telefone, { esperas = [2000, 5000], prazoMs = 12000, dorme = dormir } = {}) {
  const nosso = String(sock?.user?.id || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  for (let n = 0; ; n++) {
    try {
      const consulta = new B.USyncQuery().withContactProtocol();
      for (const v of [...variantesDoNumero(telefone), ...(nosso ? [nosso] : [])]) consulta.withUser(new B.USyncUser().withPhone(`+${v}`));
      const lista = (await comPrazo(sock.executeUSyncQuery(consulta), prazoMs))?.list || [];
      const ehNosso = (x) => nosso && finalDoNumero(x.id) === finalDoNumero(nosso);
      const achado = lista.find((x) => x.contact === true && !ehNosso(x)) || (finalDoNumero(telefone) === finalDoNumero(nosso) && lista.find((x) => x.contact === true));
      if (achado) return { jid: achado.id };
      const confiavel = Boolean(nosso) && lista.some((x) => ehNosso(x) && x.contact === true);
      if (confiavel && lista.some((x) => !ehNosso(x) && x.contact === false)) return { nao: true };
    } catch { /* sem resposta: tenta de novo */ }
    if (n >= esperas.length) return { incerto: true };
    await dorme(esperas[n]);
  }
}

export function paraJid(chatId) {
  const [usuario, servidor] = String(chatId || '').split('@');
  return `${usuario}@${servidor === 'c.us' ? 's.whatsapp.net' : servidor}`;
}

export const digitos = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// ------------------------------------------------------------------ mensagens

const TIPOS = {
  imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio', documentMessage: 'document',
  stickerMessage: 'sticker', locationMessage: 'location', liveLocationMessage: 'location', contactMessage: 'vcard', contactsArrayMessage: 'vcard',
};
const ROTULO = { image: '[imagem]', video: '[vídeo]', audio: '[áudio]', ptt: '[áudio]', document: '[documento]', sticker: '[figurinha]', location: '[localização]', vcard: '[contato]' };

/** Tira os "embrulhos" (mensagem temporária, visualização única...) até chegar na mensagem de verdade. */
export function desembrulhar(message) {
  let m = message || {};
  for (let i = 0; i < 5; i++) {
    const dentro = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message
      || m.documentWithCaptionMessage?.message || m.editedMessage?.message;
    if (!dentro) break;
    m = dentro;
  }
  return m;
}

/** { tipo, texto }: o texto digitado (ou a legenda da mídia) e o tipo no vocabulário do Conector. */
export function lerConteudo(message) {
  const m = desembrulhar(message);
  if (m.conversation) return { tipo: 'text', texto: String(m.conversation) };
  if (m.extendedTextMessage) return { tipo: 'text', texto: String(m.extendedTextMessage.text || '') };
  for (const [campo, tipo] of Object.entries(TIPOS)) {
    if (m[campo]) {
      const ptt = campo === 'audioMessage' && m[campo].ptt;
      return { tipo: ptt ? 'ptt' : tipo, texto: String(m[campo].caption || '') };
    }
  }
  return { tipo: 'unknown', texto: '' };
}

// ------------------------------------------------------------------ áudio

/** Áudio que vale transcrever: até 4 minutos e 3,5 MB (a função do LeadSage aceita ~4,5 MB por pedido). */
export const LIMITE_AUDIO = { segundos: 240, bytes: 3_500_000 };

/** { ptt, segundos, bytes, mimetype } de uma mensagem de áudio, ou null se não for áudio. */
export function infoDoAudio(message) {
  const a = desembrulhar(message).audioMessage;
  if (!a) return null;
  const bytes = a.fileLength && typeof a.fileLength === 'object' ? (a.fileLength.toNumber?.() ?? a.fileLength.low) : a.fileLength;
  return { ptt: Boolean(a.ptt), segundos: Number(a.seconds) || 0, bytes: Number(bytes) || 0, mimetype: String(a.mimetype || 'audio/ogg') };
}

export const podeTranscrever = (info) => Boolean(info) && info.segundos <= LIMITE_AUDIO.segundos && (!info.bytes || info.bytes <= LIMITE_AUDIO.bytes);

/** O texto que o robô recebe de um áudio transcrito: marcado com 🎤 para ele saber que veio falado. */
export const textoDeAudio = (transcricao) => (String(transcricao || '').trim() ? `🎤 ${String(transcricao).trim()}` : '');

// 0 erro, 1 pendente, 2 no servidor, 3 entregue, 4 lida, 5 ouvida  ->  0 pendente, 1 enviada, 2 entregue, 3 lida
const STATUS = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 3 };

export function resumoBaileys(m) {
  const { tipo, texto } = lerConteudo(m.message);
  const ts = m.messageTimestamp;
  return {
    id: m.key?.id || '',
    texto: texto || ROTULO[tipo] || '',
    minha: Boolean(m.key?.fromMe),
    quando: Number(typeof ts === 'object' && ts ? ts.toNumber?.() ?? ts.low : ts) || Math.floor(Date.now() / 1000),
    tipo,
    midia: tipo !== 'text' && tipo !== 'unknown',
    miniatura: '',
    status: m.key?.fromMe ? (STATUS[m.status] ?? 1) : 0,
  };
}

/** O telefone de quem escreveu: no id normal vem direto; no contato novo (@lid) o WhatsApp manda o número à parte. */
export function telefoneDoRemetente(key) {
  const jid = key?.remoteJid || '';
  if (jid.endsWith('@s.whatsapp.net')) return digitos(jid);
  const alt = key?.remoteJidAlt || key?.senderPn || key?.participantPn || '';
  if (alt && String(alt).endsWith('@s.whatsapp.net')) return digitos(alt);
  return digitos(jid); // o id interno: o servidor sabe lidar
}

// ------------------------------------------------------------------ o adaptador

export async function iniciarBaileys({ dir, parear = '', aoQr, aoCodigo, aoPronto, aoCair, aoReceber, aoMinha = () => {}, historico, aviso = () => {}, auth = null, transcrever = null }) {
  const envios = criarGuardaDeEnvios();
  const authDir = join(dir, 'auth');
  const destinos = new Map(); // telefone -> id da conversa de verdade
  let sock = null;
  let parado = false;
  let pronto = false;
  const entregas = criarRastreadorDeEntrega();
  let jaPediuCodigo = false;
  let tentativas = 0;
  let conflitos = 0;      // 440 seguidos: outra conexão usando a mesma conta
  let abertoEm = 0;

  const digitando = criarDigitando(async (contato, st) => {
    const chat = destinos.get(contato);
    if (chat && sock) await sock.sendPresenceUpdate(st === 'typing' ? 'composing' : 'paused', paraJid(chat)).catch(() => {});
  });

  const guardar = (m, { novo = false } = {}) => {
    const jid = m.key?.remoteJid || '';
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return null;
    const chatId = paraChatId(jid);
    const resumo = resumoBaileys(m);
    if (!resumo.id) return null;
    historico.registrar({ chatId, grupo: jid.endsWith('@g.us'), nome: m.key.fromMe ? '' : (m.pushName || ''), mensagem: resumo });
    if (novo && !m.key.fromMe && !jid.endsWith('@g.us')) {
      const de = telefoneDoRemetente(m.key);
      destinos.set(de, chatId);
      return { id: resumo.id, de, nome: m.pushName || '', texto: lerConteudo(m.message).texto, tipo: resumo.tipo, grupo: false, minha: false, momento: resumo.quando, chatId };
    }
    return null;
  };

  async function abrir() {
    if (parado) return;
    // `auth`: sessão guardada no banco (servidor sem disco). Sem ele, usa a pasta.
    const { state, saveCreds } = auth ? { state: auth.state, saveCreds: auth.saveCreds } : await B.useMultiFileAuthState(authDir);
    const { version } = await B.fetchLatestBaileysVersion().catch(() => ({}));
    const s = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: B.Browsers.macOS('Chrome'),
      syncFullHistory: true, // ao conectar, o WhatsApp manda o histórico das conversas (só acontece no primeiro pareamento)
      markOnlineOnConnect: false,
    });
    sock = s;
    s.ev.on('creds.update', saveCreds);

    const conversa = (c) => {
      const jid = c?.id || '';
      if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return;
      const ts = Number(c.conversationTimestamp?.low ?? c.conversationTimestamp) || 0;
      historico.registrarChat?.({ chatId: paraChatId(jid), nome: c.name || c.displayName || '', grupo: jid.endsWith('@g.us'), quando: ts, naoLidas: Number(c.unreadCount) || 0 });
    };
    const contato = (c) => {
      const jid = c?.id || '';
      if (!jid || !/@(s\.whatsapp\.net|lid)$/.test(jid) || !(c.name || c.notify || c.verifiedName)) return;
      const chatId = paraChatId(jid);
      // só dá nome a conversa que já existe (não cria uma conversa para cada contato da agenda)
      if (historico.nomear) historico.nomear(chatId, c.name || c.notify || c.verifiedName);
    };
    s.ev.on('messaging-history.set', ({ messages, chats, contacts }) => {
      for (const c of chats || []) { try { conversa(c); } catch { /* um item estranho não derruba o resto */ } }
      for (const c of contacts || []) { try { contato(c); } catch { /* idem */ } }
      for (const m of messages || []) { try { guardar(m); } catch { /* uma mensagem estranha não derruba o resto */ } }
      aviso(`Histórico do WhatsApp recebido: ${(chats || []).length} conversas, ${(messages || []).length} mensagens (guardadas agora: ${historico.total?.() ?? '?'}).`);
    });
    s.ev.on('chats.upsert', (lista) => { for (const c of lista || []) { try { conversa(c); } catch { /* idem */ } } });
    s.ev.on('chats.update', (lista) => { for (const c of lista || []) { try { conversa(c); } catch { /* idem */ } } });
    s.ev.on('contacts.upsert', (lista) => { for (const c of lista || []) { try { contato(c); } catch { /* idem */ } } });
    s.ev.on('contacts.update', (lista) => { for (const c of lista || []) { try { contato(c); } catch { /* idem */ } } });
    // confirmações do WhatsApp para o que enviamos (servidor recebeu, entregue, lida)
    s.ev.on('messages.update', (lista) => { for (const u of lista || []) entregas.registrar(u?.key?.id, u?.update?.status); });
    s.ev.on('message-receipt.update', (lista) => { for (const u of lista || []) if (u?.key?.fromMe) entregas.registrar(u.key.id, u.receipt?.readTimestamp ? 4 : 3); });
    /** Baixa o áudio, pede a transcrição e só então entrega a mensagem ao robô (com o texto falado). Sem transcrição, entrega como antes ("[áudio]"). */
    const transcreverEEntregar = async (m, nova, info) => {
      try {
        const buffer = await Promise.race([
          B.downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: s.updateMediaMessage }),
          dormir(30000).then(() => { throw new Error('o download do áudio demorou demais'); }),
        ]);
        const texto = textoDeAudio(await transcrever(buffer, info.mimetype));
        if (texto) {
          nova.texto = texto;
          historico.atualizarTexto?.(paraChatId(m.key.remoteJid), nova.id, texto);   // a aba WhatsApp mostra o que o áudio disse
        } else aviso(`Áudio de ${nova.de} sem transcrição (sem fala ou motores no limite): vai como [áudio].`);
      } catch (e) {
        aviso('Não consegui transcrever o áudio:', e.message);
      }
      aoReceber(nova);
    };

    s.ev.on('messages.upsert', ({ messages, type }) => {
      for (const m of messages || []) {
        try {
          // escrita pelo celular (não pelo sistema)? o servidor decide se pausa o robô; espera o envio do sistema se registrar
          const jidM = m.key?.remoteJid || '';
          if (m.key?.fromMe && jidM && !jidM.endsWith('@g.us') && jidM !== 'status@broadcast' && !jidM.endsWith('@broadcast') && !jidM.endsWith('@newsletter')) {
            const chatM = paraChatId(jidM);
            const para = [...destinos.entries()].find(([, v]) => v === chatM)?.[0] || telefoneDoRemetente(m.key);
            const resumoM = resumoBaileys(m);
            // reação, mensagem apagada, aviso do sistema: sem texto nem mídia não é uma pessoa escrevendo
            if (resumoM.id && resumoM.texto) setTimeout(() => { Promise.resolve(aoMinha({ id: resumoM.id, para, texto: resumoM.texto, momento: resumoM.quando, grupo: false, guarda: envios })).catch(() => {}); }, 1500);
          }
          const nova = guardar(m, { novo: type === 'notify' });
          if (!nova) continue;
          const info = transcrever && (nova.tipo === 'ptt' || nova.tipo === 'audio') ? infoDoAudio(m.message) : null;
          if (info && podeTranscrever(info)) { transcreverEEntregar(m, nova, info).catch((e) => aviso('Aviso no áudio:', e.message)); continue; }
          aoReceber(nova);
        } catch (e) { aviso('Aviso ao ler mensagem:', e.message); }
      }
    });

    s.ev.on('connection.update', async (u) => {
      if (s !== sock) return;
      if (u.qr && !state.creds.registered) {
        if (parear && !jaPediuCodigo) {
          jaPediuCodigo = true;
          try {
            const c = String(await s.requestPairingCode(parear));
            aoCodigo(c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);
          } catch (e) {
            aviso('Não consegui pedir o código:', e.message);
            jaPediuCodigo = false;
            aoQr(u.qr); // sem código, o QR ainda serve
          }
        } else if (!parear) {
          aoQr(u.qr);
        }
      }
      if (u.connection === 'open') {
        pronto = true; tentativas = 0; abertoEm = Date.now();
        aoPronto(digitos(s.user?.id));
      }
      if (u.connection === 'close') {
        pronto = false;
        const codigo = u.lastDisconnect?.error?.output?.statusCode;
        aviso(`Conexão fechada (código ${codigo ?? '?'}: ${String(u.lastDisconnect?.error?.message || '').slice(0, 80)}).`);
        if (parado) return;
        if (codigo === B.DisconnectReason.loggedOut) {
          rmSync(authDir, { recursive: true, force: true });
          await auth?.apagar();
          jaPediuCodigo = false;
          aoCair('o WhatsApp foi desconectado pelo celular');
        }
        tentativas += 1;
        if (codigo === 440) {
          // outra conexão com a mesma conta: reconectar na hora só derruba a outra e vira briga sem fim (nenhum envio passa)
          conflitos = abertoEm && Date.now() - abertoEm > 120000 ? 1 : conflitos + 1;
          if (conflitos >= 4) {
            parado = true;
            aoCair('outra conexão está usando este WhatsApp (conflito); o serviço parou para não derrubar o número');
            return;
          }
          await dormir(20000 * conflitos);
        } else {
          await dormir(Math.min(30000, 2000 * tentativas)); // sem martelar o WhatsApp
        }
        abrir().catch((e) => { aviso('Falha ao reconectar:', e.message); });
      }
    });
  }

  await abrir();

  /** Baixa a imagem da arte (o endereço é assinado pelo LeadSage). Falhou ou grande demais: devolve null e a mensagem sai só com o texto. */
  async function baixarMidia(midia) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(midia.url, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const dados = Buffer.from(await r.arrayBuffer());
      if (!dados.length || dados.length > 8 * 1024 * 1024) throw new Error('arquivo vazio ou grande demais');
      return { dados, mime: midia.mime || r.headers.get('content-type') || 'image/png' };
    } catch (e) {
      aviso('Não consegui baixar a arte da promoção; a mensagem segue só com o texto:', e.message);
      return null;
    }
  }

  return {
    get pronto() { return pronto; },
    async enviar(telefone, texto, digitandoMs, chatId = '', midia = null) {
      try {
        if (!sock || !pronto) return { ok: false, erro: 'O WhatsApp não está conectado agora.' };
        let jid;
        if (chatId) jid = paraJid(chatId);
        else if (destinos.get(telefone)) jid = paraJid(destinos.get(telefone));
        else if (String(telefone).length >= 14) jid = `${telefone}@lid`;
        else {
          // número novo: confere se existe no WhatsApp (número inválido pesa contra a conta)
          const r = await conferirNumero(sock, telefone);
          if (r.nao) return { ok: false, erro: 'Esse número não está no WhatsApp.' };
          if (!r.jid) return { ok: false, erro: '[incerto] O WhatsApp não respondeu se esse número existe.' };
          jid = r.jid;
        }
        const espera = Math.min(9000, Math.max(0, Number(digitandoMs) || 0));
        await sock.sendPresenceUpdate('composing', jid).catch(() => {});
        await dormir(espera);
        await sock.sendPresenceUpdate('paused', jid).catch(() => {});
        envios.registrar(texto);
        // a arte da promoção vai como imagem, com o texto na legenda; se não der para baixá-la, a mensagem segue só com o texto
        const arquivo = midia && midia.url ? await baixarMidia(midia) : null;
        const conteudo = arquivo
          ? (arquivo.mime === 'application/pdf'
            ? { document: arquivo.dados, mimetype: arquivo.mime, fileName: midia.nome || 'promocao.pdf', caption: texto }
            : { image: arquivo.dados, mimetype: arquivo.mime, caption: texto })
          : { text: texto };
        const enviada = await sock.sendMessage(jid, conteudo);
        if (!enviada?.key?.id) return { ok: false, erro: 'o WhatsApp não devolveu o envio' };
        // só conta como enviada quando o servidor do WhatsApp confirma; sem isso a tela dizia "enviado" e o celular não tinha nada
        const confirmacao = await entregas.aguardar(enviada.key.id, 25000);
        if (confirmacao === 0) return { ok: false, erro: 'o WhatsApp recusou a mensagem (o número pode estar restrito)' };
        if (confirmacao === null) return { ok: false, erro: 'o WhatsApp não confirmou o envio (o número pode estar restrito ou sem conexão)' };
        guardar({ ...enviada, key: { ...enviada.key, fromMe: true }, message: { conversation: texto }, status: confirmacao });
        return { ok: true, entrega: confirmacao };
      } catch (e) {
        return { ok: false, erro: String(e.message || e).slice(0, 200) };
      }
    },
    /** Resposta feita pelo dono direto no chat do LeadSage. */
    async enviarNoChat(chatId, texto) {
      if (!sock || !pronto) throw new Error('O WhatsApp não está conectado agora.');
      envios.registrar(texto);
      const enviada = await sock.sendMessage(paraJid(chatId), { text: texto });
      if (!enviada?.key?.id) throw new Error('o WhatsApp não devolveu o envio');
      const confirmacao = await entregas.aguardar(enviada.key.id, 25000);
      if (confirmacao === 0) throw new Error('o WhatsApp recusou a mensagem (o número pode estar restrito)');
      if (confirmacao === null) throw new Error('o WhatsApp não confirmou o envio: a mensagem pode não ter chegado');
      const msg = { ...enviada, key: { ...enviada.key, remoteJid: paraJid(chatId), fromMe: true }, message: { conversation: texto }, status: confirmacao };
      guardar(msg);
      return resumoBaileys(msg);
    },
    async chats(limite = 40) { return historico.chats(limite); },
    async mensagens(chatId, limite = 60) { return historico.mensagens(chatId, limite); },
    async lida(chatId) { historico.lida(chatId); },
    digitar: (contato, ligado) => (ligado ? digitando.iniciar(contato) : digitando.parar(contato)),
    diagnostico: () => ({ fonteChats: 'historico', fonteMensagens: 'historico', erros: {} }),
    async parar() { parado = true; try { sock?.end(undefined); } catch { /* já fechou */ } await auth?.descarregar(); },
    /** Sai do número (some da lista de aparelhos conectados) e apaga a sessão. */
    async sair() {
      parado = true;
      try { await sock?.logout(); } catch { /* já estava fora */ }
      try { sock?.end(undefined); } catch { /* idem */ }
      rmSync(authDir, { recursive: true, force: true });
      await auth?.apagar();
    },
  };
}
