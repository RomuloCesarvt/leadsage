/** Retrospectiva do ano: quando aparece, quais telas mostrar e a imagem para compartilhar. Os números vêm prontos do servidor. */
export type Retrospectiva = {
  ano: number; vazia: boolean; titulo: { nome: string; motivo: string };
  buscas: number; leads: number; cidades: number; ramo_top: string; cidade_top: string;
  abordados: number; mensagens_enviadas: number; mensagens_recebidas: number; respostas_do_robo: number;
  responderam: number; conversas: number; reunioes: number; vendas: number;
  sites: number; previas_abertas: number; aberturas: number; servicos: number;
  dias_ativos: number; melhor_dia: string; melhor_hora: number | null;
  serie: 'mensagens' | 'leads'; meses: number[]; mes_campeao: number | null;
};

export type Tom = 'azul' | 'noite' | 'ambar' | 'claro';
export type Cena = { id: string; tom: Tom; antes: string; numero?: number; destaque?: string; depois?: string; detalhes: string[] };

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const CORES: Record<Tom, { fundo: string; texto: string; suave: string; barra: string }> = {
  azul: { fundo: '#1d4ed8', texto: '#ffffff', suave: '#dbeafe', barra: '#3b6cf0' },
  noite: { fundo: '#0b1220', texto: '#ffffff', suave: '#cbd5e1', barra: '#1e2c4a' },
  ambar: { fundo: '#fbbf24', texto: '#0b1220', suave: '#3f2d05', barra: '#f0a90b' },
  claro: { fundo: '#eaf1ff', texto: '#0b1220', suave: '#334155', barra: '#c7d8fd' },
};

/** De dezembro a janeiro, todo ano. Fora disso, null (nada aparece no painel). */
export const anoDaRetrospectiva = (hoje = new Date()): number | null =>
  hoje.getMonth() === 11 ? hoje.getFullYear() : hoje.getMonth() === 0 ? hoje.getFullYear() - 1 : null;

export const milhar = (n: number) => Math.round(n).toLocaleString('pt-BR');
const pl = (n: number, um: string, varios: string) => `${milhar(n)} ${n === 1 ? um : varios}`;
const so = (...t: (string | false | 0 | null | undefined)[]) => t.filter(Boolean) as string[];

/** Só entram as telas que têm número: ninguém vê "0 vendas" na retrospectiva. */
export function montarCenas(r: Retrospectiva, empresa = false): Cena[] {
  if (r.vazia) return [];
  const c: Cena[] = [];
  if (r.leads) c.push({
    id: 'leads', tom: 'azul', antes: 'Você encontrou', numero: r.leads, depois: r.leads === 1 ? 'cliente em potencial' : 'clientes em potencial',
    detalhes: so(`${pl(r.buscas, 'busca', 'buscas')}${r.cidades > 1 ? ` em ${milhar(r.cidades)} cidades` : ''}`,
      r.ramo_top && `O ramo que você mais procurou: ${r.ramo_top}`, r.cidades > 1 && r.cidade_top && `A cidade campeã: ${r.cidade_top}`),
  });
  if (r.abordados || r.mensagens_enviadas) c.push({
    id: 'mensagens', tom: 'noite', antes: r.abordados ? 'Você chamou para conversar' : 'Você enviou', numero: r.abordados || r.mensagens_enviadas,
    depois: r.abordados ? (r.abordados === 1 ? 'negócio' : 'negócios') : (r.mensagens_enviadas === 1 ? 'mensagem' : 'mensagens'),
    detalhes: so(r.abordados && r.mensagens_enviadas && `${pl(r.mensagens_enviadas, 'mensagem enviada', 'mensagens enviadas')} ao todo`, r.responderam && `${pl(r.responderam, 'pessoa respondeu', 'pessoas responderam')}`),
  });
  if (r.conversas) c.push({
    id: 'conversas', tom: 'ambar', antes: 'Você atendeu', numero: r.conversas, depois: r.conversas === 1 ? 'conversa' : 'conversas',
    detalhes: so(r.respostas_do_robo && `O robô escreveu ${pl(r.respostas_do_robo, 'mensagem', 'mensagens')} por você`,
      r.melhor_dia && r.melhor_hora !== null && `Seus clientes respondem mais ${r.melhor_dia === 'sábado' || r.melhor_dia === 'domingo' ? 'no' : 'na'} ${r.melhor_dia} e por volta das ${r.melhor_hora}h`),
  });
  if (!empresa && (r.sites || r.previas_abertas)) c.push({
    id: 'sites', tom: 'claro', antes: r.sites ? 'Você criou' : 'Seus clientes abriram', numero: r.sites || r.previas_abertas,
    depois: r.sites ? (r.sites === 1 ? 'site' : 'sites') : (r.previas_abertas === 1 ? 'prévia' : 'prévias'),
    detalhes: so(r.sites && r.previas_abertas && `${pl(r.previas_abertas, 'prévia aberta', 'prévias abertas')} pelos clientes`, r.aberturas > r.previas_abertas && `${milhar(r.aberturas)} visitas somando tudo`),
  });
  if (empresa && r.servicos) c.push({ id: 'servicos', tom: 'claro', antes: 'Você realizou', numero: r.servicos, depois: r.servicos === 1 ? 'serviço' : 'serviços', detalhes: [] });
  if (r.vendas || r.reunioes) c.push({
    id: 'negocios', tom: 'azul', antes: r.vendas ? 'Você fechou' : 'Você marcou', numero: r.vendas || r.reunioes,
    depois: r.vendas ? (r.vendas === 1 ? 'negócio' : 'negócios') : (r.reunioes === 1 ? 'reunião' : 'reuniões'),
    detalhes: so(r.vendas && r.reunioes && `${pl(r.reunioes, 'reunião marcada', 'reuniões marcadas')} no caminho`),
  });
  if (r.mes_campeao) c.push({
    id: 'meses', tom: 'noite', antes: 'Seu mês mais forte foi', destaque: MESES[r.mes_campeao - 1],
    depois: r.serie === 'mensagens' ? pl(r.meses[r.mes_campeao - 1], 'mensagem trocada', 'mensagens trocadas') : pl(r.meses[r.mes_campeao - 1], 'cliente encontrado', 'clientes encontrados'),
    detalhes: so(r.dias_ativos > 1 && `Você teve movimento em ${milhar(r.dias_ativos)} dias do ano`),
  });
  return c;
}

/** Os números do resumo final e da imagem: os que existem, os mais importantes primeiro. */
export function resumo(r: Retrospectiva, empresa = false): { valor: string; rotulo: string }[] {
  const t: [number, string, string][] = [
    [r.vendas, 'negócio fechado', 'negócios fechados'], [r.reunioes, 'reunião marcada', 'reuniões marcadas'], [r.conversas, 'conversa atendida', 'conversas atendidas'],
    [r.leads, 'cliente encontrado', 'clientes encontrados'], [r.mensagens_enviadas, 'mensagem enviada', 'mensagens enviadas'],
    empresa ? [r.servicos, 'serviço realizado', 'serviços realizados'] : [r.sites, 'site criado', 'sites criados'],
    [empresa ? 0 : r.previas_abertas, 'prévia aberta', 'prévias abertas'],
  ];
  return t.filter(([n]) => n > 0).slice(0, 6).map(([n, um, varios]) => ({ valor: milhar(n), rotulo: n === 1 ? um : varios }));
}

const FONTE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** A imagem vertical (1080x1920) para Status e Stories. Só totais: nunca o nome ou o telefone de um cliente. */
export async function imagemDaRetrospectiva(r: Retrospectiva, nome: string, empresa = false): Promise<Blob> {
  const tela = document.createElement('canvas');
  tela.width = 1080; tela.height = 1920;
  const x = tela.getContext('2d');
  if (!x) throw new Error('Este navegador não conseguiu montar a imagem.');
  const c = CORES.noite;
  x.fillStyle = c.fundo; x.fillRect(0, 0, 1080, 1920);
  const maior = Math.max(1, ...r.meses);
  r.meses.forEach((v, i) => {
    const h = 20 + (v / maior) * 420;
    x.fillStyle = i + 1 === r.mes_campeao ? '#f59e0b' : c.barra;
    x.fillRect(40 + i * 84, 1920 - h, 76, h);
  });
  const escreve = (t: string, px: number, y: number, tam: number, cor: string, peso = 800, larg = 920) => {
    x.fillStyle = cor;
    for (let f = tam; f > 20; f -= 2) { x.font = `${peso} ${f}px ${FONTE}`; if (x.measureText(t).width <= larg) break; }
    x.fillText(t, px, y);
  };
  if (nome) escreve(nome, 80, 200, 46, c.suave, 600);
  escreve(`Meu ${r.ano} no LeadSage`, 80, 290, 84, c.texto);
  escreve(r.titulo.nome, 80, 390, 64, '#fbbf24');
  resumo(r, empresa).forEach((q, i) => {
    const px = 80 + (i % 2) * 480, y = 610 + Math.floor(i / 2) * 270;
    escreve(q.valor, px, y, 132, c.texto, 800, 430);
    escreve(q.rotulo, px, y + 58, 36, c.suave, 500, 430);
  });
  escreve('leadsageofc.vercel.app', 80, 1400, 36, c.suave, 600);
  return new Promise((ok, erro) => tela.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui gerar a imagem.'))), 'image/png'));
}
