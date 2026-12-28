/**
 * Capa desenhada para quando não existe foto nenhuma (o negócio não tem e os bancos de imagem recusaram).
 *
 * Sem isto a metade direita da capa ficava vazia, ou uma moldura de foto aparecia com um degradê dentro. É um SVG pequeno, com
 * o objeto do ramo em tom sobre tom nas cores da marca: dá assunto à capa sem fingir que é foto do lugar.
 * Vai como data URI, então funciona em qualquer modelo que aceite foto, sem internet e sem script.
 */
import { ajustarCor } from './base';
import { luminancia } from './profissional';

/** Cada desenho cabe numa caixa de 400 x 400 e usa só traço (o preenchimento leve vem do grupo). */
const DESENHOS: Record<string, string> = {
  tesoura: '<circle cx="110" cy="310" r="52"/><circle cx="290" cy="310" r="52"/><path d="M142 269 268 40M258 269 132 40"/><path d="M200 164v.1"/>',
  prato: '<circle cx="210" cy="200" r="120"/><circle cx="210" cy="200" r="76"/><path d="M48 60v90a22 22 0 0 0 44 0V60M70 60v280M372 340V60c-34 20-40 90-34 140h34"/>',
  pao: '<path d="M60 250c0-90 62-150 140-150s140 60 140 150c0 34-26 50-54 50H114c-28 0-54-16-54-50z"/><path d="M130 150l28 70M190 130l22 80M250 142l16 70"/>',
  dente: '<path d="M200 96c-30-26-110-34-122 40-8 56 22 84 30 132 6 40 14 76 38 76 28 0 20-92 54-92s26 92 54 92c24 0 32-36 38-76 8-48 38-76 30-132-12-74-92-66-122-40z"/><path d="M200 96c14 12 30 18 46 18"/>',
  folha: '<path d="M200 360V150"/><path d="M200 230C110 230 70 170 66 90c86 0 134 50 134 140zM200 180c0-86 46-134 134-140 0 86-46 140-134 140z"/>',
  balanca: '<path d="M200 50v290M130 340h140M80 100h240"/><path d="M80 100 34 220h92zM320 100l-46 120h92z"/><path d="M34 220a46 34 0 0 0 92 0M274 220a46 34 0 0 0 92 0"/>',
  casa: '<path d="M50 200 200 70l150 130"/><path d="M90 170v170h220V170"/><path d="M165 340V240h70v100M120 215h30M250 215h30"/>',
  engrenagem: '<circle cx="200" cy="200" r="54"/><circle cx="200" cy="200" r="104"/><path d="M200 96V50M200 350v-46M96 200H50M350 200h-46M126 126 94 94M306 306l-32-32M274 126l32-32M94 306l32-32"/>',
  halter: '<path d="M130 200h140"/><rect x="92" y="110" width="38" height="180" rx="12"/><rect x="270" y="110" width="38" height="180" rx="12"/><rect x="54" y="145" width="38" height="110" rx="12"/><rect x="308" y="145" width="38" height="110" rx="12"/>',
  pata: '<ellipse cx="96" cy="180" rx="32" ry="42"/><ellipse cx="160" cy="108" rx="34" ry="46"/><ellipse cx="240" cy="108" rx="34" ry="46"/><ellipse cx="304" cy="180" rx="32" ry="42"/><path d="M200 190c-54 0-96 52-96 98 0 34 28 48 54 42 28-8 56-8 84 0 26 6 54-8 54-42 0-46-42-98-96-98z"/>',
  livro: '<path d="M200 110c-40-30-100-34-150-24v220c50-10 110-6 150 24 40-30 100-34 150-24V86c-50-10-110-6-150 24zM200 110v220"/><path d="M90 140c24-2 48 2 70 10M90 190c24-2 48 2 70 10M310 140c-24-2-48 2-70 10M310 190c-24-2-48 2-70 10"/>',
  cruz: '<path d="M150 60h100v90h90v100h-90v90H150v-90H60V150h90z"/>',
  joia: '<path d="M120 80h160l70 90-150 180L50 170z"/><path d="M50 170h300M120 80l40 90 40 180 40-180 40-90M160 170l40-90 40 90"/>',
  tela: '<rect x="50" y="80" width="300" height="200" rx="16"/><path d="M150 340h100M200 280v60M120 220l50-50 40 34 70-74"/>',
  mapa: '<path d="M200 350C130 262 96 214 96 160a104 104 0 0 1 208 0c0 54-34 102-104 190z"/><circle cx="200" cy="160" r="40"/>',
  festa: '<path d="M80 340 150 150l110 110z"/><path d="M200 130c10-40-10-60-20-80M240 170c40-10 50-50 90-40M270 220c30 10 50-10 80 10"/><path d="M280 80v.1M330 180v.1M230 70v.1"/>',
  carro: '<path d="M50 250v-40c0-16 12-24 26-28l40-10 36-52c8-12 20-18 34-18h70c16 0 30 8 38 22l28 48 16 4c14 4 22 14 22 28v46z"/><circle cx="120" cy="260" r="34"/><circle cx="288" cy="260" r="34"/><path d="M130 172h170M216 104v68"/>',
  gota: '<path d="M200 50c60 80 110 136 110 196a110 110 0 0 1-220 0c0-60 50-116 110-196z"/><path d="M140 250a60 60 0 0 0 60 58"/>',
  sacola: '<path d="M90 140h220l24 210H66z"/><path d="M145 170v-50a55 55 0 0 1 110 0v50"/>',
};

const POR_SEGMENTO: Record<string, keyof typeof DESENHOS> = {
  pet: 'pata', doces: 'pao', comida: 'prato', barbearia: 'tesoura', estetica: 'folha', odonto: 'dente', mente: 'folha', saude: 'cruz',
  juridico: 'balanca', imoveis: 'casa', arquitetura: 'casa', oficina: 'engrenagem', fitness: 'halter', educacao: 'livro', moda: 'joia',
  natureza: 'folha', tecnologia: 'tela', turismo: 'mapa', eventos: 'festa', veiculos: 'carro', financeiro: 'tela', limpeza: 'gota', mercado: 'sacola',
};

/** Escurece até a letra branca passar com folga por cima. */
const escura = (cor: string): string => {
  let c = cor;
  for (let i = 0; i < 30 && luminancia(c) > 0.09; i++) c = ajustarCor(c, -10);
  return c;
};

const hex = (c: string, padrao: string): string => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : padrao);

export const ehArte = (v: unknown): boolean => typeof v === 'string' && v.startsWith('data:image/svg+xml');

export const arteDaCapa = (segmento: string, primaria: string, destaque: string): string => {
  const base = escura(hex(primaria, '#1f2937')), d = hex(destaque, '#c8873a');
  const obj = DESENHOS[POR_SEGMENTO[segmento] || ''] || '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" preserveAspectRatio="xMidYMid slice"><defs>`
    + `<linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${ajustarCor(base, -18)}"/><stop offset="1" stop-color="${ajustarCor(base, 34)}"/></linearGradient>`
    + `<radialGradient id="l" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${d}" stop-opacity=".55"/><stop offset="1" stop-color="${d}" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="1600" height="1200" fill="url(#f)"/><circle cx="1010" cy="560" r="620" fill="url(#l)"/>`
    + `<g fill="none" stroke="${d}" stroke-opacity=".28" stroke-width="2"><circle cx="960" cy="600" r="380"/><circle cx="960" cy="600" r="500"/><circle cx="960" cy="600" r="640"/></g>`
    + `<circle cx="960" cy="600" r="300" fill="${ajustarCor(base, 22)}"/>`
    + (obj ? `<g transform="translate(730 370) scale(1.15)" fill="${d}" fill-opacity=".14" stroke="${d}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">${obj}</g>` : '')
    + `</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
};
