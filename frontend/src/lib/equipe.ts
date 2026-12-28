/** O que a tela da Equipe de IA recebe do servidor (backend/app/equipe.py) e as regras do que pedir antes de consultar. */
export interface Especialista {
  id: string; nome: string; grupo: string; descricao: string;
  precisa: ('lead' | 'texto' | 'site')[];
  lead_opcional?: boolean; texto_opcional?: string; texto_rotulo?: string; texto_exemplo?: string;
}
export interface CotaDaEquipe { usados: number; limite: number | null; restantes: number | null; volta_em: string }
export interface DadosDaEquipe {
  agentes: Especialista[];
  leads: { id: string; nome: string; etapa: string }[];
  sites: { id: string; nome: string; lead_id: string }[];
  cota: CotaDaEquipe;
}
export interface TextosDoSite { capas: string[]; sobre: string; servicos: { titulo: string; descricao: string }[]; botao: string }
export interface OpcaoDaProposta { nome: string; inclui: string[]; para_quem: string; valor: string }
export interface RespostaDaEquipe {
  /** o lead de quem a resposta fala; vazio quando não é sobre um lead */
  lead_id: string; lead: any | null; site: TextosDoSite | null; opcoes: OpcaoDaProposta[];
  agente: string; resumo: string; blocos: { titulo: string; itens: string[] }[]; mensagem: string; proximo_passo: string;
  alertas: string[]; conferir: string[]; destaques: { id: string; nome: string; etapa: string }[];
  funil: { total: number; por_etapa: Record<string, number> } | null;
  telefone: string; cota: CotaDaEquipe;
}

export const pedeLead = (e: Especialista) => e.precisa.includes('lead') || !!e.lead_opcional;
export const pedeTexto = (e: Especialista) => e.precisa.includes('texto') || !!e.texto_opcional;

/** O que ainda falta para consultar, na palavra da tela; vazio = pode consultar. */
export const oQueFalta = (e: Especialista, v: { lead: string; site: string; texto: string }): string => {
  if (e.precisa.includes('lead') && !v.lead) return 'Escolha um lead';
  if (e.precisa.includes('site') && !v.site) return 'Escolha um site';
  if (e.precisa.includes('texto') && v.texto.trim().length < 3) return 'Escreva o texto';
  return '';
};

export const linkDoWhats = (telefone: string, mensagem: string): string => {
  const n = telefone.replace(/\D/g, '');
  return n.length < 10 ? '' : `https://wa.me/${n.length <= 11 ? '55' + n : n}?text=${encodeURIComponent(mensagem)}`;
};
