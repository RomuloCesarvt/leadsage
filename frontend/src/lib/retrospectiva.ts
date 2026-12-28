/** Retrospectiva do ano: quando aparece e quais telas mostrar. Os números vêm prontos do servidor. */
export type Posicao = { nome: string; total: number };
export type Retrospectiva = {
  ano: number; vazia: boolean; titulo: { nome: string; motivo: string };
  buscas: number; leads: number; cidades: number; ramo_top: string; cidade_top: string; top_ramos: Posicao[]; top_cidades: Posicao[];
  abordados: number; mensagens_enviadas: number; mensagens_recebidas: number; respostas_do_robo: number;
  responderam: number; conversas: number; reunioes: number; vendas: number;
  sites: number; previas_abertas: number; aberturas: number; servicos: number;
  dias_ativos: number; melhor_dia: string; melhor_hora: number | null; horas: number[]; fora_do_horario: number | null;
  serie: 'mensagens' | 'leads'; meses: number[]; mes_campeao: number | null;
};

/** `frase` e `itens` aceitam **negrito**. `visual` é o desenho ao lado (ou embaixo, no celular). */
export type Cena = {
  id: string; rotulo: string; numero?: number; destaque?: string; depois?: string; frase?: string;
  visual?: { tipo: 'ranking'; titulo: string; linhas: Posicao[]; unidade: [string, string] } | { tipo: 'meses' } | { tipo: 'horas' }
    | { tipo: 'pontos'; total: number; legenda: string } | { tipo: 'numeros'; itens: Posicao[] };
};

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** De dezembro a janeiro, todo ano. Fora disso, null (nada aparece no painel). */
export const anoDaRetrospectiva = (hoje = new Date()): number | null =>
  hoje.getMonth() === 11 ? hoje.getFullYear() : hoje.getMonth() === 0 ? hoje.getFullYear() - 1 : null;

export const milhar = (n: number) => Math.round(n).toLocaleString('pt-BR');
const pl = (n: number, um: string, varios: string) => (n === 1 ? um : varios);
const forte = (n: number, um: string, varios: string) => `**${milhar(n)}** ${pl(n, um, varios)}`;

/** Só entram as telas que têm número: ninguém vê "0 vendas" na retrospectiva. */
export function montarCenas(r: Retrospectiva, empresa = false): Cena[] {
  if (r.vazia) return [];
  const c: Cena[] = [], ramos = r.top_ramos || [], cidades = r.top_cidades || [];
  if (r.leads) c.push({
    id: 'leads', rotulo: `Clientes em potencial em ${r.ano}`, numero: r.leads, depois: pl(r.leads, 'negócio encontrado', 'negócios encontrados'),
    frase: `Foram ${forte(r.buscas, 'busca', 'buscas')}${r.cidades > 1 ? ` em ${forte(r.cidades, 'cidade', 'cidades')}` : ''}.`,
    visual: ramos.length ? { tipo: 'ranking', titulo: 'Ramos que você mais procurou', linhas: ramos, unidade: ['negócio', 'negócios'] } : undefined,
  });
  if (r.leads && cidades.length > 1) c.push({
    id: 'cidades', rotulo: 'Sua cidade do ano', destaque: cidades[0].nome, frase: `${forte(cidades[0].total, 'negócio encontrado', 'negócios encontrados')} só ali.`,
    visual: { tipo: 'ranking', titulo: 'Onde você mais buscou', linhas: cidades, unidade: ['negócio', 'negócios'] },
  });
  const enviadas = r.mensagens_enviadas;
  if (r.abordados || enviadas) {
    const itens = [{ nome: pl(enviadas, 'mensagem enviada', 'mensagens enviadas'), total: r.abordados ? enviadas : 0 },
      { nome: pl(r.responderam, 'pessoa respondeu', 'pessoas responderam'), total: r.responderam }].filter(q => q.total);
    c.push({
      id: 'mensagens', rotulo: r.abordados ? 'Você puxou conversa com' : 'Mensagens enviadas', numero: r.abordados || enviadas,
      depois: r.abordados ? pl(r.abordados, 'negócio', 'negócios') : pl(enviadas, 'mensagem', 'mensagens'), visual: itens.length ? { tipo: 'numeros', itens } : undefined,
    });
  }
  if (r.mes_campeao) {
    const n = r.meses[r.mes_campeao - 1], mes = MESES[r.mes_campeao - 1];
    c.push({
      id: 'meses', rotulo: 'Seu mês mais forte', destaque: mes, visual: { tipo: 'meses' },
      frase: `${r.serie === 'mensagens' ? forte(n, 'mensagem trocada', 'mensagens trocadas') : forte(n, 'negócio encontrado', 'negócios encontrados')} em um mês só.${r.dias_ativos > 1 ? ` No ano, você teve movimento em ${forte(r.dias_ativos, 'dia', 'dias')}.` : ''}`,
    });
  }
  if (r.horas?.length === 24 && r.melhor_hora !== null && r.melhor_dia) c.push({
    id: 'horas', rotulo: 'Quando seus clientes respondem', destaque: `${r.melhor_hora}h`, depois: r.melhor_dia === 'sábado' || r.melhor_dia === 'domingo' ? r.melhor_dia : `${r.melhor_dia}-feira`,
    frase: `É a hora e o dia em que mais chega mensagem.${r.fora_do_horario ? ` E **${r.fora_do_horario}%** vieram fora do horário comercial.` : ''}`, visual: { tipo: 'horas' },
  });
  if (r.conversas) c.push({
    id: 'conversas', rotulo: `Conversas atendidas em ${r.ano}`, numero: r.conversas, depois: pl(r.conversas, 'conversa', 'conversas'),
    frase: r.respostas_do_robo ? 'O robô ajudou no atendimento.' : 'Todas respondidas por você.',
    visual: r.respostas_do_robo || r.mensagens_recebidas ? { tipo: 'numeros', itens: [
      { nome: pl(r.respostas_do_robo, 'mensagem escrita pelo robô', 'mensagens escritas pelo robô'), total: r.respostas_do_robo },
      { nome: pl(r.mensagens_recebidas, 'mensagem recebida', 'mensagens recebidas'), total: r.mensagens_recebidas }].filter(q => q.total) } : undefined,
  });
  if (!empresa && (r.sites || r.previas_abertas)) c.push({
    id: 'sites', rotulo: r.sites ? `Sites criados em ${r.ano}` : 'Prévias abertas pelos clientes', numero: r.sites || r.previas_abertas,
    depois: r.sites ? pl(r.sites, 'site', 'sites') : pl(r.previas_abertas, 'prévia', 'prévias'),
    visual: r.sites && r.previas_abertas ? { tipo: 'numeros', itens: [
      { nome: pl(r.previas_abertas, 'prévia aberta pelo cliente', 'prévias abertas pelos clientes'), total: r.previas_abertas },
      { nome: 'visitas somando todas', total: r.aberturas > r.previas_abertas ? r.aberturas : 0 }].filter(q => q.total) } : undefined,
  });
  if (empresa && r.servicos) c.push({ id: 'servicos', rotulo: `Serviços realizados em ${r.ano}`, numero: r.servicos, depois: pl(r.servicos, 'serviço', 'serviços'), visual: { tipo: 'pontos', total: r.servicos, legenda: 'Cada coruja é um serviço' } });
  if (r.vendas || r.reunioes) c.push({
    id: 'negocios', rotulo: r.vendas ? 'Negócios fechados' : 'Reuniões marcadas', numero: r.vendas || r.reunioes, depois: r.vendas ? pl(r.vendas, 'negócio', 'negócios') : pl(r.reunioes, 'reunião', 'reuniões'),
    frase: r.vendas && r.reunioes ? `Com ${forte(r.reunioes, 'reunião marcada', 'reuniões marcadas')} pelo caminho.` : undefined,
    visual: { tipo: 'pontos', total: r.vendas || r.reunioes, legenda: r.vendas ? 'Cada coruja é um negócio fechado' : 'Cada coruja é uma reunião' },
  });
  return c;
}

/** Os números do card, os mais importantes primeiro. O primeiro sai grande. */
export function resumo(r: Retrospectiva, empresa = false): { valor: string; rotulo: string }[] {
  const t: [number, string, string][] = [
    [r.conversas, 'conversa atendida', 'conversas atendidas'], [r.leads, 'negócio encontrado', 'negócios encontrados'], [r.vendas, 'negócio fechado', 'negócios fechados'],
    [r.reunioes, 'reunião marcada', 'reuniões marcadas'], empresa ? [r.servicos, 'serviço realizado', 'serviços realizados'] : [r.sites, 'site criado', 'sites criados'],
    [r.mensagens_enviadas, 'mensagem enviada', 'mensagens enviadas'],
  ];
  return t.filter(([n]) => n > 0).slice(0, 4).map(([n, um, varios]) => ({ valor: milhar(n), rotulo: pl(n, um, varios) }));
}
