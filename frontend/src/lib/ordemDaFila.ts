/**
 * A lista de leads para o Disparo: quem acabou de entrar em Meus Leads vem PRIMEIRO; quem já foi trabalhado antes (fila descartada)
 * vai para o fim; e quem já recebeu disparo nem aparece.
 */
import type { LeadItem } from '../types';

const DISPARADOS = ['Enviado', 'Entregue', 'Lido', 'Respondido'];

/**
 * O telefone sem país nem formatação (DDD + 8 últimos dígitos): o mesmo número escrito de jeitos diferentes cai na mesma chave.
 * O 55 sai antes de achar o DDD: "55 14 3222-1100" tem 12 dígitos. A mesma conta está em backend/app/pipeline_store.py (chave_do_telefone).
 */
export const chaveDoFone = (f?: string | null): string => {
  let d = (f || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length < 10) return '';
  return (d.length <= 11 ? d.slice(0, 2) : d.slice(-11, -9)) + d.slice(-8);
};

/** O disparo deste lead já foi feito (pela marca do próprio lead). */
export const jaDisparado = (l: Pick<LeadItem, 'last_contacted_at' | 'outreach_status'>): boolean =>
  Boolean(l.last_contacted_at) || DISPARADOS.includes(l.outreach_status || '');

/** `trabalhados`: ids de leads que já tiveram algum item na fila (descartado, falhou...). Estável: sem carimbo, o último da lista vem antes. */
export const ordenarCandidatos = <T extends Pick<LeadItem, 'id' | 'salvo_em'>>(lista: T[], trabalhados: Set<string>): T[] => {
  const ordem = lista.map((l, posicao) => ({ l, posicao }));
  ordem.sort((a, b) => {
    const ta = trabalhados.has(a.l.id) ? 1 : 0, tb = trabalhados.has(b.l.id) ? 1 : 0;
    if (ta !== tb) return ta - tb;
    const sa = Date.parse(a.l.salvo_em || '') || 0, sb = Date.parse(b.l.salvo_em || '') || 0;
    if (sa !== sb) return sb - sa;                      // mais novo primeiro
    return b.posicao - a.posicao;                       // sem carimbo (antigos): o que entrou por último na lista vem antes
  });
  return ordem.map(o => o.l);
};
