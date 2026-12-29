/**
 * O documento HTML completo de um layout premium.
 *
 * Cada layout entrega só o miolo (cabeçalho, seções, rodapé) e o próprio
 * CSS. Aqui entra o que é comum e não pode depender do layout: SEO e dados
 * estruturados, acessibilidade, tipografia fluida, seções extras, barra de
 * ação do celular e o <main>.
 */
import type { SiteData } from './base';
import { type ParFontes, FONTES, ICONES, cssRaiz, linkFontes, linkTel, linkZap } from './premium-base';
import { barraAcaoMovel, cabecaSEO, cssProfissional, envolverMain, luminancia } from './profissional';
import { cssExtras, secoesExtras } from './secoes-extras';

export type OpcoesDocumento = {
  /** layout de fundo escuro: as seções extras acompanham */
  escuro?: boolean;
  /** os modelos que já trazem a própria animação (família Cinema) desligam a revelação padrão */
  semRevelacao?: boolean;
};

/**
 * Fluidez para todos os layouts: cada seção, depois da primeira tela, entra suavemente ao rolar.
 * Só onde o navegador sabe (animation-timeline: view()); nos demais o conteúdo aparece como sempre, sem animação.
 */
const REVELACAO = `
@supports (animation-timeline:view()){
  /* só desloca, nunca esconde: em captura de página inteira, impressão e miniatura a rolagem não anda e a seção saía em branco */
  @keyframes rv-padrao{from{transform:translateY(34px)}to{transform:none}}
  main>section:not(:first-of-type) .wrap>*,body>section:not(:first-of-type) .wrap>*{animation:rv-padrao linear both;animation-timeline:view();animation-range:entry 3% entry 46%}
}
@media(prefers-reduced-motion:reduce){main>section .wrap>*,body>section .wrap>*{animation:none!important}}
`;

/** O que todo modelo usa e alguns esqueciam de estilizar: o botão flutuante e o selo saíam crus no fim da página. O CSS do modelo vence. */
const cssComum = (d: SiteData): string => `
@media(min-width:761px){.zap-fixo{position:fixed;right:22px;bottom:22px;width:60px;height:60px;border-radius:50%;background:#25D366;color:#fff;display:grid;place-items:center;box-shadow:0 12px 30px -8px rgba(0,0,0,.45);z-index:60}
.zap-fixo svg{width:30px;height:30px}}
${d.selo ? '.selo-leadsage{background:#0b0c0f;color:#8b90a0;text-align:center;padding:10px;font-size:12.5px}.selo-leadsage a{color:#e2e5ec;font-weight:700}' : ''}`;

/** Onde as seções extras entram: antes do bloco de contato; sem ele, antes do rodapé. */
const pontoDeInsercao = (corpo: string): number => {
  const contato = corpo.indexOf('id="contato"');
  if (contato >= 0) {
    const inicio = corpo.lastIndexOf('<section', contato);
    if (inicio >= 0) return inicio;
  }
  const rodape = corpo.lastIndexOf('<footer');
  return rodape >= 0 ? rodape : corpo.length;
};

/** Posição logo após o fim da seção de serviços (menu, áreas, cartões), ou -1. */
const depoisDosServicos = (corpo: string): number => {
  const m = /<section[^>]*(?:id="(?:servicos|menu|areas)"|class="[^"]*\b(?:servicos|cartoes|menu|areas)\b[^"]*")/.exec(corpo);
  if (!m) return -1;
  const fim = corpo.indexOf('</section>', m.index);
  return fim < 0 ? -1 : fim + '</section>'.length;
};

/**
 * O layout tem fundo escuro? Lê o `background` do `body` no CSS dele: assim as
 * seções extras acompanham o tema sem cada layout precisar avisar.
 */
const fundoDoModelo = (css: string): string => /body\{[^}]*?background:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/.exec(css)?.[1] || '';
const fundoEscuro = (fundo: string): boolean => !!fundo && luminancia(fundo) < 0.12;

export const documentoPremium = (
  d: SiteData, padrao: ParFontes, css: string, corpo: string, opcoes: OpcoesDocumento = {},
): string => {
  // a fonte escolhida pelo usuário vence o par do layout
  const f = (d.fonte && FONTES[d.fonte]) || padrao;

  const { cedo, resto } = secoesExtras(d, corpo);
  const extras = cedo + resto;
  let miolo = corpo;
  if (resto) {
    const i = pontoDeInsercao(corpo);
    miolo = `${corpo.slice(0, i)}${resto}\n${corpo.slice(i)}`;
  }
  if (cedo) {
    // depois da secao de servicos; sem ela, junto das demais, antes do contato
    const i = depoisDosServicos(miolo);
    miolo = i >= 0 ? `${miolo.slice(0, i)}${cedo}\n${miolo.slice(i)}` : `${miolo.slice(0, pontoDeInsercao(miolo))}${cedo}\n${miolo.slice(pontoDeInsercao(miolo))}`;
  }
  const { html, temMain } = envolverMain(miolo);
  const fundo = fundoDoModelo(css);
  const escuro = opcoes.escuro ?? fundoEscuro(fundo);
  // só usa o fundo do modelo quando ele é de fato claro (ou escuro) como o tema pede: tom médio derrubaria o contraste do texto
  const fundoCombina = !!fundo && (escuro ? luminancia(fundo) < 0.05 : luminancia(fundo) > 0.72);
  const barra = barraAcaoMovel(linkTel(d), linkZap(d), ICONES.tel, ICONES.zap);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${cabecaSEO(d, d.schema || 'LocalBusiness')}
${linkFontes(f)}
<style>${cssRaiz(d, f)}${cssProfissional()}${cssComum(d)}${extras ? cssExtras(escuro, fundoCombina ? fundo : '') : ''}${css.replace(/&amp;/g, '&')}${opcoes.semRevelacao ? '' : REVELACAO}</style>
</head>
<body>
${temMain ? '<a class="pular" href="#conteudo">Pular para o conteúdo</a>' : ''}
${html}
${barra}
</body>
</html>`;
};
