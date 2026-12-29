/**
 * O chat do WhatsApp dentro do LeadSage, como no WhatsApp Web.
 *
 * Mostra todas as conversas do número conectado (as do robô e as suas), com as mensagens
 * de verdade, e deixa você responder. Os dados vêm do Conector, no computador do usuário:
 * nada disso é guardado na nuvem. O robô aparece como um selo nas conversas que ele atende
 * e pausa sozinho quando você assume uma conversa respondendo por aqui.
 */
import { foneBonito } from '../lib/leadsSalvos';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, CheckCheck, ChevronLeft, Clock, Power, RefreshCw, Search, Send, UserRound, Wifi } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { ehEmpresa } from '../lib/modoDaConta';
import { conectorLocal, versaoAntiga, type ChatWhats, type EstadoConector, type FonteLista } from '../lib/conectorLocal';
import { whats } from '../lib/whats';
import { sondar } from '../lib/sondagem';
import { aindaEsperando, iguais, chaveDoTelefone, juntarFalas, type Fala } from '../lib/conversaCompleta';
import { CampoDeResposta, comLinks } from './conversaUi';
import { WhatsAppIcon } from './BrandIcons';
import type { RoboConversaResumo } from '../types';

type Filtro = 'todas' | 'naoLidas' | 'robo' | 'grupos';

const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'naoLidas', rotulo: 'Não lidas' },
  { id: 'robo', rotulo: 'Com o robô' },
  { id: 'grupos', rotulo: 'Grupos' },
];

/** A letra do nome, ou um ícone de pessoa quando o contato só tem número. */
const Avatar: React.FC<{ nome: string; className: string }> = ({ nome, className }) => {
  const letra = (nome || '').trim().match(/\p{L}/u)?.[0];
  return (
    <div className={`${className} rounded-full bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>
      {letra ? letra.toUpperCase() : <UserRound className="w-1/2 h-1/2 text-slate-400" />}
    </div>
  );
};

const hora = (s: number) => (s ? new Date(s * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

const dataCurta = (s: number) => {
  if (!s) return '';
  const d = new Date(s * 1000);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return hora(s);
  const ontem = new Date(hoje.getTime() - 86400000);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

const dia = (s: number) => {
  const d = new Date(s * 1000);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  const ontem = new Date(hoje.getTime() - 86400000);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
};

const Tique: React.FC<{ status: number }> = ({ status }) => {
  if (status >= 3) return <CheckCheck className="w-3.5 h-3.5 text-sky-500" />;
  if (status === 2) return <CheckCheck className="w-3.5 h-3.5 text-slate-400" />;
  if (status === 1) return <Check className="w-3.5 h-3.5 text-slate-400" />;
  return <Clock className="w-3 h-3 text-slate-400" />;
};

export const ChatWhatsApp: React.FC<{ irConectar: () => void }> = ({ irConectar }) => {
  const [chats, setChats] = useState<ChatWhats[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [fonte, setFonte] = useState<FonteLista>('');
  // true quando o chat vem pelo servidor (celular): o Conector local não alcança este aparelho
  const [remoto, setRemoto] = useState(false);
  const [idade, setIdade] = useState(0);
  const [detalhe, setDetalhe] = useState('');
  const [estado, setEstado] = useState<EstadoConector | null>(null);
  const [robo, setRobo] = useState<RoboConversaResumo[]>([]);
  // null: ainda não sei (ou o plano não tem robô); false: desligado no geral
  const [roboLigado, setRoboLigado] = useState<boolean | null>(null);
  const [ligando, setLigando] = useState(false);
  const [aberto, setAberto] = useState<ChatWhats | null>(null);
  const [mensagens, setMensagens] = useState<Fala[]>([]);
  const [lendo, setLendo] = useState(false);                                    // primeira leitura da conversa aberta
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});       // cada conversa guarda o que você começou a escrever
  const [pendentes, setPendentes] = useState<Record<string, Fala[]>>({});
  const jaLidas = useRef(new Map<string, Fala[]>());                            // reabrir uma conversa mostra na hora o que já tinha
  const guardadas = useRef(new Map<string, { marca: string; mensagens: any[] }>());
  const abertoId = useRef('');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const painel = useRef<HTMLDivElement>(null);
  const [limite, setLimite] = useState(60);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const alturaAntes = useRef(0);
  const chatsVistos = useRef(0);
  const [viaNuvem, setViaNuvem] = useState(false);

  const carregarChats = useCallback(async () => {
    try {
      const l = await whats.chats(80);
      if (l === null) {
        // falha passageira: se já havia conversas na tela, elas ficam (não some para voltar depois)
        if (chatsVistos.current === 0) { setOffline(true); setEstado(await whats.estado().catch(() => null)); }
        return;
      }
      setOffline(false);
      // lista vazia depois de ter conversas é leitura ruim, não "apagou tudo": mantém a que já estava
      if (l.chats.length > 0 || chatsVistos.current === 0) { chatsVistos.current = l.chats.length; setChats(l.chats); }
      setFonte(l.fonte);
      setRemoto(l.remoto);
      setViaNuvem(Boolean(l.nuvem));
      setIdade(l.idade_s ?? 0);
    } catch (e: any) {
      // o Conector respondeu, mas não conseguiu ler as conversas
      setOffline(true);
      setEstado(await whats.estado().catch(() => null));
      setErro(e?.message || 'Não foi possível ler as conversas do WhatsApp.');
      conectorLocal.diagnostico().then(d => setDetalhe(d ? JSON.stringify(d.erros || d, null, 1) : '')).catch(() => {});
    }
  }, []);

  const carregarRobo = useCallback(async () => {
    try { setRobo(await api.roboConversas()); } catch { /* sem plano do robô: o chat funciona sem os selos */ }
    try { setRoboLigado(Boolean((await api.roboConfig()).ativo)); } catch { setRoboLigado(null); }
  }, []);

  const ligarRobo = async () => {
    setLigando(true);
    try { await api.roboSalvarConfig({ ativo: true }); setRoboLigado(true); }
    catch (e: any) { setErro(e?.message || 'Não foi possível ligar o robô.'); }
    finally { setLigando(false); }
  };

  useEffect(() => {
    void carregarChats();
    void carregarRobo();
    const a = sondar(carregarChats, 6000);
    const b = sondar(carregarRobo, 30000);
    return () => { a(); b(); };
  }, [carregarChats, carregarRobo]);

  /** O que o LeadSage guardou desta pessoa. Só pede de novo quando a conversa mudou. */
  const lerGuardadas = useCallback(async (chat: ChatWhats): Promise<any[] | null> => {
    const r = roboRef.current.find(c => c.canal === 'whatsapp' && chaveDoTelefone(c.contato) === chaveDoTelefone(chat.telefone || chat.id));
    if (!r) return null;
    const antes = guardadas.current.get(r.id), marca = `${r.atualizado}|${r.total}`;
    if (antes?.marca === marca) return antes.mensagens;
    try {
      const mensagensGuardadas = (await api.roboConversa(r.id)).mensagens;
      guardadas.current.set(r.id, { marca, mensagens: mensagensGuardadas });
      return mensagensGuardadas;
    } catch { return antes?.mensagens || null; }
  }, []);

  const carregarMensagens = useCallback(async (chat: ChatWhats, max: number) => {
    const mostrar = (l: Fala[]) => {
      jaLidas.current.set(chat.id, l);
      if (abertoId.current !== chat.id) return;                                 // a pessoa já abriu outra conversa
      setMensagens(l);
      setPendentes(p => (p[chat.id]?.length ? { ...p, [chat.id]: aindaEsperando(p[chat.id], l) } : p));
    };
    let falha = '';
    // as duas fontes juntas: o WhatsApp e o que o LeadSage guardou. Quem chegar primeiro já aparece.
    const doWhats = whats.mensagens(chat.id, max, remoto).catch((e: any) => { falha = e?.message || 'sem resposta'; return null; });
    const doLeadSage = lerGuardadas(chat);
    if (!jaLidas.current.has(chat.id)) void doLeadSage.then(g => { if (g?.length && !jaLidas.current.has(chat.id)) mostrar(juntarFalas([], g)); });
    const [m, g] = await Promise.all([doWhats, doLeadSage]);
    if (abertoId.current === chat.id) setLendo(false);
    if (m === null && g === null) {
      if (abertoId.current === chat.id && falha && !jaLidas.current.get(chat.id)?.length) setErro(`Não consegui ler esta conversa agora (${falha}). Tentando de novo…`);
      return;
    }
    const nova = juntarFalas(m || [], g || []);
    // o WhatsApp não respondeu desta vez: não troca o que já está na tela por menos mensagens
    if (m === null && (jaLidas.current.get(chat.id)?.length || 0) > nova.length) return;
    if (abertoId.current === chat.id) setErro(e => (e.startsWith('Não consegui ler') ? '' : e));
    mostrar(nova);
  }, [remoto, lerGuardadas]);

  useEffect(() => {
    abertoId.current = aberto?.id || '';
    if (!aberto) return;
    const ja = jaLidas.current.get(aberto.id) || [];
    setMensagens(ja);
    setLendo(!ja.length);
    setErro('');
    setAviso('');
    setLimite(60);
    void carregarMensagens(aberto, 60);
    whats.lida(aberto.id, remoto).then(carregarChats).catch(() => {});
  }, [aberto?.id, carregarMensagens, carregarChats]); // eslint-disable-line react-hooks/exhaustive-deps

  // atualiza a conversa aberta; o mesmo limite vale para as mensagens antigas já carregadas
  useEffect(() => {
    if (!aberto) return;
    return sondar(() => { void carregarMensagens(aberto, limite); }, remoto ? 4000 : 3000);
  }, [aberto?.id, limite, carregarMensagens, remoto]);

  // Rola SÓ a lista de mensagens (nunca a página): ao abrir, vai para o fim; com mensagem nova,
  // só desce se você já estava perto do fim, para não puxar quem está lendo o histórico.
  const ultimoId = useRef('');
  useEffect(() => { ultimoId.current = ''; }, [aberto?.id]);
  useEffect(() => {
    const el = painel.current;
    if (!el || !mensagens.length) return;
    const fimId = mensagens[mensagens.length - 1].id;
    if (alturaAntes.current) {
      // acabou de carregar mensagens mais antigas: mantém o que você estava vendo no mesmo lugar
      el.scrollTop = el.scrollHeight - alturaAntes.current;
      alturaAntes.current = 0;
    } else if (!ultimoId.current) {
      el.scrollTop = el.scrollHeight;
    } else if (fimId !== ultimoId.current && el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
    ultimoId.current = fimId;
  }, [mensagens]);

  const carregarMaisAntigas = async () => {
    if (!aberto || carregandoMais) return;
    setCarregandoMais(true);
    alturaAntes.current = painel.current?.scrollHeight || 0;
    const novo = limite + 60;
    setLimite(novo);
    await carregarMensagens(aberto, novo);
    setCarregandoMais(false);
  };

  // a conversa do robô que corresponde a um chat (pelo telefone)
  const doRobo = useMemo(() => {
    const mapa = new Map<string, RoboConversaResumo>();
    robo.filter(c => c.canal === 'whatsapp' && c.origem !== 'envio').forEach(c => mapa.set(chaveDoTelefone(c.contato), c));
    return mapa;
  }, [robo]);
  const conversaDoRobo = (c: ChatWhats | null) => (c && !c.grupo ? doRobo.get(chaveDoTelefone(c.telefone || c.id)) : undefined);

  // as conversas do robô também aparecem aqui (as mesmas de "Todos os canais"): se o WhatsApp ainda não entregou
  // uma conversa, ela já está na lista, com o que o LeadSage guardou dela
  const chatsComRobo = useMemo<ChatWhats[]>(() => {
    const base = chats || [];
    const tem = new Set(base.filter(c => !c.grupo).map(c => chaveDoTelefone(c.telefone || c.id)));
    const extras: ChatWhats[] = [];
    for (const r of robo) {
      if (r.canal !== 'whatsapp') continue;
      const dig = (r.contato || '').replace(/\D/g, '');
      if (dig.length < 10 || tem.has(chaveDoTelefone(dig))) continue;
      tem.add(chaveDoTelefone(dig));
      extras.push({
        id: `${dig}@c.us`, nome: r.nome || `+${dig}`, grupo: false, telefone: dig, naoLidas: 0,
        quando: Math.floor((Date.parse(r.atualizado) || 0) / 1000),
        ultima: r.ultima ? { texto: r.ultima.texto, minha: r.ultima.de !== 'contato' } : null,
      });
    }
    return [...base, ...extras].sort((a, b) => b.quando - a.quando);
  }, [chats, robo]);
  const roboRef = useRef<RoboConversaResumo[]>([]);
  roboRef.current = robo;

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return chatsComRobo.filter(c => {
      if (filtro === 'grupos' ? !c.grupo : c.grupo) return false;
      if (filtro === 'naoLidas' && !c.naoLidas) return false;
      if (filtro === 'robo') { const r = conversaDoRobo(c); if (!r || r.contato_robo || !r.robo_ativo) return false; }
      return !q || `${c.nome} ${c.telefone}`.toLowerCase().includes(q);
    });
  }, [chatsComRobo, filtro, busca, doRobo]);

  const naoLidasTotal = chatsComRobo.filter(c => !c.grupo).reduce((n, c) => n + (c.naoLidas ? 1 : 0), 0);

  const [enviandoPrevia, setEnviandoPrevia] = useState(false);
  const { user: usuarioDaConta } = useApp() as any;
  const ehEmpresaDaConta = ehEmpresa(usuarioDaConta);
  const [temCriativo, setTemCriativo] = useState(false);
  const [enviandoCriativo, setEnviandoCriativo] = useState(false);
  useEffect(() => { api.criativoVer().then(r => setTemCriativo(!!r.existe)).catch(() => setTemCriativo(false)); }, [aberto?.id]);
  const mandarCriativo = async () => {
    if (!aberto) return;
    if (!window.confirm(`Enviar o criativo da promoção para ${aberto.nome} agora?`)) return;
    setEnviandoCriativo(true);
    setErro('');
    try {
      await api.criativoPorTelefone(aberto.telefone, aberto.id);
      setAviso('Criativo enviado.');
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível enviar o criativo.');
    } finally {
      setEnviandoCriativo(false);
    }
  };
  const mandarPrevia = async () => {
    if (!aberto) return;
    if (!window.confirm(`Criar a prévia do site de ${aberto.nome} (se ainda não existe) e enviar o link agora?`)) return;
    setEnviandoPrevia(true);
    setErro('');
    try {
      const r = await api.roboPreviaPorTelefone(aberto.telefone, aberto.id);
      setAviso(`Prévia enviada: ${r.url}`);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível enviar a prévia.');
    } finally {
      setEnviandoPrevia(false);
    }
  };

  const paraORobo = (lista: Fala[]) => lista.filter(m => m.texto).slice(-30).map(m => ({ texto: m.texto, minha: m.minha, quando: m.quando, id: m.id }));

  // Todas as conversas têm o controle do robô: ligar/pausar funciona mesmo em quem o robô nunca atendeu
  const alternarRobo = async () => {
    if (!aberto || aberto.grupo || !aberto.telefone) return;
    const conv = conversaDoRobo(aberto);
    try {
      if (conv) await api.roboLigar(conv.id, !conv.robo_ativo);
      else await api.roboNoChat({ telefone: aberto.telefone, nome: aberto.nome, mensagens: paraORobo(mensagens), ativar: true });
      await carregarRobo();
    } catch (e: any) { setErro(e?.message || 'Não foi possível mudar o robô.'); }
  };

  // A IA lê o contexto de cada conversa que você abre: se o outro lado é propaganda ou outro robô, o robô para ali, com o motivo
  const avaliadas = useRef(new Set<string>());
  useEffect(() => {
    if (!aberto || aberto.grupo || !aberto.telefone || !mensagens.length) return;
    const ultima = mensagens[mensagens.length - 1];
    if (ultima.minha) return;
    const chave = `${aberto.id}|${ultima.id}`;
    if (avaliadas.current.has(chave)) return;
    avaliadas.current.add(chave);
    api.roboNoChat({ telefone: aberto.telefone, nome: aberto.nome, mensagens: paraORobo(mensagens) })
      .then(() => carregarRobo()).catch(() => { avaliadas.current.delete(chave); });
  }, [aberto?.id, mensagens, carregarRobo]); // eslint-disable-line react-hooks/exhaustive-deps

  const texto = aberto ? rascunhos[aberto.id] || '' : '';
  const setTexto = (t: string) => { if (aberto) setRascunhos(r => ({ ...r, [aberto.id]: t })); };

  /** A mensagem aparece na hora, com o relógio, e ganha o tique quando o WhatsApp confirma. Se falhar, fica marcada e o texto volta para o campo. */
  const enviar = async () => {
    const chat = aberto, corpo = texto.trim();
    if (!chat || !corpo) return;
    setErro('');
    const conv = conversaDoRobo(chat);
    const p: Fala = { id: `p${Date.now()}`, texto: corpo, minha: true, quando: Math.floor(Date.now() / 1000), tipo: 'text', midia: false, status: 0,
      iguaisAntes: iguais([...mensagens, ...(pendentes[chat.id] || [])], corpo) };
    setRascunhos(r => ({ ...r, [chat.id]: '' }));
    setPendentes(x => ({ ...x, [chat.id]: [...(x[chat.id] || []), p] }));
    requestAnimationFrame(() => { const el = painel.current; if (el) el.scrollTop = el.scrollHeight; });
    try {
      const m = await whats.enviar(chat.id, corpo, remoto, chat.telefone);
      if (m === null) throw new Error('O Conector não respondeu. Veja se ele está aberto no computador.');
      void carregarMensagens(chat, limite);
      void carregarChats();
      // quem responde por conta própria assume: o robô para de falar por cima
      if (conv && conv.robo_ativo) {
        await api.roboLigar(conv.id, false).catch(() => {});
        setAviso('Você assumiu esta conversa: o robô ficou pausado nela.');
        void carregarRobo();
      }
    } catch (e: any) {
      setPendentes(x => ({ ...x, [chat.id]: (x[chat.id] || []).filter(y => y.id !== p.id) }));
      setRascunhos(r => ({ ...r, [chat.id]: r[chat.id] ? `${corpo}\n${r[chat.id]}` : corpo }));
      setErro(e?.message || 'Não foi possível enviar.');
    }
  };

  // ------------------------------------------------------------ sem conexão
  if (chats === null && offline && !robo.length) {
    return (
      <div className="flex-1 overflow-y-auto p-6 md:p-10 text-center">
        <WhatsAppIcon className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
        {estado?.fase === 'qr' && estado.qr ? (
          <>
            <h3 className="font-bold text-slate-800 mb-1">Escaneie para conectar</h3>
            <img src={estado.qr} alt="QR code do WhatsApp" className="w-56 h-56 mx-auto my-3" />
            <p className="text-slate-500 text-sm">WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b>.</p>
          </>
        ) : estado?.fase === 'codigo' && estado.codigo ? (
          <>
            <h3 className="font-bold text-slate-800 mb-1">Digite este código no WhatsApp</h3>
            <p className="text-3xl font-mono font-black tracking-widest text-emerald-700 my-3 select-all">{estado.codigo}</p>
            <p className="text-slate-500 text-sm">WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b> → <b>Conectar com número de telefone</b>.</p>
          </>
        ) : estado?.fase === 'offline' ? (
          <>
            <h3 className="font-bold text-slate-800 mb-1">O computador do Conector está desligado</h3>
            <p className="text-slate-500 text-sm max-w-md mx-auto">{estado.mensagem}</p>
          </>
        ) : estado?.fase === 'pronto' && erro ? (
          <>
            <h3 className="font-bold text-slate-800 mb-1">O WhatsApp está conectado, mas não consegui ler as conversas</h3>
            <p className="text-sm text-red-600 mb-4 break-words">{erro}</p>
            {versaoAntiga(estado.versao) && (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">
                O Conector aberto no seu computador é uma versão antiga ({estado.versao || 'antes da 2.2'}). Feche a janela preta e abra o arquivo “Conectar-WhatsApp” de novo: ele se atualiza sozinho e o chat passa a funcionar.
              </p>
            )}
            {detalhe && (
              <details className="text-left max-w-md mx-auto mb-4">
                <summary className="text-xs text-slate-400 cursor-pointer">Detalhe técnico</summary>
                <pre className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap">{detalhe}</pre>
              </details>
            )}
            <button onClick={() => { setErro(''); void carregarChats(); }} className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm">
              Tentar de novo
            </button>
            <p className="text-xs text-slate-400 mt-4 max-w-md mx-auto">
              Se continuar, feche a janela preta do Conector e abra o arquivo “Conectar-WhatsApp” de novo: ele se atualiza sozinho.
            </p>
          </>
        ) : estado ? (
          <>
            <h3 className="font-bold text-slate-800 mb-1">{estado.fase === 'pronto' ? 'Carregando suas conversas…' : 'Conectando o WhatsApp…'}</h3>
            <p className="text-slate-500 text-sm">{estado.mensagem}</p>
          </>
        ) : (
          <>
            <h3 className="font-bold text-slate-800 mb-1">Conecte o seu WhatsApp</h3>
            <p className="text-slate-500 text-sm max-w-md mx-auto mb-5">
              Suas conversas aparecem aqui como no WhatsApp Web, e o robô atende as dos seus leads. É só baixar o arquivo de conexão e escanear o QR code.
            </p>
            <button onClick={irConectar} className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm">
              Conectar o WhatsApp
            </button>
            <p className="text-xs text-slate-400 mt-4">Já conectou? Abra o programa “Conectar-WhatsApp” no computador e espere alguns segundos.</p>
          </>
        )}
        {erro && estado?.fase !== 'pronto' && <p className="text-xs text-red-600 mt-3">{erro}</p>}
      </div>
    );
  }

  if (chats === null && !robo.length) return <div className="text-slate-400 text-sm p-8 text-center">Carregando suas conversas…</div>;

  const conv = conversaDoRobo(aberto);
  const falas: Fala[] = aberto ? [...mensagens, ...(pendentes[aberto.id] || [])] : [];

  const notaHistorico = fonte === 'historico';

  // ------------------------------------------------------------------ chat
  return (
    <div className={aberto
      ? 'fixed inset-0 z-[60] bg-white flex md:static md:z-auto md:flex-1 md:min-h-0 md:overflow-hidden'
      : 'flex-1 min-h-0 bg-white overflow-hidden flex'}>
      {/* lista */}
      <div className={`w-full md:w-80 lg:w-96 shrink-0 border-r border-slate-200 flex-col min-h-0 ${aberto ? 'hidden md:flex' : 'flex'}`}>
        <div className="px-3 pt-3 pb-2 border-b border-slate-100 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar ou começar uma conversa" aria-label="Buscar conversa"
                className="w-full pl-9 pr-3 py-2.5 md:py-2 text-base md:text-sm bg-slate-50 border border-slate-200 rounded-xl text-sm placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:bg-white" />
            </div>
            <button onClick={carregarChats} title="Atualizar" className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"><RefreshCw className="w-4 h-4" /></button>
          </div>
          {roboLigado === false && (
            <div className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 flex items-center gap-2">
              <Bot className="w-4 h-4 shrink-0" />
              <span className="flex-1">O robô está <b>desligado</b>: ninguém é respondido sozinho.</span>
              <button onClick={ligarRobo} disabled={ligando} className="shrink-0 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-60">
                {ligando ? '…' : 'Ligar'}
              </button>
            </div>
          )}
          {remoto && (
            <p className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1.5">
              {viaNuvem ? 'Ligado direto na nuvem: as conversas aparecem em tempo real. O WhatsApp só entrega o histórico antigo ao conectar o aparelho; mensagens novas entram sozinhas.' : <>Vendo pelo celular{idade > 15 ? ` · atualizado há ${idade}s` : ''}. O WhatsApp fica ligado no computador do Conector; a primeira atualização pode levar até 1 minuto.{whats.diagnosticoDireto() ? ` (Leitura direta: ${whats.diagnosticoDireto()})` : ''}</>}
            </p>
          )}
          {notaHistorico && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Mostrando as conversas desde que o Conector foi ligado. A leitura completa do WhatsApp está indisponível agora.
            </p>
          )}
          <div className="flex gap-1.5 flex-wrap" role="tablist" aria-label="Filtrar conversas">
            {FILTROS.map(f => (
              <button key={f.id} role="tab" aria-selected={filtro === f.id} onClick={() => setFiltro(f.id)}
                className={`px-3.5 py-2 md:px-3 md:py-1.5 rounded-full text-sm md:text-xs font-bold border transition-colors ${
                  filtro === f.id ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                {f.rotulo}{f.id === 'naoLidas' && naoLidasTotal ? ` (${naoLidasTotal})` : ''}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
          {!filtrados.length && <p className="text-sm text-slate-400 text-center py-10 px-4">{remoto && !(chats || []).length ? 'Ainda não há conversas guardadas. Elas aparecem aqui conforme as mensagens chegam; a nuvem passa a guardar o histórico e ele não some mais ao reiniciar.' : 'Nenhuma conversa aqui.'}</p>}
          {filtrados.map(c => {
            const r = conversaDoRobo(c);
            return (
              <button key={c.id} onClick={() => setAberto(c)}
                className={`w-full text-left px-4 py-3.5 md:py-3 border-b border-slate-50 hover:bg-slate-50 flex gap-3 ${aberto?.id === c.id ? 'bg-emerald-50/60' : ''}`}>
                <Avatar nome={c.nome} className="w-12 h-12 md:w-10 md:h-10 text-lg md:text-base" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-base md:text-sm text-slate-800 truncate">{c.nome}</span>
                    <span className={`text-[11px] shrink-0 ${c.naoLidas ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>{dataCurta(c.quando)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm md:text-xs text-slate-500 truncate flex-1">{c.ultima?.minha ? 'Você: ' : ''}{c.ultima?.texto}</p>
                    {r && r.contato_robo && (
                      <span title={`${r.motivo || 'Parece outro robô ou propaganda'}: o robô parou. Abra a conversa para reativar.`} className="shrink-0 flex items-center gap-1 text-amber-600">
                        <span className="text-[10px] font-bold bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">outro robô</span>
                        <Bot className="w-4 h-4" />
                      </span>
                    )}
                    {r && !r.contato_robo && (
                      <span title={r.precisa_humano ? 'O robô precisa de você' : r.robo_ativo ? 'O robô atende' : 'Robô pausado'}
                        className={`shrink-0 ${r.precisa_humano ? 'text-amber-500' : r.robo_ativo ? 'text-blue-600' : 'text-slate-400'}`}>
                        <Bot className="w-4 h-4" />
                      </span>
                    )}
                    {!r && !c.grupo && c.telefone && (
                      <span title="Robô desligado nesta conversa: abra e ligue quando quiser" className="shrink-0 text-slate-300">
                        <Bot className="w-4 h-4" />
                      </span>
                    )}
                    {c.naoLidas > 0 && (
                      <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-white text-[11px] font-bold flex items-center justify-center">{c.naoLidas}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* conversa */}
      <div className={`flex-1 flex-col min-w-0 min-h-0 ${aberto ? 'flex' : 'hidden md:flex'}`}>
        {!aberto ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-sm gap-2 bg-[#f4f1ea]">
            <WhatsAppIcon className="w-12 h-12 text-slate-300" />
            Escolha uma conversa
            <span className="flex items-center gap-1 text-xs text-emerald-600"><Wifi className="w-3.5 h-3.5" /> Conectado{estado?.numero ? ` · ${estado.numero}` : ''}</span>
          </div>
        ) : (
          <>
            <div className="px-3 md:px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 border-b border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-2.5 bg-white shrink-0">
              <button onClick={() => setAberto(null)} className="md:hidden p-2 -ml-1 text-slate-600 rounded-full active:bg-slate-100" aria-label="Voltar"><ChevronLeft className="w-6 h-6" /></button>
              <Avatar nome={aberto.nome} className="w-10 h-10 md:w-9 md:h-9" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-base text-slate-800 truncate">{(aberto.nome && aberto.nome.trim()) || (aberto.telefone ? foneBonito(aberto.telefone) : 'Contato')}</p>
                <p className="text-[13px] md:text-xs text-slate-500">{aberto.grupo ? 'Grupo' : (aberto.nome && aberto.nome.trim() && aberto.telefone) ? foneBonito(aberto.telefone) : ''}</p>
              </div>
              <div className="w-full md:w-auto flex items-center gap-2 overflow-x-auto md:overflow-visible pb-0.5 md:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {!aberto.grupo && aberto.telefone && temCriativo && (
                <button onClick={mandarCriativo} disabled={enviandoCriativo} title="Envia o flyer ou card da promoção cadastrado no Robô"
                  className="min-h-10 md:min-h-0 shrink-0 px-3.5 md:px-3 py-2 md:py-1.5 rounded-xl text-[13px] md:text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap">
                  {enviandoCriativo ? 'Enviando…' : 'Enviar criativo'}
                </button>
              )}
              {!aberto.grupo && aberto.telefone && !ehEmpresaDaConta && (
                <button onClick={mandarPrevia} disabled={enviandoPrevia} title="Cria a prévia do site deste lead (se não existe) e envia o link"
                  className="min-h-10 md:min-h-0 shrink-0 px-3.5 md:px-3 py-2 md:py-1.5 rounded-xl text-[13px] md:text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap">
                  {enviandoPrevia ? 'Enviando…' : 'Enviar prévia'}
                </button>
              )}
              {!aberto.grupo && aberto.telefone && (
                <button onClick={alternarRobo}
                  title={conv?.robo_ativo ? 'Clique para pausar o robô nesta conversa' : 'Clique para o robô responder nesta conversa'}
                  className={`min-h-10 md:min-h-0 shrink-0 px-3.5 md:px-3 py-2 md:py-1.5 rounded-xl text-[13px] md:text-xs font-bold flex items-center gap-1.5 whitespace-nowrap ${
                    conv?.precisa_humano || conv?.contato_robo ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                      : conv?.robo_ativo ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                  <Power className="w-3.5 h-3.5" /> {conv?.robo_ativo ? 'Robô respondendo' : conv?.contato_robo ? 'Robô parou: reativar' : 'Robô desligado: ligar'}
                </button>
              )}
              </div>
            </div>

            {conv?.contato_robo && (
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <b>{conv.motivo || 'Parece outro robô ou propaganda'}.</b> O robô parou de responder para não ficar conversando com uma máquina. Se for uma pessoa, clique em <b>Robô parou: reativar</b>.
              </div>
            )}
            {conv?.silencio && !conv.precisa_humano && !conv.contato_robo && (
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-xs text-slate-600">O robô não respondeu: {conv.silencio}</div>
            )}
            {conv?.precisa_humano && conv.motivo && (
              <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-100 text-sm text-amber-800"><b>O robô parou:</b> {conv.motivo}</div>
            )}

            <div ref={painel} data-painel="mensagens" className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 md:px-4 py-3 space-y-1.5 bg-[#f4f1ea] [overflow-anchor:none]">
              <div className="max-w-4xl mx-auto space-y-1.5">
              {!falas.length && (
                <p className="text-sm text-slate-500 text-center py-10">{lendo ? 'Carregando as mensagens…' : 'Nenhuma mensagem carregada desta conversa ainda. As novas aparecem aqui assim que chegarem.'}</p>
              )}
              {mensagens.length >= limite && (
                <div className="flex justify-center pb-2">
                  <button onClick={carregarMaisAntigas} disabled={carregandoMais}
                    className="text-xs font-bold text-emerald-700 bg-white/90 hover:bg-white rounded-full px-4 py-1.5 shadow-sm disabled:opacity-60">
                    {carregandoMais ? 'Carregando…' : 'Ver mensagens anteriores'}
                  </button>
                </div>
              )}
              {falas.map((m, i) => {
                const nova = i === 0 || dia(m.quando) !== dia(falas[i - 1].quando);
                return (
                  <React.Fragment key={m.id || i}>
                    {nova && m.quando > 0 && (
                      <div className="flex justify-center py-2">
                        <span className="text-[11px] font-semibold text-slate-500 bg-white/80 rounded-full px-3 py-1 shadow-sm">{dia(m.quando)}</span>
                      </div>
                    )}
                    <div className={`flex ${m.minha ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] md:max-w-[72%] min-w-0 px-3 py-2 rounded-xl text-base md:text-[15px] leading-snug text-slate-800 whitespace-pre-wrap [overflow-wrap:anywhere] shadow-sm ${
                        m.minha ? 'bg-[#d9fdd3] rounded-tr-sm' : 'bg-white rounded-tl-sm'} ${m.texto.startsWith('[') ? 'italic text-slate-500' : ''}`}>
                        {m.autor === 'robo' && <span className="flex items-center gap-1 text-xs font-bold text-emerald-800 mb-0.5"><Bot className="w-3.5 h-3.5" /> Robô</span>}
                        {m.miniatura && <img src={m.miniatura} alt="" className="rounded-lg mb-1 max-h-60 max-w-full object-contain" />}
                        {m.miniatura && m.texto.startsWith('[') ? '' : comLinks(m.texto, false)}
                        {m.falhou && <span className="block text-xs mt-1 font-semibold text-red-700">Não enviada: {m.falhou}</span>}
                        <span className="float-right ml-3 mt-2 flex items-center gap-1 text-[11px] text-slate-500">
                          {hora(m.quando)} {m.minha && !m.falhou && <Tique status={m.status} />}
                        </span>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              </div>
            </div>

            <div className="p-2 md:px-4 md:py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-3 border-t border-slate-200 bg-slate-100 shrink-0">
              <div className="max-w-4xl mx-auto">
              {aviso && <p className="text-xs text-amber-700 mb-2">{aviso}</p>}
              {erro && <p className="text-xs text-red-600 mb-2">{erro}</p>}
              <div className="flex items-end gap-2">
                <CampoDeResposta valor={texto} mudar={setTexto} enviar={enviar} dica="Digite uma mensagem" />
                <button onClick={enviar} disabled={!texto.trim()} title="Enviar" aria-label="Enviar"
                  className="w-12 h-12 shrink-0 rounded-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-slate-300 text-white flex items-center justify-center"><Send className="w-5 h-5" /></button>
              </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
