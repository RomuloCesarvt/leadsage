/** O que a Equipe de IA leva para as outras telas: o texto do site para o construtor e a opção escolhida para a proposta. Nada é publicado nem enviado aqui. */
import { montarPrevia } from '../templates/sites/previa';
import { aplicarCopia } from '../templates/sites/variedade';
import type { SiteData } from '../templates/sites/base';
import type { OpcaoDaProposta, TextosDoSite } from './equipe';

export interface SiteParaEditar { id: string; template: string; builder_data: string; lead?: any; aviso?: string }

/** O site do lead com os textos novos, pronto para abrir no construtor. Site que já existe mantém modelo, cores, fotos e contato. */
export const siteComTextos = (lead: any, site: { id: string; template?: string; builder_data?: string } | null, textos: TextosDoSite, capa: string, fotos: string[] = []): SiteParaEditar => {
  const copia = { slogan: capa, sobre: textos.sobre, servicos: textos.servicos, cta: textos.botao };
  let salvos: SiteData | null = null;
  try { const d = JSON.parse(site?.builder_data || '{}'); if (d && d.empresa) salvos = d; } catch { /* sem os campos do construtor: monta de novo a partir do lead */ }
  if (salvos && site) {
    // a frase foi escolhida a dedo: vai como está, sem o filtro que tira a cidade do slogan
    const novo = { ...aplicarCopia(salvos, copia, ''), slogan: capa };
    return { id: site.id, template: site.template || '', builder_data: JSON.stringify(novo) };
  }
  const p = montarPrevia({ ...lead, copia_ia: copia }, fotos, site?.template || '');
  return { id: site?.id || '', template: p.template, builder_data: JSON.stringify({ ...JSON.parse(p.builder_data), slogan: capa }), lead };
};

export interface PropostaInicial { lead_id: string; escopo: string; valor: string; observacoes: string }

export const propostaDaOpcao = (leadId: string, o: OpcaoDaProposta): PropostaInicial => ({
  lead_id: leadId, valor: o.valor,
  escopo: `Opção ${o.nome}:\n${o.inclui.map(i => `- ${i}`).join('\n')}`,
  observacoes: o.para_quem ? `Para quem serve: ${o.para_quem}` : '',
});
