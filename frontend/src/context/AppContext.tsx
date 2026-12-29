import { comModoLocal, esquecerModoNovo, espacoDoModo, lerModoLocal, lerModoNovo, modoDaConta } from '../lib/modoDaConta';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, definirModoAtivo } from '../services/api';
import { aplicarModoDoEndereco, conferirAvisosDoCelular } from '../lib/avisosNoCelular';
import type { User as FirebaseUser } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { nomesDosQueSairam, saiuPelaRegua } from '../lib/regua';
import { ESPERA_DA_SESSAO_MS, lembrarSessao, pedirArmazenamentoDurável, sessaoLembrada } from '../lib/sessao';
import { rodandoNativo } from '../lib/pwa';
import { colherRedirecionamento } from '../lib/autenticacao';
import { sondar } from '../lib/sondagem';
import { ehSalvo, salvoPeloServidor } from '../lib/leadsSalvos';
import type { LeadItem, PipelineItem, SearchHistoryItem, SuggestedNiche, UserProfile } from '../types';

// O servidor so precisa do que o robo usa para conversar e do que o card
// mostra; mandar o lead inteiro (avaliacoes, horarios) pesaria a cada busca.
const CAMPOS_PIPELINE = [
  'id', 'name', 'company', 'phone', 'email', 'niche', 'city', 'website', 'instagram',
  'rating', 'rating_count', 'missingDigitalAssets', 'diagnosis', 'hooks', 'opportunityScore',
  'maps_url', 'pipeline_stage', 'salvo_em',
] as const;

const fotoDoLead = (l: LeadItem): Record<string, unknown> => {
  const foto: Record<string, unknown> = {};
  for (const c of CAMPOS_PIPELINE) {
    const v = (l as any)[c];
    if (v !== undefined && v !== null && v !== '') foto[c] = v;
  }
  return foto;
};

// Quem escreveu sem estar na busca nasce no servidor; aqui vira um card.
const leadDeItem = (i: PipelineItem): LeadItem => {
  const f = (i.lead || {}) as Partial<LeadItem>;
  const nome = f.company || f.name || 'Novo contato';
  return {
    id: i.id, name: f.name || nome, avatar: '', role: '', niche: f.niche || '', company: nome,
    location: f.city || '', city: f.city || '', email: f.email || '', phone: f.phone || '',
    whatsapp: !!f.phone, socials: {}, quality_score: 0, verified: false, outreach_status: 'Respondido',
    ...f,
  } as LeadItem;
};

const mesclarPipeline = (atuais: LeadItem[], itens: PipelineItem[]): LeadItem[] => {
  const porId = new Map(itens.map(i => [i.id, i]));
  const vistos = new Set<string>();
  // quem a régua de abordagens encerrou (sem resposta) sai de Meus Leads e do pipeline
  const saida = atuais.filter(l => !saiuPelaRegua(l, porId.get(l.id))).map(l => {
    vistos.add(l.id);
    const i = porId.get(l.id);
    if (!i) return l;
    const ultimo = (i.historico || [])[(i.historico || []).length - 1];
    return {
      ...l, pipeline_stage: i.etapa, pipeline_por: ultimo?.por, pipeline_motivo: ultimo?.motivo, pipeline_em: ultimo?.em,
      pipeline_origem: i.origem, qualificacao: i.qualificacao, salvo: l.salvo === true || salvoPeloServidor(i.origem, i.etapa),
      agente: i.agente, previa_visitas: i.previa_abertura?.visitas, previa_ultima: i.previa_abertura?.ultima,
      reuniao_em: i.reuniao_em, reuniao_texto: i.reuniao_texto,
    };
  });
  for (const i of itens) {
    if (vistos.has(i.id) || i.encerrado) continue;
    // sobra de busca no servidor ("Novo Lead" que ninguém escolheu) não é lead e não é resultado desta busca:
    // trazer isso de volta misturava pesquisas antigas nos resultados de uma pesquisa nova
    if (!salvoPeloServidor(i.origem, i.etapa)) continue;
    const ultimo = (i.historico || [])[(i.historico || []).length - 1];
    saida.push({
      ...leadDeItem(i), pipeline_stage: i.etapa, pipeline_por: ultimo?.por, pipeline_motivo: ultimo?.motivo, pipeline_em: ultimo?.em,
      pipeline_origem: i.origem, qualificacao: i.qualificacao, salvo: salvoPeloServidor(i.origem, i.etapa),
      agente: i.agente, previa_visitas: i.previa_abertura?.visitas, previa_ultima: i.previa_abertura?.ultima,
      reuniao_em: i.reuniao_em, reuniao_texto: i.reuniao_texto,
    });
  }
  return saida;
};

interface AppContextType {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  authLoading: boolean;
  /** Havia login neste navegador e o F5 não o devolveu: a tela de entrada explica em vez de parecer um deslogamento sem motivo. */
  sessaoPerdida: { email: string } | null;
  /** Leads que saíram sozinhos porque a régua de abordagens terminou sem resposta (para avisar). */
  saidasDaRegua: string[];
  limparSaidasDaRegua: () => void;
  leads: LeadItem[];
  setLeads: React.Dispatch<React.SetStateAction<LeadItem[]>>;
  history: SearchHistoryItem[];
  setHistory: React.Dispatch<React.SetStateAction<SearchHistoryItem[]>>;
  suggestedNiches: SuggestedNiche[];
  currentNiche: string;
  setCurrentNiche: (niche: string) => void;
  currentLocation: string;
  setCurrentLocation: (loc: string) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  
  // Modals
  isCreditModalOpen: boolean;
  setIsCreditModalOpen: (open: boolean) => void;
  isProfileModalOpen: boolean;
  setIsProfileModalOpen: (open: boolean) => void;
  isIntegrationsModalOpen: boolean;
  setIsIntegrationsModalOpen: (open: boolean) => void;
  isExportModalOpen: boolean;
  setIsExportModalOpen: (open: boolean) => void;
  isDemoSiteModalOpen: boolean;
  setIsDemoSiteModalOpen: (open: boolean) => void;
  demoSiteData: any;
  setDemoSiteData: (data: any) => void;
  
  selectedLeadForMessage: LeadItem | null;
  setSelectedLeadForMessage: (lead: LeadItem | null) => void;

  selectedProfileLead: LeadItem | null;
  setSelectedProfileLead: (lead: LeadItem | null) => void;

  // Actions
  refreshUserData: () => Promise<void>;
  atualizarPipeline: () => Promise<void>;
  /** "Gerenciar agente": quem atende o lead (robô com um jeito, ou você). */
  definirAgente: (leadId: string, agente: string) => Promise<void>;
  performLeadSearch: (niche: string, location: string, limit?: number) => Promise<void>;
  resetWorkspace: () => void;
  /** Escolhe leads dos resultados para entrar em Meus Leads (e no pipeline). */
  salvarLeads: (ids: string[]) => Promise<void>;
  /** Tira leads de Meus Leads (e do pipeline). */
  removerLeads: (ids: string[]) => Promise<void>;
  alternarFavorito: (id: string) => void;
  /** Some só com os resultados de busca que ninguém escolheu. */
  limparResultados: () => void;
  /** Leads marcados em Meus Leads para começar o contato (aba Fila de envio do robô). */
  leadsParaContato: string[];
  setLeadsParaContato: (ids: string[]) => void;
  viewState: string;
  setViewState: (viewState: string) => void;
  // Site que o construtor deve reabrir. Nulo = criar do zero.
  siteEmEdicao: any | null;
  setSiteEmEdicao: (site: any | null) => void;
  /** O que o Estrategista de proposta deixou preenchido para a tela Propostas abrir. */
  propostaInicial: any | null;
  setPropostaInicial: (p: any | null) => void;
}

const chaveDosLeads = (uid: string) => `LEADSAGE_LEADS:${uid}`;

/**
 * Os leads de uma conta. A versao antiga guardava tudo numa chave unica,
 * compartilhada por todos os logins do aparelho; o primeiro login depois
 * da mudanca herda essa lista e a chave antiga some, para ninguem mais
 * enxergar o que e de outra conta.
 */
function lerLeadsDoDono(uid: string): LeadItem[] {
  try {
    let bruto = localStorage.getItem(chaveDosLeads(uid));
    if (bruto === null) {
      const antigo = uid.includes('~') ? null : localStorage.getItem('LEADSAGE_LEADS');   // a lista antiga é da agência: o espaço da empresa nasce vazio
      if (antigo !== null) {
        bruto = antigo;
        localStorage.setItem(chaveDosLeads(uid), antigo);
        localStorage.removeItem('LEADSAGE_LEADS');
      }
    }
    const dados = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(dados) ? dados : [];
  } catch {
    return [];
  }
}

const TELAS_DO_ENDERECO: Record<string, string> = { 'nova-busca': 'hero', leads: 'workspace', robo: 'robo', conversas: 'conversas', avisos: 'notifications' };

export const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessaoPerdida, setSessaoPerdida] = useState<{ email: string } | null>(null);
  const [saidasDaRegua, setSaidasDaRegua] = useState<string[]>([]);

  // Os leads ficam no navegador, mas separados por conta: quem entra com
  // outro login no mesmo aparelho nao pode ver (nem misturar) os do anterior.
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [donoDosLeads, setDonoDosLeads] = useState<string | null>(null);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [suggestedNiches, setSuggestedNiches] = useState<SuggestedNiche[]>([]);
  
  const [currentNiche, setCurrentNiche] = useState<string>('Farmacêuticos');
  const [currentLocation, setCurrentLocation] = useState<string>('Botucatu, SP');
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const [isCreditModalOpen, setIsCreditModalOpen] = useState<boolean>(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [isIntegrationsModalOpen, setIsIntegrationsModalOpen] = useState<boolean>(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isDemoSiteModalOpen, setIsDemoSiteModalOpen] = useState(false);
  const [demoSiteData, setDemoSiteData] = useState<any>(null);
  const [selectedLeadForMessage, setSelectedLeadForMessage] = useState<LeadItem | null>(null);
  const [selectedProfileLead, setSelectedProfileLead] = useState<LeadItem | null>(null);

  // A URL pode pedir uma tela: os atalhos do app instalado (?tela=leads)
  // e a volta do login do Facebook (?tela=robo&meta=ok). Sem ler isso,
  // os dois caiam no painel inicial como se nada tivesse acontecido.
  const [viewState, setViewState] = useState<string>(() => {
    const pedida = new URLSearchParams(window.location.search).get('tela') || '';
    return TELAS_DO_ENDERECO[pedida] || 'dashboard';
  });
  const [siteEmEdicao, setSiteEmEdicao] = useState<any | null>(null);
  const [propostaInicial, setPropostaInicial] = useState<any | null>(null);

  useEffect(() => {
    // No app empacotado a entrada com Google e por redirecionamento: sem
    // recolher o resultado aqui, o usuario volta do Google para a tela de
    // login em branco, como se nada tivesse acontecido. Na web nao roda.
    if (rodandoNativo()) void colherRedirecionamento();

    let primeiraResposta = true;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const eraPrimeira = primeiraResposta;
      primeiraResposta = false;
      if (!currentUser && eraPrimeira) {
        // F5: o Firebase respondeu "ninguém logado". Se este navegador tinha um login, a sessão pode estar chegando (ou o navegador não a devolveu):
        // espera um instante antes de mostrar a tela de entrada, que nunca deve aparecer só porque a leitura demorou.
        const lembrada = sessaoLembrada();
        if (lembrada) {
          await new Promise(ok => setTimeout(ok, ESPERA_DA_SESSAO_MS));
          if (auth.currentUser) return;   // a sessão chegou: o Firebase avisa de novo e o app entra (authLoading segue ligado até lá)
          console.warn('LeadSage: havia um login neste navegador, mas o Firebase não o devolveu ao recarregar.', { conta: lembrada.email });
          setSessaoPerdida({ email: lembrada.email });
        }
      }
      setFirebaseUser(currentUser);
      if (currentUser) {
        setSessaoPerdida(null);
        lembrarSessao(currentUser.uid, currentUser.email);
        void pedirArmazenamentoDurável();   // o navegador não apaga o login quando faltar espaço
        // o modo que a pessoa usava neste aparelho decide de qual espaço de trabalho abrir (o perfil do servidor confirma logo em seguida)
        aplicarModoDoEndereco(currentUser.uid);   // veio de um aviso do outro modo (?modo=empresa)
        const modoDoAparelho = lerModoLocal(currentUser.uid) ?? 'agencia';
        definirModoAtivo(modoDoAparelho);
        setLeads(lerLeadsDoDono(espacoDoModo(currentUser.uid, modoDoAparelho)));
        setDonoDosLeads(espacoDoModo(currentUser.uid, modoDoAparelho));
        // O app abre assim que o Firebase diz quem é (F5 não espera o servidor acordar); o perfil verdadeiro chega logo em seguida.
        setUser(prev => (prev && prev.id === currentUser.uid ? prev : comModoLocal(api.perfilProvisorio())));
        setAuthLoading(false);
        // Obter dados do perfil e créditos da API backend
        try {
          let profile = await api.getProfile();
          // conta nova que escolheu "agência" ou "empresa" na entrada e cujo perfil ainda não tem o modo: grava agora
          const pendente = lerModoNovo();
          if (pendente && !profile.semDados && !profile.modo) {
            try { profile = await api.updateProfile({ modo: pendente }); esquecerModoNovo(); } catch { /* tenta no próximo login */ }
          } else if (pendente && profile.modo) { esquecerModoNovo(); }
          setUser(comModoLocal(profile));
          // o servidor não respondeu (banco ocupado): tenta de novo até o saldo e o plano verdadeiros chegarem
          if (profile.semDados) {
            let tentativas = 0;
            const reler = async () => {
              if (++tentativas > 8 || auth.currentUser?.uid !== currentUser.uid) return;
              try {
                const p = await api.getProfile();
                if (p.semDados) { setTimeout(reler, 6000); return; }
                setUser(comModoLocal(p));
              } catch { setTimeout(reler, 6000); }
            };
            setTimeout(reler, 4000);
          }
        } catch (error) {
          console.error("Erro ao puxar perfil da API", error);
        }
      } else {
        setUser(null);
        setLeads([]);
        setHistory([]);
        setDonoDosLeads(null);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const refreshUserData = async () => {
    if (!firebaseUser) return;
    try {
      const p = await api.getProfile();
      setUser(p);
      const h = await api.getSearchHistory();
      setHistory(h);
    } catch (err) {
      console.error("Erro ao carregar dados do usuário", err);
    }
  };

  const performLeadSearch = async (niche: string, location: string, limit: number = 10) => {
    setIsLoading(true);
    // os resultados antigos que ninguém escolheu saem; Meus Leads fica como está
    setLeads(prev => prev.filter(ehSalvo));
    setViewState('results');
    try {
      const res = await api.searchLeads({ niche, location, limit });
      setLeads(prev => {
        const jaTem = new Set(prev.map(l => l.id));
        return [...prev, ...res.leads.filter(l => !jaTem.has(l.id)).map(l => ({ ...l, salvo: false }))];
      });
      if (user) {
        setUser({ ...user, credits: res.remaining_credits });
      }
      setCurrentNiche(niche);
      setCurrentLocation(location);
      await refreshUserData();
    } catch (err: any) {
      // Repassa o motivo real para quem chamou mostrar na tela. Antes
      // aparecia um alerta aqui e outro genérico na tela, culpando a
      // chave de API independente da causa.
      throw new Error(err?.message || 'Não foi possível concluir a busca.');
    } finally {
      setIsLoading(false);
    }
  };

  const resetWorkspace = () => {
    setViewState('hero');
    setLeads(prev => prev.filter(ehSalvo));
  };

  // O pipeline mora no servidor: e la que o robo move os cards enquanto
  // conversa. O navegador entrega os leads que tem, pede o estado de volta
  // e mostra o que o robo fez.
  const leadsRef = useRef<LeadItem[]>(leads);
  leadsRef.current = leads;
  const sincronizados = useRef<Set<string>>(new Set());
  // leads que a pessoa excluiu e o servidor ainda não confirmou: nunca voltam à tela, e a exclusão é repetida até o servidor parar de listá-los
  const removidos = useRef<Set<string>>(new Set());

  const atualizarPipeline = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const novos = leadsRef.current.filter(l => ehSalvo(l) && !sincronizados.current.has(l.id));
      if (novos.length) {
        await api.pipelineSincronizar(novos.slice(0, 300).map(fotoDoLead));
        novos.forEach(l => sincronizados.current.add(l.id));
      }
      const { itens: todos } = await api.pipelineListar();
      // o servidor ainda lista algo que a pessoa excluiu (a exclusão falhou ou ainda não chegou): repete a exclusão e não mostra
      const pendentes = todos.filter(i => removidos.current.has(i.id));
      pendentes.forEach(i => { void api.pipelineRemover(i.id).catch(() => {}); });
      const naLista = new Set(todos.map(i => i.id));
      Array.from(removidos.current).forEach(id => { if (!naLista.has(id)) removidos.current.delete(id); });
      const itens = todos.filter(i => !removidos.current.has(i.id));
      leadsRef.current = leadsRef.current.filter(l => !removidos.current.has(l.id));
      const sairam = nomesDosQueSairam(leadsRef.current, itens);
      if (sairam.length) setSaidasDaRegua(prev => Array.from(new Set([...prev, ...sairam])));
      leadsRef.current = leadsRef.current.filter(l => !saiuPelaRegua(l, itens.find(i => i.id === l.id)));
      setLeads(prev => mesclarPipeline(prev, itens));
    } catch {
      // plano sem pipeline ou servidor fora: o quadro local continua valendo
    }
  }, []);

  const updateLeadStage = (leadId: string, stage: string) => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    setLeads(prev => prev.map(l => l.id === leadId
      ? { ...l, salvo: true, pipeline_stage: stage, pipeline_por: 'voce', pipeline_motivo: 'movido por você', pipeline_em: new Date().toISOString() }
      : l));
    api.pipelineMover(leadId, stage, lead ? fotoDoLead(lead) : undefined).catch(() => {});
  };

  const definirAgente = async (leadId: string, agente: string) => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    const antes = lead?.agente;
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, agente } : l));
    try {
      await api.pipelineAgente(leadId, agente, lead ? fotoDoLead(lead) : undefined);
    } catch {
      // o servidor recusou ou está fora: o cartão volta ao que era, para não mostrar um agente que não vale
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, agente: antes } : l));
    }
  };

  const salvarLeads = useCallback(async (ids: string[]) => {
    const alvo = new Set(ids);
    ids.forEach(id => removidos.current.delete(id));        // salvar de novo é pedir o lead de volta
    const agora = new Date().toISOString();
    // o carimbo diz quando entrou em Meus Leads (a fila de envio mostra os mais novos primeiro); quem já tinha carimbo o mantém
    setLeads(prev => prev.map(l => alvo.has(l.id) ? { ...l, salvo: true, salvo_em: l.salvo === true && l.salvo_em ? l.salvo_em : agora, pipeline_stage: l.pipeline_stage || 'Novo Lead' } : l));
    leadsRef.current = leadsRef.current.map(l => alvo.has(l.id) ? { ...l, salvo: true, salvo_em: l.salvo === true && l.salvo_em ? l.salvo_em : agora } : l);
    await atualizarPipeline();
  }, [atualizarPipeline]);

  const removerLeads = useCallback(async (ids: string[]) => {
    const alvo = new Set(ids);
    ids.forEach(id => removidos.current.add(id));
    setLeads(prev => prev.filter(l => !alvo.has(l.id)));
    leadsRef.current = leadsRef.current.filter(l => !alvo.has(l.id));
    ids.forEach(id => sincronizados.current.delete(id));
    // se o servidor recusar (queda, banco lento), o id continua em "removidos": a próxima atualização do pipeline repete a exclusão
    await Promise.all(ids.map(id => api.pipelineRemover(id).catch(() => {})));
  }, []);

  const alternarFavorito = useCallback((id: string) => {
    setLeads(prev => prev.map(l => l.id === id ? { ...l, favorito: !l.favorito } : l));
  }, []);

  const limparResultados = useCallback(() => {
    setLeads(prev => prev.filter(ehSalvo));
  }, []);

  const [leadsParaContato, setLeadsParaContato] = useState<string[]>([]);

  useEffect(() => {
    if (authLoading || !user) return;
    const t = setTimeout(() => { void atualizarPipeline(); }, 800);
    return () => clearTimeout(t);
  }, [authLoading, user, leads.length, atualizarPipeline]);

  // Enquanto olha o pipeline ou o robo, traz o que o robo moveu sem precisar recarregar.
  useEffect(() => {
    if (!user || (viewState !== 'pipeline' && viewState !== 'robo' && viewState !== 'conversas' && viewState !== 'fila')) return;
    return sondar(() => { void atualizarPipeline(); }, 90000);
  }, [user, viewState, atualizarPipeline]);

  useEffect(() => {
    if (!authLoading && user) {
      api.getSuggestedNiches().then(setSuggestedNiches);
    }
  }, [authLoading, user]);

  useEffect(() => {
    if (!donoDosLeads) return;
    try { localStorage.setItem(chaveDosLeads(donoDosLeads), JSON.stringify(leads)); } catch { /* sem espaco ou bloqueado */ }
  }, [leads, donoDosLeads]);

  // Trocou de modo (ou o perfil do servidor trouxe outro modo): os leads e o histórico passam a ser os do espaço do modo novo.
  // Agência e empresa têm dados separados; nada de um aparece no outro.
  const modoEfetivo = modoDaConta(user);
  if (user) definirModoAtivo(modoEfetivo);       // já na renderização, antes dos efeitos das telas, para o primeiro pedido de cada tela ir com o modo certo
  const espacoAtual = user?.id ? espacoDoModo(user.id, modoEfetivo) : null;
  if (espacoAtual && donoDosLeads && espacoAtual !== donoDosLeads) {
    // A troca é feita AQUI, na renderização (o React refaz a conta na hora, antes de qualquer tela montar). Se fosse num efeito, a tela do
    // pipeline que acabou de montar enviaria ao servidor, com o modo novo, os leads salvos do modo antigo.
    const doModoNovo = lerLeadsDoDono(espacoAtual);
    leadsRef.current = doModoNovo;
    sincronizados.current = new Set();             // o que já foi enviado num espaço não vale no outro
    setLeads(doModoNovo);
    setDonoDosLeads(espacoAtual);
    setHistory([]);
  }
  // Avisos no celular: confere o cadastro deste aparelho ao entrar e atende o toque num aviso com o app já aberto.
  useEffect(() => { if (user?.id) void conferirAvisosDoCelular(); }, [user?.id]);
  useEffect(() => {
    if (!user?.id || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const aoTocar = (e: MessageEvent) => {
      if (e.data?.tipo !== 'leadsage-abrir') return;
      const { tela, modo } = e.data;
      if (modo && modo !== modoEfetivo) window.location.assign(`/?tela=${encodeURIComponent(tela)}&modo=${encodeURIComponent(modo)}`);
      else if (TELAS_DO_ENDERECO[tela]) setViewState(TELAS_DO_ENDERECO[tela]);
    };
    navigator.serviceWorker.addEventListener('message', aoTocar);
    return () => navigator.serviceWorker.removeEventListener('message', aoTocar);
  }, [user?.id, modoEfetivo]);

  const ultimoEspaco = useRef<string | null>(null);
  useEffect(() => {
    if (!espacoAtual) return;
    if (ultimoEspaco.current && ultimoEspaco.current !== espacoAtual) {
      api.getSearchHistory().then(setHistory).catch(() => { /* a lista chega no próximo carregamento */ });
      // cada modo tem a sua carteira de leads: o saldo mostrado passa a ser o do modo novo
      api.getCreditBalance().then((b: any) => setUser(u => (u && typeof b?.credits === 'number' ? { ...u, credits: b.credits } : u))).catch(() => { /* o saldo atualiza na próxima ação */ });
    }
    ultimoEspaco.current = espacoAtual;
  }, [espacoAtual]);

  return (
    <AppContext.Provider
      value={{
        user,
        firebaseUser,
        sessaoPerdida,
        saidasDaRegua,
        limparSaidasDaRegua: () => setSaidasDaRegua([]),
        authLoading,
        setUser,
        leads,
        setLeads,
        history,
        setHistory,
        suggestedNiches,
        currentNiche,
        setCurrentNiche,
        currentLocation,
        setCurrentLocation,
        isLoading,
        setIsLoading,
        isCreditModalOpen,
        setIsCreditModalOpen,
        isProfileModalOpen,
        setIsProfileModalOpen,
        isIntegrationsModalOpen,
        setIsIntegrationsModalOpen,
        isExportModalOpen,
        setIsExportModalOpen,
        isDemoSiteModalOpen,
        setIsDemoSiteModalOpen,
        demoSiteData,
        setDemoSiteData,
        selectedLeadForMessage,
        setSelectedLeadForMessage,
        selectedProfileLead,
        setSelectedProfileLead,
        refreshUserData,
        atualizarPipeline,
        definirAgente,
        performLeadSearch,
        resetWorkspace,
        salvarLeads,
        removerLeads,
        alternarFavorito,
        limparResultados,
        leadsParaContato,
        setLeadsParaContato,
        updateLeadStage,
        viewState,
        setViewState,
        siteEmEdicao,
        setSiteEmEdicao,
        propostaInicial,
        setPropostaInicial
      } as any}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp deve ser usado dentro de AppProvider");
  return ctx;
};
