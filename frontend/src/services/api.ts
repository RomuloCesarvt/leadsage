import type { Retrospectiva } from '../lib/retrospectiva';
import type { DadosDaEquipe, RespostaDaEquipe } from '../lib/equipe';
import type {
  DesempenhoPorSegmento,
  ReguaDeSeguimentos,
  LeadSearchRequest,
  LeadSearchResponse,
  PitchGenerationRequest,
  FollowUp,
  EstadoFilaWhats,
  PitchGenerationResponse,
  DispatchRequest,
  DispatchResponse,
  UserProfile,
  SearchHistoryItem,
  SuggestedNiche,
  SiteItem,
  IntegrationSettings,
  DocumentItem,
  CreditPackage,
  PlanoAtual,
  UsuarioAdmin,
  SaudeDoNumero,
  SiteCopyResponse,
  DocumentAIRequest,
  DocumentAIResponse,
  RoboConfig,
  PipelineItem,
  AnaliseDoPipeline,
  ModeloWhatsApp,
  DisparoResultado,
  RoboConfigEntrada,
  RoboConversa,
  RoboConversaResumo,
  Aviso,
  RoboMensagem,
  RoboTeste,
  RaioX,
  ItemFila,
  ResumoFila,
  ResultadoPreparo,
  VisitaServico,
  RetornoServico,
} from '../types';
import { auth } from '../lib/firebase';

/**
 * Onde o backend responde.
 *
 * Na web, '/api' relativo funciona: o front e a API saem do mesmo
 * dominio na Vercel. Dentro do invólucro nativo, nao — o conteudo e
 * servido de capacitor://localhost, e '/api' passa a apontar para o
 * proprio aparelho, onde nao ha servidor nenhum. Por isso o build do app
 * precisa de VITE_API_URL absoluto (veja .env.production.example).
 *
 * O aviso abaixo existe porque essa falha e silenciosa e confusa: o app
 * abre normalmente e so as chamadas morrem, sem dizer por que.
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

if (
  typeof window !== 'undefined' &&
  !/^https?:$/.test(window.location.protocol) &&
  API_BASE_URL.startsWith('/')
) {
  console.error(
    'LeadSage: rodando fora do navegador com VITE_API_URL relativo. ' +
      'Refaca o build do app definindo VITE_API_URL com a URL completa do backend.'
  );
}

/** O modo que o app está usando agora (agência ou empresa): vai em cada pedido para o servidor separar os dados de trabalho. */
let modoAtivo = '';
export const modoAtivoAtual = (): string => modoAtivo;
export const definirModoAtivo = (modo: string): void => { modoAtivo = modo === 'empresa' ? 'empresa' : modo === 'agencia' ? 'agencia' : ''; };

async function fetchWithToken(endpoint: string, options: RequestInit = {}) {
  const user = auth.currentUser;
  let token = '';
  if (user) {
    token = await user.getIdToken();
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...(modoAtivo ? { 'X-Modo': modoAtivo } : {}),
    ...options.headers,
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `API Error: ${response.statusText}`);
  }
  
  return response.json();
}

/** Só o que é verdadeiro (quem entrou), sem nome de empresa, plano ou saldo inventados: um saldo falso já apareceu aqui para outra pessoa. */
function perfilSemDados(): UserProfile {
  return {
    id: auth.currentUser?.uid || '',
    name: auth.currentUser?.displayName || '',
    email: auth.currentUser?.email || '',
    company_name: '',
    niche_focus: '',
    credits: 0,
    plan: '',
    avatar: auth.currentUser?.photoURL || '',
    semDados: true,
  };
}

export const api = {
  /** O perfil provisório de quem acabou de ser reconhecido pelo Firebase: o app abre na hora e o perfil verdadeiro chega em seguida. */
  perfilProvisorio: perfilSemDados,

  async getProfile(): Promise<UserProfile> {
    try {
      return await fetchWithToken('/profile');
    } catch {
      // Sem resposta do servidor: mostra só o que é verdadeiro (quem entrou).
      return perfilSemDados();
    }
  },

  async updateProfile(profile: Partial<UserProfile>): Promise<UserProfile> {
    return await fetchWithToken('/profile', {
      method: 'PUT',
      body: JSON.stringify(profile)
    });
  },

  async pipelineReuniao(leadId: string, em: string | null, texto = ''): Promise<{ etapa: string; reuniao_em?: string }> {
    return await fetchWithToken(`/pipeline/${encodeURIComponent(leadId)}/reuniao`, { method: 'PUT', body: JSON.stringify({ em, texto }) });
  },

  // base de conhecimento do robô (RAG)
  async conhecimentoListar(): Promise<any> { return await fetchWithToken('/conhecimento'); },
  async conhecimentoAdicionar(titulo: string, texto: string): Promise<any> { return await fetchWithToken('/conhecimento', { method: 'POST', body: JSON.stringify({ titulo, texto }) }); },
  async conhecimentoApagar(id: string): Promise<any> { return await fetchWithToken(`/conhecimento/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
  // equipe de IA: dez especialistas que só devolvem texto (nada é enviado)
  async equipe(): Promise<DadosDaEquipe> { return await fetchWithToken('/equipe'); },
  async equipeConsultar(pedido: { agente: string; lead_id?: string; site_id?: string; texto?: string }): Promise<RespostaDaEquipe> {
    return await fetchWithToken('/equipe/consultar', { method: 'POST', body: JSON.stringify(pedido) });
  },
  async equipeParaFila(pedido: { agente: string; lead_id: string; texto: string; substituir?: boolean }): Promise<{ resultado: 'criado' | 'atualizado' | 'ja_tem_rascunho' }> {
    return await fetchWithToken('/equipe/para-fila', { method: 'POST', body: JSON.stringify(pedido) });
  },
  // agente de chat
  async agenteEstado(): Promise<any> { return await fetchWithToken('/agente'); },
  async agenteMensagem(texto: string): Promise<any> { return await fetchWithToken('/agente/mensagem', { method: 'POST', body: JSON.stringify({ texto }) }); },
  async agenteConfirmar(ok: boolean): Promise<any> { return await fetchWithToken('/agente/confirmar', { method: 'POST', body: JSON.stringify({ ok }) }); },
  async agenteContinuar(): Promise<any> { return await fetchWithToken('/agente/continuar', { method: 'POST' }); },
  async agenteLidas(): Promise<any> { return await fetchWithToken('/agente/lidas', { method: 'POST' }); },
  async agenteLimpar(): Promise<any> { return await fetchWithToken('/agente', { method: 'DELETE' }); },
  async agenteBusca(searchId: string): Promise<{ leads: any[] }> { return await fetchWithToken(`/agente/busca/${encodeURIComponent(searchId)}`); },

  async searchLeads(req: LeadSearchRequest): Promise<LeadSearchResponse> {
    return await fetchWithToken('/search-leads', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  async generatePitch(req: PitchGenerationRequest): Promise<PitchGenerationResponse> {
    // O servidor desiste aos ~55 s; sem limite aqui a tela ficaria girando
    // quando a conexão cai ou a função é cortada.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 62_000);
    try {
      return await fetchWithToken('/generate-pitch', {
        method: 'POST',
        body: JSON.stringify(req),
        signal: ctrl.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        throw new Error('A IA demorou mais que o normal para responder. Clique em "Gerar outra versão" para tentar de novo.');
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  },

  // Os seguimentos vem a parte: a primeira mensagem aparece em segundos e eles chegam depois.
  async generateFollowups(pitch: PitchGenerationRequest, primeira: string): Promise<{ follow_ups: FollowUp[]; warnings: string[] }> {
    return await fetchWithToken('/generate-followups', {
      method: 'POST',
      body: JSON.stringify({ pitch, primeira }),
    });
  },

  async dispatchMessage(req: DispatchRequest): Promise<DispatchResponse> {
    return await fetchWithToken('/dispatch', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  /**
   * Textos do site + a identidade visual daquele negocio.
   *
   * Antes o construtor pedia isso ao endpoint de abordagem, embutindo
   * "responda um JSON" dentro do prompt de e-mail e garimpando as
   * chaves no meio do texto devolvido.
   */
  async generateSiteCopy(req: {
    lead?: any;
    empresa?: string;
    categoria?: string;
    cidade?: string;
    servico_do_usuario?: string;
  }): Promise<SiteCopyResponse> {
    return await fetchWithToken('/generate-site-copy', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  /** Conceitos de logo (símbolo, letra e cores); o desenho é feito na tela. */
  async ideiasDeLogo(req: { nome: string; ramo?: string; estilo?: string; descricao?: string }): Promise<{ ideias: import('../lib/logos').Ideia[] }> {
    return await fetchWithToken('/logos/ideias', { method: 'POST', body: JSON.stringify(req) });
  },

  /** Proposta ou contrato redigido para aquele lead, nao um modelo preenchido. */
  async generateDocument(req: DocumentAIRequest): Promise<DocumentAIResponse> {
    return await fetchWithToken('/generate-document', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  async generateDemoSite(req: { lead: any }): Promise<any> {
    return await fetchWithToken('/generate-demo-site', {
      method: 'POST',
      body: JSON.stringify(req)
    });
  },

  async getCreditBalance(): Promise<{ credits: number; history: any[] }> {
    try {
      return await fetchWithToken('/credits/balance');
    } catch {
      return { credits: 0, history: [] };
    }
  },

  async listarPacotes(): Promise<{ planos: CreditPackage[]; recargas: CreditPackage[]; provider: string | null }> {
    try {
      return await fetchWithToken('/packages');
    } catch {
      return { planos: [], recargas: [], provider: null };
    }
  },

  // O cliente manda só o id do pacote: o preço mora no servidor. E o
  // crédito não entra aqui — só pelo webhook do provedor.
  async iniciarCompra(packageId: string): Promise<{ order: any; checkout_url: string | null }> {
    return await fetchWithToken('/checkout', {
      method: 'POST',
      body: JSON.stringify({ package_id: packageId })
    });
  },

  async listarPedidos(): Promise<any[]> {
    try {
      return await fetchWithToken('/orders');
    } catch {
      return [];
    }
  },

  async getSearchHistory(): Promise<SearchHistoryItem[]> {
    try {
      return await fetchWithToken('/history');
    } catch {
      return [];
    }
  },

  async publishSite(payload: {
    company: string;
    html: string;
    template?: string;
    lead_id?: string;
    /** preenchido ao reeditar: regrava no lugar, sem gastar outra vaga */
    site_id?: string;
    /** os campos do construtor, para reabrir o site depois */
    builder_data?: string;
    /** previa de um lead: o servidor avalia o site antes de guardar (recusa o de molde, de outro ramo ou sem dados) */
    avaliacao?: { lead: Record<string, unknown>; copia_ia: boolean };
  }): Promise<SiteItem> {
    return await fetchWithToken('/sites', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async getSites(): Promise<SiteItem[]> {
    try {
      return await fetchWithToken('/sites');
    } catch {
      return [];
    }
  },

  // ------------------------------------------------ robo de atendimento

  async roboConfig(): Promise<RoboConfig> {
    return await fetchWithToken('/robo/config');
  },

  async roboSalvarConfig(dados: Partial<RoboConfigEntrada>): Promise<RoboConfig> {
    return await fetchWithToken('/robo/config', { method: 'PUT', body: JSON.stringify(dados) });
  },

  async roboConversas(): Promise<RoboConversaResumo[]> {
    return await fetchWithToken('/robo/conversas');
  },

  async celularChave(): Promise<string> {
    return (await fetchWithToken('/avisos/celular'))?.chave || '';
  },
  async celular(acao: '' | '/desligar' | '/teste', aparelho: { endpoint: string; p256dh?: string; auth?: string }): Promise<void> {
    await fetchWithToken(`/avisos/celular${acao}`, { method: 'POST', body: JSON.stringify(aparelho) });
  },
  async avisos(): Promise<Aviso[]> {
    const r = await fetchWithToken('/avisos');
    return Array.isArray(r?.avisos) ? r.avisos : [];
  },

  async roboConversa(id: string): Promise<RoboConversa> {
    return await fetchWithToken(`/robo/conversas/${encodeURIComponent(id)}`);
  },

  async roboLigar(id: string, ativo: boolean): Promise<RoboConversa> {
    return await fetchWithToken(`/robo/conversas/${encodeURIComponent(id)}/robo`, {
      method: 'POST', body: JSON.stringify({ ativo }),
    });
  },

  /** O robô em qualquer conversa do WhatsApp: `ativar` liga/pausa; sem ele, só avalia (pelo contexto) se o outro lado é um robô */
  async roboNoChat(payload: { telefone: string; nome?: string; mensagens?: { texto: string; minha: boolean; quando: number; id: string }[]; ativar?: boolean }): Promise<RoboConversaResumo> {
    return await fetchWithToken('/robo/chat', { method: 'POST', body: JSON.stringify(payload) });
  },

  async roboResponder(id: string, texto: string): Promise<RoboConversa> {
    return await fetchWithToken(`/robo/conversas/${encodeURIComponent(id)}/responder`, {
      method: 'POST', body: JSON.stringify({ texto }),
    });
  },

  /** O card da promoção como o lead vai receber (imagem gerada pelo servidor), pronto para usar em <img src>. */
  async cardDaPromocao(ramo: string, preco: string, empresa: string, arte = 1, extra: { titulo?: string; itens?: string } = {}): Promise<string> {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : '';
    const q = new URLSearchParams({ ramo, preco, empresa, arte: String(arte), titulo: extra.titulo || '', itens: extra.itens || '' });
    const r = await fetch(`${API_BASE_URL}/robo/promocao/card?${q}`, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(modoAtivo ? { 'X-Modo': modoAtivo } : {}) },
    });
    if (!r.ok) throw new Error('Não foi possível montar o card agora.');
    return URL.createObjectURL(await r.blob());
  },

  async painelDoValor(): Promise<{ momentos: PainelDoMomento[] }> {
    return await fetchWithToken('/robo/valor/painel');
  },

  async artesDoCard(ramo: string): Promise<{ quantidade: number; com_foto: boolean }> {
    return await fetchWithToken(`/robo/promocao/artes?ramo=${encodeURIComponent(ramo)}`);
  },

  async criativoVer(): Promise<CriativoInfo> {
    return await fetchWithToken('/robo/criativo');
  },
  async criativoSalvar(p: { nome: string; mime: string; dados: string; legenda?: string; usos?: Record<string, boolean> }): Promise<CriativoInfo> {
    return await fetchWithToken('/robo/criativo', { method: 'PUT', body: JSON.stringify(p) });
  },
  async criativoOpcoes(p: { legenda?: string; usos?: Record<string, boolean> }): Promise<CriativoInfo> {
    return await fetchWithToken('/robo/criativo', { method: 'PATCH', body: JSON.stringify(p) });
  },
  async criativoRemover(): Promise<CriativoInfo> {
    return await fetchWithToken('/robo/criativo', { method: 'DELETE' });
  },
  async criativoPorTelefone(telefone: string, chatId = ''): Promise<{ texto: string; nome: string }> {
    return await fetchWithToken('/robo/criativo/enviar', { method: 'POST', body: JSON.stringify({ telefone, chat_id: chatId }) });
  },

  async roboPreviaPorTelefone(telefone: string, chatId = ''): Promise<{ url: string; texto: string; nome: string }> {
    return await fetchWithToken('/robo/previa', { method: 'POST', body: JSON.stringify({ telefone, chat_id: chatId }) });
  },

  async roboEnviarPrevia(id: string): Promise<RoboConversa> {
    return await fetchWithToken(`/robo/conversas/${encodeURIComponent(id)}/previa`, { method: 'POST' });
  },

  async roboTestar(mensagens: RoboMensagem[], canal = 'whatsapp'): Promise<RoboTeste> {
    return await fetchWithToken('/robo/testar', {
      method: 'POST',
      body: JSON.stringify({ mensagens: mensagens.map(m => ({ de: m.de, texto: m.texto })), canal }),
    });
  },

  async reguaDeSeguimentos(): Promise<ReguaDeSeguimentos> {
    return await fetchWithToken('/robo/regua');
  },

  async retrospectiva(ano: number): Promise<Retrospectiva> {
    return await fetchWithToken(`/retrospectiva?ano=${ano}`);
  },

  async segmentosDoDashboard(): Promise<DesempenhoPorSegmento> {
    return await fetchWithToken('/dashboard/segmentos');
  },

  async metaDisponivel(): Promise<{ facebook: boolean; whatsapp: boolean; app_id: string; wa_config_id: string }> {
    return await fetchWithToken('/robo/meta/disponivel');
  },

  async metaConectar(): Promise<{ url: string }> {
    return await fetchWithToken('/robo/meta/conectar');
  },

  async metaEscolherPagina(page_id: string): Promise<RoboConfig> {
    return await fetchWithToken('/robo/meta/pagina', { method: 'POST', body: JSON.stringify({ page_id }) });
  },

  async metaWhatsApp(code: string, waba_id: string, phone_number_id: string): Promise<RoboConfig> {
    return await fetchWithToken('/robo/meta/whatsapp', {
      method: 'POST', body: JSON.stringify({ code, waba_id, phone_number_id }),
    });
  },

  async metaDesconectar(alvo: 'facebook' | 'whatsapp'): Promise<RoboConfig> {
    return await fetchWithToken('/robo/meta/desconectar', { method: 'POST', body: JSON.stringify({ alvo }) });
  },

  async telegramConectar(token: string): Promise<RoboConfig> {
    return await fetchWithToken('/robo/telegram/conectar', { method: 'POST', body: JSON.stringify({ token }) });
  },

  async conectorGerar(): Promise<RoboConfig & { chave: string }> {
    return await fetchWithToken('/robo/conector/gerar', { method: 'POST' });
  },

  async conectorSaude(): Promise<SaudeDoNumero> {
    return await fetchWithToken('/robo/conector/saude');
  },

  async nuvemLigar(): Promise<RoboConfig> {
    return await fetchWithToken('/robo/nuvem/ligar', { method: 'POST' });
  },

  async nuvemDesligar(): Promise<RoboConfig> {
    return await fetchWithToken('/robo/nuvem/desligar', { method: 'POST' });
  },

  async conectorRevogar(): Promise<RoboConfig> {
    return await fetchWithToken('/robo/conector/revogar', { method: 'POST' });
  },

  async telegramDesconectar(): Promise<RoboConfig> {
    return await fetchWithToken('/robo/telegram/desconectar', { method: 'POST' });
  },

  // ------------------------------------------------ pipeline e disparo

  async pipelineListar(): Promise<{ etapas: string[]; itens: PipelineItem[]; agentes?: { id: string; rotulo: string; descricao: string }[] }> {
    return await fetchWithToken('/pipeline');
  },

  async pipelineAnalise(): Promise<AnaliseDoPipeline> {
    return await fetchWithToken('/pipeline/analise');
  },

  async pipelineSincronizar(leads: Record<string, unknown>[]): Promise<{ novos: number }> {
    return await fetchWithToken('/pipeline/sync', { method: 'POST', body: JSON.stringify({ leads }) });
  },

  async pipelineMover(leadId: string, etapa: string, lead?: Record<string, unknown>): Promise<{ etapa: string; mudou: boolean }> {
    return await fetchWithToken(`/pipeline/${encodeURIComponent(leadId)}/etapa`, {
      method: 'PUT', body: JSON.stringify({ etapa, lead }),
    });
  },

  async pipelineAgente(leadId: string, agente: string, lead?: Record<string, unknown>): Promise<{ agente: string; rotulo: string }> {
    return await fetchWithToken(`/pipeline/${encodeURIComponent(leadId)}/agente`, {
      method: 'PUT', body: JSON.stringify({ agente, lead }),
    });
  },

  async modeloWhatsApp(): Promise<ModeloWhatsApp> {
    return await fetchWithToken('/robo/whatsapp/modelo');
  },

  async criarModeloWhatsApp(): Promise<ModeloWhatsApp> {
    return await fetchWithToken('/robo/whatsapp/modelo', { method: 'POST' });
  },

  async roboDisparar(lead_ids: string[], consentimento: boolean): Promise<DisparoResultado> {
    return await fetchWithToken('/robo/disparar', {
      method: 'POST', body: JSON.stringify({ lead_ids, consentimento }),
    });
  },

  async raioX(place_id: string, website: string, instagram: string, refazer = false, lead?: Record<string, unknown>): Promise<RaioX> {
    return await fetchWithToken('/raio-x', {
      method: 'POST', body: JSON.stringify({ place_id, website, instagram, refazer, lead }),
    });
  },

  // ------------------------------------------------- fila de envio

  async filaListar(): Promise<{ itens: ItemFila[]; resumo: ResumoFila; ja_contatados?: string[]; leads_abordados?: string[] }> {
    return await fetchWithToken('/robo/fila');
  },

  async filaPreparar(leads: Record<string, unknown>[], tom = 'Consultivo', revisar = false): Promise<{ resultados: ResultadoPreparo[]; resumo: ResumoFila }> {
    return await fetchWithToken('/robo/fila/preparar', { method: 'POST', body: JSON.stringify({ leads, tom, revisar }) });
  },

  async filaEditar(id: string, dados: { texto?: string; assunto?: string }): Promise<ItemFila> {
    return await fetchWithToken(`/robo/fila/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(dados) });
  },

  async filaAprovar(ids: string[], confirmarReenvio = false): Promise<{ resultados: ResultadoPreparo[]; resumo: ResumoFila }> {
    return await fetchWithToken('/robo/fila/aprovar', { method: 'POST', body: JSON.stringify({ ids, confirmar_reenvio: confirmarReenvio }) });
  },

  async filaDescartarTodos(): Promise<{ descartadas: number; resumo: ResumoFila }> {
    return await fetchWithToken('/robo/fila/descartar-todos', { method: 'POST' });
  },
  async filaDescartar(ids: string[]): Promise<{ descartadas: number; resumo: ResumoFila }> {
    return await fetchWithToken('/robo/fila/descartar', { method: 'POST', body: JSON.stringify({ ids }) });
  },

  async filaEnviarAguardando(): Promise<{ enviados: number; resumo: ResumoFila }> {
    return await fetchWithToken('/robo/fila/enviar-aguardando', { method: 'POST' });
  },

  async filaMarcarEnviado(id: string): Promise<ItemFila> {
    return await fetchWithToken(`/robo/fila/${encodeURIComponent(id)}/enviado`, { method: 'POST' });
  },

  async whatsTeste(): Promise<{ id: string }> {
    return await fetchWithToken('/robo/whats/teste', { method: 'POST' });
  },

  async whatsTesteStatus(id: string): Promise<{ status: string; erro: string; numero: string }> {
    return await fetchWithToken(`/robo/whats/teste/${encodeURIComponent(id)}`);
  },

  async conectorFila(): Promise<EstadoFilaWhats> {
    return await fetchWithToken('/robo/conector/fila');
  },

  async adminUsuarios(): Promise<UsuarioAdmin[]> {
    return await fetchWithToken('/admin/usuarios');
  },

  /** Cria a conta; o link é para a própria pessoa criar a senha dela. */
  async adminCriarUsuario(email: string, nome: string): Promise<{ usuario: UsuarioAdmin; link: string }> {
    return await fetchWithToken('/admin/usuarios', { method: 'POST', body: JSON.stringify({ email, nome }) });
  },

  async adminLinkDeSenha(uid: string): Promise<{ link: string }> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/link-senha`, { method: 'POST' });
  },

  async adminExcluirUsuario(uid: string, confirmar: string): Promise<{ ok: boolean; registros: number; avisos: string[] }> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/excluir`, { method: 'POST', body: JSON.stringify({ confirmar }) });
  },

  async adminPipeline(uid: string): Promise<{ itens: any[] }> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/pipeline`);
  },

  async adminPesquisas(uid: string): Promise<any[]> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/pesquisas`);
  },

  async adminCreditos(uid: string): Promise<{ creditos: number; plano: string; historico: { description: string; amount: number; type: string; timestamp: string }[]; ilimitado: boolean; como_funciona: string }> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/creditos`);
  },

  async adminIlimitado(uid: string, ativo: boolean, modo: 'agencia' | 'empresa' = 'agencia'): Promise<{ ilimitado: boolean }> {
    return await fetchWithToken(`/admin/usuarios/${encodeURIComponent(uid)}/ilimitado`, { method: 'POST', body: JSON.stringify({ ativo, modo }) });
  },

  async whatsEstado(): Promise<{ conectado: boolean; online: boolean; fase?: string; qr?: string; codigo?: string; numero?: string; visto_s?: number | null; estado_s?: number | null; nuvem?: boolean }> {
    return await fetchWithToken('/robo/whats/estado');
  },

  async whatsAcesso(): Promise<{ nuvem: boolean; url?: string; token?: string }> {
    return await fetchWithToken('/robo/whats/acesso');
  },

  async whatsChats(): Promise<{ chats: any[]; idade_s: number | null; online: boolean; conectado: boolean }> {
    return await fetchWithToken('/robo/whats/chats');
  },

  async whatsMensagens(id: string): Promise<{ mensagens: any[]; idade_s: number | null }> {
    return await fetchWithToken(`/robo/whats/chats/${encodeURIComponent(id)}/mensagens`);
  },

  async whatsEnviar(id: string, texto: string, telefone = ''): Promise<{ ok: boolean; online: boolean }> {
    return await fetchWithToken(`/robo/whats/chats/${encodeURIComponent(id)}/enviar`, { method: 'POST', body: JSON.stringify({ texto, telefone }) });
  },

  async conectorParear(numero: string): Promise<{ numero: string }> {
    return await fetchWithToken('/robo/conector/parear', { method: 'POST', body: JSON.stringify({ numero }) });
  },

  /** Tira a pausa por falhas seguidas (o usuário conferiu que o número está normal). */
  async whatsRetomar(): Promise<EstadoFilaWhats> {
    return await fetchWithToken('/robo/whats/retomar', { method: 'POST' });
  },

  async filaEnviarAgora(id: string): Promise<EstadoFilaWhats> {
    return await fetchWithToken(`/robo/fila/${encodeURIComponent(id)}/enviar-agora`, { method: 'POST' });
  },

  async conectorEnviar(dados: { lead_id: string; nome: string; telefone: string; texto: string }): Promise<EstadoFilaWhats> {
    return await fetchWithToken('/robo/conector/enviar', { method: 'POST', body: JSON.stringify(dados) });
  },

  async filaPular(id: string): Promise<ItemFila> {
    return await fetchWithToken(`/robo/fila/${encodeURIComponent(id)}/pular`, { method: 'POST' });
  },

  async imagens(nicho: string, termo = ''): Promise<{ imagens: { url: string; miniatura: string; autor: string; fonte: string }[]; fonte: string }> {
    const q = new URLSearchParams({ nicho, termo });
    try {
      const r = await fetchWithToken(`/imagens?${q}`);
      // Resposta inesperada vira lista vazia: o banco de fotos e um extra, e
      // um .length em undefined derrubava a tela inteira do construtor.
      return { imagens: Array.isArray(r?.imagens) ? r.imagens : [], fonte: String(r?.fonte || '') };
    } catch {
      return { imagens: [], fonte: '' };
    }
  },

  async visitas(): Promise<{ visitas: VisitaServico[]; retornos: RetornoServico[] }> {
    return await fetchWithToken('/servico/visitas');
  },
  async salvarVisita(dados: Partial<VisitaServico>, id?: string): Promise<VisitaServico> {
    return await fetchWithToken(id ? `/servico/visitas/${id}` : '/servico/visitas', { method: id ? 'PUT' : 'POST', body: JSON.stringify(dados) });
  },
  async apagarVisita(id: string): Promise<void> {
    await fetchWithToken(`/servico/visitas/${id}`, { method: 'DELETE' });
  },
  async retornoAvisado(id: string): Promise<VisitaServico> {
    return await fetchWithToken(`/servico/visitas/${id}/retorno-avisado`, { method: 'POST' });
  },

  async assinaturaConfig(): Promise<{ ativo: boolean }> {
    try { return await fetchWithToken('/assinatura/config'); } catch { return { ativo: false }; }
  },
  async assinar(planoId: string): Promise<{ checkout_url: string }> {
    return await fetchWithToken('/assinaturas', { method: 'POST', body: JSON.stringify({ plano_id: planoId }) });
  },
  async cancelarAssinatura(): Promise<{ status: string; licenca_ate: string }> {
    return await fetchWithToken('/assinaturas/cancelar', { method: 'POST' });
  },

  async meuPlano(): Promise<PlanoAtual> {
    try {
      return await fetchWithToken('/plan');
    } catch {
      return { plan_id: 'previa', nome: 'Prévia Gratuita', credits: 10, sites: 1,
               paises: ['BR'], recursos: [], admin: false };
    }
  },

  // A exportação passou a ser rota do backend: no navegador não havia
  // como controlar o plano.
  async exportarLeads(): Promise<void> {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : '';
    const resp = await fetch(`${API_BASE_URL}/leads/export`, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(modoAtivo ? { 'X-Modo': modoAtivo } : {}) },
    });
    if (!resp.ok) {
      const erro = await resp.json().catch(() => ({}));
      throw new Error(erro.detail || 'Não foi possível exportar.');
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'leads-leadsage.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async cotaDeSites(): Promise<{ usados: number; cota: number | null; ilimitado: boolean }> {
    try {
      return await fetchWithToken('/sites/quota');
    } catch {
      return { usados: 0, cota: 0, ilimitado: false };
    }
  },

  async getSite(id: string): Promise<SiteItem> {
    return await fetchWithToken(`/sites/${id}`);
  },

  async deleteSite(id: string): Promise<void> {
    await fetchWithToken(`/sites/${id}`, { method: 'DELETE' });
  },

  async limparHistorico(): Promise<{ removidas: number }> {
    return await fetchWithToken('/history', { method: 'DELETE' });
  },

  async pipelineRemover(leadId: string): Promise<void> {
    await fetchWithToken(`/pipeline/${encodeURIComponent(leadId)}`, { method: 'DELETE' });
  },

  async deleteSearchHistory(id: string): Promise<void> {
    await fetchWithToken(`/history/${id}`, { method: 'DELETE' });
  },

  async getIntegrations(): Promise<IntegrationSettings> {
    try {
      return await fetchWithToken('/integrations');
    } catch {
      return { smtp_port: 587, has_password: false };
    }
  },

  async saveIntegrations(cfg: IntegrationSettings): Promise<IntegrationSettings> {
    return await fetchWithToken('/integrations', {
      method: 'PUT',
      body: JSON.stringify(cfg)
    });
  },

  async listarDocumentos(kind?: string): Promise<DocumentItem[]> {
    try {
      return await fetchWithToken(`/documents${kind ? `?kind=${kind}` : ''}`);
    } catch {
      return [];
    }
  },

  async obterDocumento(id: string): Promise<DocumentItem> {
    return await fetchWithToken(`/documents/${id}`);
  },

  async criarDocumento(payload: {
    kind: string; title: string; content: string;
    fields?: Record<string, string>; template_id?: string; lead_id?: string;
  }): Promise<DocumentItem> {
    return await fetchWithToken('/documents', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async atualizarDocumento(id: string, payload: {
    title: string; content: string; fields?: Record<string, string>;
  }): Promise<DocumentItem> {
    return await fetchWithToken(`/documents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },

  async excluirDocumento(id: string): Promise<void> {
    await fetchWithToken(`/documents/${id}`, { method: 'DELETE' });
  },

  async testarWhatsapp(): Promise<{ status: string; numero: string; nome: string; qualidade: string }> {
    return await fetchWithToken('/integrations/test-whatsapp', { method: 'POST' });
  },

  async getSuggestedNiches(): Promise<SuggestedNiche[]> {
    try {
      return await fetchWithToken('/suggested-niches');
    } catch {
      return [
        { niche: "Farmacêuticos", icon: "Pill", count: "1,420+", avg_score: 96, locations: ["Botucatu", "São Paulo", "Campinas"] },
        { niche: "Médicos & Clínicas", icon: "Stethoscope", count: "2,850+", avg_score: 98, locations: ["Botucatu", "Ribeirão Preto", "Curitiba"] },
        { niche: "Dentistas & Ortodontia", icon: "Smile", count: "1,180+", avg_score: 94, locations: ["Botucatu", "Bauru", "Sorocaba"] },
        { niche: "Corretores de Imóveis", icon: "Home", count: "3,400+", avg_score: 91, locations: ["Botucatu", "São Paulo", "Santos"] }
      ];
    }
  }
};


export interface CriativoInfo {
  existe: boolean;
  nome?: string;
  mime?: string;
  bytes?: number;
  url?: string;
  legenda?: string;
  usos?: { promocao?: boolean; abordagem?: boolean };
}


export interface PainelDoMomento {
  momento: string;
  nome: string;
  enviados: number;
  responderam: number;
  gostaram: number;
  pararam: number;
  pediram_fechar: number;
}
