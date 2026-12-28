export interface LeadSocialLinks {
  linkedin?: string;
  instagram?: string;
  tiktok?: string;
  facebook?: string;
  x_twitter?: string;
  reddit?: string;
  website?: string;
}

export interface LeadItem {
  id: string;
  name: string;
  avatar: string;
  role: string;
  niche: string;
  company: string;
  location: string;
  city: string;
  email: string;
  phone: string;
  whatsapp?: boolean;
  website?: string;
  address?: string;
  instagram?: string;
  socials: LeadSocialLinks;
  quality_score: number;
  verified: boolean;
  bio?: string;
  ai_summary?: string;
  match_intent?: string;
  match_location?: string;
  match_business?: string;
  experience?: string;
  outreach_status: string; // Pendente, Mensagem Gerada, Enviado, Entregue, Lido, Respondido
  last_contacted_at?: string;
  last_message?: string;
  match_category?: 'fully_matched' | 'partially_matched';
  opportunityScore?: number;
  missingDigitalAssets?: string[];
  pipeline_stage?: string;
  // escolhido pela pessoa para entrar em Meus Leads (ver lib/leadsSalvos)
  salvo?: boolean;
  /** quando a pessoa o colocou em Meus Leads (ISO): a fila de envio mostra os mais novos primeiro */
  salvo_em?: string;
  favorito?: boolean;
  pipeline_origem?: string;
  qualificacao?: Qualificacao;
  // quem moveu o card por ultimo ("robô" ou "voce") e por que
  pipeline_por?: string;
  pipeline_motivo?: string;
  /** reunião marcada (instante em UTC): o card vira "Reunião" e há avisos 1 hora e 10 minutos antes */
  reuniao_em?: string;
  reuniao_texto?: string;
  pipeline_em?: string;
  /** quem atende o lead: robo | consultivo | direto | humano (vazio = robô padrão) */
  agente?: string;
  /** quantas vezes a prévia foi aberta e quando foi a última (ISO) */
  previa_visitas?: number;
  previa_ultima?: string;
  // Dados reais do Google Maps
  rating?: number;
  rating_count?: number;
  maps_url?: string;
  business_status?: string;
  opening_hours?: string;
  // Enriquecimento real (nunca inventado)
  all_emails?: string[];
  phones_extra?: string[];
  contactability?: number;
  // Camada rica do Google. Chega vazia quando a conta nao libera os
  // campos — a busca continua funcionando sem eles.
  opening_hours_week?: string[];
  open_now?: boolean;
  neighborhood?: string;
  postal_code?: string;
  street?: string;
  short_address?: string;
  latitude?: number;
  longitude?: number;
  place_types?: string[];
  google_description?: string;
  price_level?: string;
  price_tier?: number;
  reviews_sample?: { rating?: number; text?: string; when?: string }[];
  review_highlight?: string;
  praise_count?: number;
  complaint_count?: number;
  // Diagnostico do site atual do lead
  site_status?: 'own' | 'social' | 'aggregator' | 'whatsapp' | 'none';
  site_quality?: number;
  site_issues?: string[];
  site_platform?: string;
  site_responsive?: boolean;
  site_https?: boolean;
  site_load_ms?: number;
  site_has_booking?: boolean;
  site_has_form?: boolean;
  site_title?: string;
  // Leitura comercial: ganchos verificados e o porque do lead valer o contato
  hooks?: string[];
  diagnosis?: string;
  best_channel?: string;
}

export interface LeadSearchRequest {
  niche: string;
  location: string;
  query?: string;
  limit?: number;
  enrich?: boolean;
}

export interface LeadSearchResponse {
  search_id: string;
  niche: string;
  location: string;
  total_found: number;
  credits_consumed: number;
  remaining_credits: number;
  leads: LeadItem[];
  timestamp: string;
}

export interface PitchGenerationRequest {
  lead: LeadItem;
  /** Muda o tamanho e o tom: WhatsApp no celular nao comporta um e-mail. */
  channel?: string;
  tone: string;
  custom_instructions?: string;
  sender_name?: string;
  user_product?: string;
}

export interface FollowUp {
  quando: string;
  objetivo?: string;
  texto: string;
}

export interface PitchGenerationResponse {
  lead_id: string;
  subject: string;
  body: string;
  tone: string;
  placeholders: Record<string, string>;
  channel?: string;
  /** Qual fato abriu a mensagem e qual perda concreta ela ataca. */
  hook?: string;
  reasoning?: string;
  /** A cadencia que aquece: dois seguimentos ja escritos. */
  follow_ups?: FollowUp[];
  /** O que a revisao encontrou e o modelo nao corrigiu. */
  warnings?: string[];
}

export interface SiteIdentity {
  familia?: string;
  primaria?: string;
  destaque?: string;
  tipografia?: string;
  tipografia_nome?: string;
  cantos?: string;
  cantos_nome?: string;
  layout?: string;
  motivo?: string;
}

export interface SiteCopyResponse {
  categoria: string;
  slogan: string;
  sobre: string;
  servicos: { titulo: string; descricao: string   /** o tipo de negócio que a IA reconheceu (id de segmento do motor de sites) */
  segmento?: string;
  /** versões completas, para montar as seções do site */
  diferenciais_detalhe?: { titulo: string; texto: string }[];
  passos?: { titulo: string; texto: string }[];
  faq?: { pergunta: string; resposta: string }[];
}[];
  diferenciais: string[];
  cta: string;
  seo_titulo: string;
  seo_descricao: string;
  identidade: SiteIdentity;
}

export interface DocumentAIRequest {
  kind: 'proposta' | 'contrato';
  lead_id?: string;
  servico?: string;
  escopo?: string;
  valor?: string;
  condicoes?: string;
  prazo?: string;
  observacoes?: string;
}

export interface DocumentAIResponse {
  kind: string;
  title: string;
  content: string;
  resumo?: string;
  campos_faltando?: string[];
  aviso?: string;
}

export interface DispatchRequest {
  lead_id: string;
  lead_name: string;
  lead_email?: string;
  lead_instagram?: string;
  lead_linkedin?: string;
  lead_phone?: string;
  channel: 'email' | 'whatsapp' | 'whatsapp_api' | 'instagram_direct' | 'linkedin_msg' | 'webhook';
  subject?: string;
  body: string;
  use_template?: boolean;
}

export interface DispatchResponse {
  dispatch_id: string;
  lead_id: string;
  channel: string;
  status: string;
  delivered: boolean;
  requires_manual_send: boolean;
  action_url: string;
  delivered_at: string;
  credits_consumed: number;
  remaining_credits: number;
  message_preview: string;
}

export interface UserProfile {
  /** a conta usa o sistema sem ver assinatura e compra de créditos */
  oculta_assinatura?: boolean;
  id: string;
  name: string;
  email: string;
  company_name: string;
  niche_focus: string;
  product_description?: string;
  credits: number;
  plan: string;
  avatar: string;
  /** o servidor não respondeu: nome e e-mail são do login; saldo e plano não são conhecidos (a tela mostra "—") */
  semDados?: boolean;
  // Preferências de prospecção
  services?: string[];
  niches?: string[];
  regions?: string;
  preferred_channel?: string;
  monthly_goal?: string;
  language?: string;
  // Identidade visual dos documentos
  brand_logo?: string;
  brand_primary?: string;
  brand_accent?: string;
  brand_contact?: string;
  sites_quota?: number;
  plan_id?: string;
  /** como a conta usa o sistema: agência (sites, Google, marketing) ou empresa (vende o próprio serviço); vazio = conta antiga = agência */
  modo?: 'agencia' | 'empresa' | '';
  /** os modos que a conta pode usar (os dois para quem comprou ou tem acesso total) */
  modos?: Array<'agencia' | 'empresa'>;
  /** assinatura mensal: validade da licença paga e estado da cobrança (vindos só do pagamento confirmado) */
  licenca_ate?: string;
  assinatura_id?: string;
  assinatura_status?: 'authorized' | 'paused' | 'cancelled' | '';
  assinatura_plano?: string;
  licenca_expirada?: boolean;
}

export interface SearchHistoryItem {
  id: string;
  niche: string;
  location: string;
  total_leads: number;
  timestamp: string;
  leads_preview: string[];
}

export interface SuggestedNiche {
  niche: string;
  icon: string;
  count: string;
  avg_score: number;
  locations: string[];
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'agent';
  text: string;
  timestamp: string;
}

export interface SiteItem {
  id: string;
  company: string;
  template?: string;
  lead_id?: string;
  created_at: string;
  updated_at?: string;
  /** endereco publico do site, com sufixo aleatorio */
  slug?: string;
  html?: string;
  /** os campos do construtor, para reabrir o site e editar */
  builder_data?: string;
}

export interface IntegrationSettings {
  // WhatsApp Cloud API (Meta)
  wa_token?: string;
  wa_phone_id?: string;
  wa_template?: string;
  wa_language?: string;
  has_wa_token?: boolean;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_password?: string;
  from_email?: string;
  webhook_url?: string;
  has_password?: boolean;
}

export interface DocumentItem {
  id: string;
  kind: 'proposta' | 'contrato';
  title: string;
  template_id?: string;
  lead_id?: string;
  created_at: string;
  updated_at: string;
  content?: string;
  fields?: Record<string, string>;
}

export interface CreditPackage {
  id: string;
  tipo: 'plano' | 'recarga';
  nome: string;
  credits: number;
  sites: number;
  amount_cents: number;
  preco: string;
  descricao: string;
  destaque: boolean;
}

export interface PlanoAtual {
  plan_id: string;
  nome: string;
  credits: number;
  sites: number;
  paises: string[];
  recursos: string[];
  admin: boolean;
}


// ------------------------------------------------- robo de atendimento

export type RoboCanal = 'whatsapp' | 'messenger' | 'instagram' | 'telegram' | 'email' | 'linkedin';

export interface RoboConfigEntrada {
  app_secret: string;
  wa_token: string;
  wa_phone_id: string;
  page_id: string;
  page_token: string;
  ig_id: string;
  ativo: boolean;
  objetivo: 'agendar' | 'site' | 'qualificar' | 'vender';
  instrucoes: string;
  link_agenda: string;
  nome_assistente: string;
  /** quem fala nas mensagens: "Rômulo, consultor estratégico da Seometria Marketing Digital" */
  meu_nome: string;
  meu_cargo: string;
  minha_empresa: string;
  catalogo: string;
  faq: string;
  desconto_maximo: number;
  /** a promoção real do momento: o gancho do robô quando o cliente diz que está sem condições */
  condicao_especial: string;
  /** o servico que o robo vende, em campos */
  oferta: Partial<OfertaRobo>;
  /** como o robô aborda: consultiva (padrão) ou comercial (anuncia a promoção depois da prévia) */
  estilo: 'consultiva' | 'comercial';
  promocao: Partial<PromocaoRobo>;
  valor?: ValorDoRobo;
}

export interface PromocaoRobo {
  ativa: boolean;
  preco: string | number;
  /** um item por linha */
  inclui: string;
  validade: string;
  chamada: string;
  /** o que acompanha a promoção: só a prévia do site, só o card, ou os dois */
  formato?: 'previa' | 'card' | 'ambos';
  /** manda o card já na primeira mensagem do WhatsApp (a abordagem) */
  card_na_abordagem?: boolean;
  /** estilo de arte do card (1 faixa de valor, 2 valor gigante, 3 selo) */
  arte?: 1 | 2 | 3 | 4 | 5;
  /** modo empresa: o serviço em promoção (título do card e do aviso) */
  servico?: string;
}

export interface OfertaRobo {
  servico: 'site' | 'gmn' | 'social' | 'trafego' | 'ar' | 'outro';
  nome: string;
  preco: string | number;
  prazo_dias: string | number;
  inclui: string;
  nao_inclui: string;
  esboco: 'gratis' | 'pago' | 'nao';
  esboco_prazo: string;
  esboco_preco: string | number;
  pagamento: string;
  revisoes: string;
  garantia: string;
  diferenciais: string;
  /** fechamento: o que o robô entrega quando o lead diz "quero fechar" */
  pix_chave?: string;
  pix_titular?: string;
  pix_banco?: string;
  sinal_percentual?: string | number;
  itens_do_cliente?: string;
  dados_do_contrato?: string;
  /** o que o robô faz quando o lead diz "quero fechar": uma conversa (padrão) ou o checklist de Pix e material */
  fechamento?: 'conversa' | 'checklist';
  /** serviço local (ar-condicionado): uma linha por serviço, "Limpeza de split 9 a 12 mil BTU: R$ 150" */
  tabela_precos?: string;
  regiao?: string;
  visita?: 'gratis' | 'paga' | 'nao';
  visita_preco?: string | number;
  agenda?: string;
}

/** O que a tela recebe: os segredos so aparecem como "configurado". */
export interface RoboConfig extends Omit<RoboConfigEntrada, 'app_secret' | 'wa_token' | 'page_token'> {
  tem_app_secret: boolean;
  tem_wa_token: boolean;
  tem_page_token: boolean;
  webhook_url: string;
  verify_token: string;
  whatsapp_pronto: boolean;
  meta_pronto: boolean;
  telegram_pronto: boolean;
  /** WhatsApp pelo computador (Conector + OpenWA) */
  conector_criado: boolean;
  /** o WhatsApp está ligado na nuvem (sem computador) */
  nuvem?: boolean;
  /** o serviço da nuvem está ativado neste LeadSage */
  nuvem_disponivel?: boolean;
  conector_prefixo: string;
  conector_online: boolean;
  conector_visto: string;
  conector_numero: string;
  conector_status: string;
  conector_etapa?: string;
  conector_frio_hoje: number;
  conector_frio_limite: number;
  /** @ do bot do Telegram, sem o arroba */
  tg_username: string;
  /** 'app': conectado com um clique pelo app do LeadSage; 'manual': app proprio */
  modo: 'app' | 'manual';
  page_nome: string;
  ig_usuario: string;
  waba_id: string;
  /** paginas autorizadas no login, aguardando escolha (sem token) */
  paginas_pendentes: { id: string; nome: string; ig_usuario: string }[];
}

export interface RoboMensagem {
  de: 'contato' | 'robo' | 'voce';
  texto: string;
  em?: string;
  /** só vale como enviada quando o WhatsApp confirma: 'enviada' (confirmada) ou 'falhou' (não chegou) */
  entrega?: 'enviada' | 'falhou';
  erro?: string;
}

/** Como está o envio de WhatsApp pelo Conector: online, quantas esperam, quanto saiu hoje. */
export interface EstadoFilaWhats {
  conectado: boolean;
  online: boolean;
  pendentes: number;
  enviando: number;
  enviadas_hoje: number;
  limite_hoje: number;
  espera_s: number;
  motivo: string;
}

/** Um aviso para o dono: prévia aberta, lead pedindo uma pessoa ou resposta nova. */
export interface Aviso {
  id: string;
  tipo: 'previa' | 'humano' | 'resposta' | 'reuniao';
  titulo: string;
  texto: string;
  quando: string;
  lead_id?: string;
  conversa_id?: string;
}

export interface RoboConversaResumo {
  id: string;
  canal: RoboCanal;
  contato: string;
  nome: string;
  lead_id: string;
  robo_ativo: boolean;
  optout: boolean;
  precisa_humano: boolean;
  motivo: string;
  atualizado: string;
  ultima: RoboMensagem | null;
  total: number;
  /** 'robo': o lead respondeu; 'envio': abordagem enviada que ainda espera resposta */
  origem?: 'robo' | 'envio';
  aguardando?: boolean;
  /** por que o robô ficou quieto nesta conversa (desligado, pausado...) */
  silencio?: string;
  /** o contato parece outro robô (3 mensagens automáticas seguidas): saiu da lista do robô */
  contato_robo?: boolean;
}

export interface RoboConversa extends Omit<RoboConversaResumo, 'ultima' | 'total'> {
  mensagens: RoboMensagem[];
  somente_leitura?: boolean;
}

export interface RoboTeste {
  resposta: string;
  passar_para_humano: boolean;
  motivo: string;
  optout: boolean;
}


// ---------------------------------------------------------------- raio-x

export interface RaioX {
  place_id: string;
  do_cache: boolean;
  gerado_em: string;
  gmn: {
    nome: string; categoria: string; nota: number | null; avaliacoes: number; aberto: boolean;
    descricao: string; resumo_avaliacoes: string; completude: number;
    itens: { item: string; ok: boolean | null; detalhe: string }[];
    link_avaliacoes: string; link_fotos: string; link_perfil: string;
  };
  site: {
    url: string; tipo: 'own' | 'social' | 'aggregator' | 'whatsapp' | 'none';
    nota: number | null; problemas: string[]; plataforma: string; credito_agencia: string;
    pixel_meta: boolean; tag_google_ads: boolean; tag_tiktok: boolean; google_analytics: boolean;
    pixels_via_tag_manager: boolean; ano_rodape: number | null;
  };
  instagram: {
    disponivel: boolean; usuario?: string; motivo?: string; seguidores?: number | null;
    publicacoes?: number | null; dias_desde_ultimo_post?: number | null; posts_90_dias?: number;
    engajamento_medio?: number | null; link?: string; nome?: string; bio?: string; foto?: string;
    seguindo?: number | null; ultimo_post_em?: string; posts_por_semana?: number; taxa_engajamento?: number | null;
    reels_pct?: number | null; bio_tem_link?: boolean; link_da_bio?: string;
  };
  /** O veredito de social media (precisa / irregular / ativo / agencia / sem_dados), com os motivos e o que uma agência venderia. */
  social?: {
    status: 'precisa' | 'irregular' | 'ativo' | 'agencia' | 'sem_dados';
    rotulo: string; resumo: string; motivos: string[]; oportunidades: string[]; usuario?: string; link?: string; anuncios?: boolean;
    metricas: {
      seguidores?: number | null; seguindo?: number | null; publicacoes?: number | null; posts_90_dias?: number; posts_por_semana?: number;
      dias_desde_ultimo_post?: number | null; ultimo_post_em?: string; taxa_engajamento?: number | null; engajamento_medio?: number | null;
      reels_pct?: number | null; bio?: string; link_da_bio?: string; nome?: string;
    };
  };
  quem_cuida: {
    veredito: 'agencia' | 'dono' | 'abandonado' | 'ninguem' | 'indefinido';
    rotulo: string; confianca: string; evidencias: string[]; abordagem: string; lacunas: string[];
  };
  // Dossie. Raio-x guardado antes dele chega sem estes campos.
  empresa?: DossieEmpresa;
  pessoas?: { nome: string; cargo: string; fonte: string }[];
  dores?: { titulo: string; evidencia: string; peso: 'alto' | 'medio' | 'baixo' }[];
  abordagem?: DossieAbordagem | null;
}

export interface DossieEmpresa {
  cnpj?: string; razao_social?: string; nome_fantasia?: string; situacao?: string; aberta_em?: string;
  anos_de_atividade?: number | null; porte?: string; atividade?: string; municipio?: string; uf?: string;
  socios?: { nome: string; qualificacao: string }[]; fonte?: string;
}

export interface DossieAbordagem {
  angulo: string; abertura: string; por_que_funciona: string; objecao_provavel: string;
  resposta_a_objecao: string; proximo_passo: string; evitar: string; origem: 'ia' | 'fatos'; canal: string;
}


// ------------------------------------------------------------- pipeline

export interface PipelineMovimento {
  de: string;
  para: string;
  por: string;
  motivo: string;
  em: string;
}

/** A tag de qualificação do lead no pipeline: como ele está andando (Quente, Perguntou valor, Esfriando...), calculada pelo servidor. */
export interface Qualificacao { id: string; rotulo: string; tom: string; dica: string }

export interface AnaliseDoPipeline {
  abordados: number; responderam: number; taxa_resposta: number;
  horario: { nome: string; enviadas: number; responderam: number; taxa: number }[];
  dia: { nome: string; enviadas: number; responderam: number; taxa: number }[];
  valor: { nome: string; enviadas: number; responderam: number; taxa: number }[];
  arte: { nome: string; enviadas: number; responderam: number; taxa: number }[];
  dicas: { tipo: 'dica' | 'alerta' | 'info'; titulo: string; texto: string }[];
  minimo_para_concluir: number;
}

export interface PipelineItem {
  id: string;
  qualificacao?: Qualificacao;
  etapa: string;
  origem?: string;
  lead?: Partial<LeadItem>;
  historico?: PipelineMovimento[];
  atualizado?: string;
  agente?: string;
  reuniao_em?: string;
  reuniao_texto?: string;
  previa_abertura?: { visitas: number; ultima: string };
  /** a régua de abordagens terminou sem resposta: o lead saiu de Meus Leads e do pipeline (o registro fica no servidor) */
  encerrado?: { em: string; motivo: string };
}

export interface AgenteDoServidor { id: string; rotulo: string; descricao: string }

export interface ModeloWhatsApp {
  existe: boolean;
  status: string; // PENDING | APPROVED | REJECTED | ''
  motivo: string;
  texto: string;
  lote: number;
}

export interface DisparoResultado {
  enviados: { id: string; nome: string }[];
  ignorados: { id: string; nome?: string; motivo: string }[];
  falhas: { id: string; nome?: string; motivo: string }[];
}


// ------------------------------------------------------- fila de envio

export type CanalFila = 'email' | 'whatsapp' | 'instagram_direct' | 'linkedin_msg';

export interface ItemFila {
  id: string;
  lead_id: string;
  nome: string;
  canal: CanalFila;
  assunto: string;
  texto: string;
  link: string;
  gancho?: string;
  seguimentos?: { quando: string; objetivo?: string; texto: string }[];
  status: 'rascunho' | 'pendente' | 'enviando' | 'enviado' | 'pulado' | 'aguardando_limite' | 'falhou';
  motivo?: string;
  /** a pessoa mudou o texto gerado pelo robô */
  editado?: boolean;
  /** a prévia do site deste lead: já criada (a mensagem pede licença para mandar o link) ou a oferecer */
  previa?: 'criada' | 'oferecer' | '';
  previa_url?: string;
  /** este contato já recebeu mensagem antes: a pessoa confirma antes de enviar de novo */
  ja_contatado?: { quando: string; como: string; respondeu: boolean };
  contato?: { email?: string; phone?: string; instagram?: string; linkedin?: string };
  criado: string;
  enviado_em?: string;
  enviado_por?: string;
}

export interface ResumoFila {
  rascunhos?: number; pendentes: number; aguardando_limite: number; enviados: number;
  email_hoje: number; limite_email_dia: number; email_restante: number;
}

export interface ResultadoPreparo {
  lead_id: string; nome: string; canal?: CanalFila;
  resultado: 'enviado' | 'na fila' | 'aguardando' | 'falhou' | 'ignorado' | 'para revisar'; motivo?: string;
  /** falhou por limite da IA gratuita: em quantos segundos vale tentar de novo */
  espera_s?: number;
}

export interface UsuarioAdmin {
  uid: string;
  email: string;
  nome: string;
  criado_em: string;
  ultimo_acesso: string;
  admin: boolean;
  ilimitado: boolean;
  ilimitado_empresa?: boolean;
  /** a entrada foi trancada: uma exclusão começou e não terminou */
  bloqueado?: boolean;
}

export interface SaudeDoNumero {
  disponivel: boolean;
  pontos?: number;
  nivel?: 'boa' | 'atencao' | 'risco';
  rotulo?: string;
  sinais?: { tipo: 'ok' | 'aviso' | 'risco'; texto: string }[];
  dicas?: string[];
  dias_conectado?: number;
  usadas_hoje?: number;
  limite_hoje?: number;
}


/** Desempenho por segmento (ramo) no dashboard: quem responde, mostra interesse e pede o link da prévia. */
export interface SegmentoDesempenho {
  segmento: string;
  leads: number;
  abordados: number;
  responderam: number;
  interessados: number;
  pediram_link: number;
  fechados: number;
  taxa_resposta: number;
  taxa_interesse: number;
}
export interface DestaqueDeSegmento { segmento: string; valor: number; abordados: number }
/** O mesmo desempenho no nível segmento x cidade x estado (a tela agrupa como quiser). */
export interface LinhaDeDesempenho extends SegmentoDesempenho { cidade: string; estado: string }
export interface DesempenhoPorSegmento {
  segmentos: SegmentoDesempenho[];
  linhas?: LinhaDeDesempenho[];
  destaques: { responde_mais: DestaqueDeSegmento | null; mais_interesse: DestaqueDeSegmento | null; mais_pedem_link: DestaqueDeSegmento | null };
  minimo_para_taxa: number;
}


/** A régua de seguimentos: onde cada lead está depois da abordagem (o robô faz sozinho). */
export interface PassoDaRegua { n: number; rotulo: string; estado: 'enviado' | 'agendado' | 'na_fila' | 'cancelado' | 'falhou'; quando: string; texto?: string }
export interface LeadNaRegua {
  lead_id: string; nome: string; telefone: string; enviado_em: string; etapa: string;
  situacao: 'na_regua' | 'concluida' | 'respondeu' | 'cancelada' | 'optout'; fase: string; proxima: string; passos: PassoDaRegua[];
}
export interface ReguaDeSeguimentos {
  leads: LeadNaRegua[];
  resumo: { na_regua: number; saem_hoje: number; contato_final: number; concluidas: number; responderam: number; total: number };
  dias_uteis: number[];
}

/** Modo empresa: uma visita agendada ou serviço realizado; serviço realizado vira retorno de manutenção. */
export interface VisitaServico {
  id: string;
  cliente: string;
  telefone: string;
  servico: string;
  aparelhos: string;
  endereco: string;
  data: string;
  hora: string;
  observacoes: string;
  conversa_id: string;
  status: 'agendada' | 'realizada' | 'cancelada';
  retorno_meses: number;
  realizada_em: string;
  retorno_em: string;
  retorno_avisado: boolean;
}
export interface RetornoServico extends VisitaServico { mensagem: string }


/** Em que momento o robô fala de valor (e as garantias que o dono confirmou). Dois momentos marcados = teste A/B. */
export interface ValorDoRobo {
  momentos: string[];
  garantias: Record<string, boolean>;
  detalhes: Record<string, string>;
}
