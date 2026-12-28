/**
 * O desenho das logos, em vetor. O nome vira contorno (não depende de fonte instalada) e o símbolo vem de uma biblioteca livre:
 * letras do Google Fonts (licença OFL) e símbolos do Phosphor (licença MIT), os dois liberados para uso comercial.
 */
import type { Font } from 'opentype.js';

export type Estilo = 'moderno' | 'elegante' | 'divertido' | 'forte' | 'classico' | 'natural';
export type Marca = 'solido' | 'duotom' | 'forma' | 'monograma';
export type Forma = 'quadro' | 'circulo' | 'folha' | 'arco' | 'hexagono' | 'escudo';
export type Arranjo = 'lado' | 'pilha' | 'selo' | 'nome';
export type Ideia = { icone: string; cor: string; cor2: string; fonte: string; estilo: Estilo; conceito?: string };
export type Logo = Ideia & { nome: string; slogan: string; marca: Marca; forma: Forma; arranjo: Arranjo };
export type Versao = 'cor' | 'branca' | 'preta';

export const ESTILOS: Record<Estilo, { nome: string; fontes: string[] }> = {
  moderno: { nome: 'Moderno', fontes: ['outfit', 'sora', 'manrope', 'space-grotesk', 'montserrat'] },
  elegante: { nome: 'Elegante', fontes: ['marcellus', 'cormorant-garamond', 'josefin-sans', 'raleway'] },
  divertido: { nome: 'Divertido', fontes: ['nunito', 'quicksand', 'comfortaa', 'pacifico'] },
  forte: { nome: 'Forte', fontes: ['archivo', 'oswald', 'bebas-neue', 'montserrat'] },
  classico: { nome: 'Clássico', fontes: ['dm-serif-display', 'cinzel', 'lora', 'marcellus'] },
  natural: { nome: 'Natural', fontes: ['fraunces', 'lora', 'josefin-sans', 'quicksand'] },
};
/** peso, nome na tela, espaço entre letras (em proporção do corpo) e se vai em maiúsculas */
export const FONTES: Record<string, { peso: number; nome: string; espaco: number; alta?: boolean }> = {
  outfit: { peso: 700, nome: 'Outfit', espaco: -0.02 }, sora: { peso: 700, nome: 'Sora', espaco: -0.03 }, manrope: { peso: 700, nome: 'Manrope', espaco: -0.03 },
  'space-grotesk': { peso: 700, nome: 'Space Grotesk', espaco: -0.03 }, montserrat: { peso: 800, nome: 'Montserrat', espaco: -0.02 }, 'plus-jakarta-sans': { peso: 800, nome: 'Plus Jakarta', espaco: -0.03 },
  marcellus: { peso: 400, nome: 'Marcellus', espaco: 0.06, alta: true }, 'cormorant-garamond': { peso: 600, nome: 'Cormorant', espaco: 0 }, 'josefin-sans': { peso: 600, nome: 'Josefin', espaco: 0.08, alta: true },
  raleway: { peso: 600, nome: 'Raleway', espaco: 0.1, alta: true }, nunito: { peso: 800, nome: 'Nunito', espaco: -0.01 }, quicksand: { peso: 700, nome: 'Quicksand', espaco: -0.01 },
  comfortaa: { peso: 700, nome: 'Comfortaa', espaco: -0.03 }, pacifico: { peso: 400, nome: 'Pacifico', espaco: 0 }, archivo: { peso: 800, nome: 'Archivo', espaco: -0.02 },
  oswald: { peso: 600, nome: 'Oswald', espaco: 0.03, alta: true }, 'bebas-neue': { peso: 400, nome: 'Bebas Neue', espaco: 0.04, alta: true }, 'dm-serif-display': { peso: 400, nome: 'DM Serif', espaco: 0 },
  cinzel: { peso: 600, nome: 'Cinzel', espaco: 0.03, alta: true }, lora: { peso: 600, nome: 'Lora', espaco: 0 }, fraunces: { peso: 600, nome: 'Fraunces', espaco: -0.01 },
};
export const PALETAS: [string, string][] = [
  ['#0f4c81', '#f2a541'], ['#0f766e', '#7dd3c0'], ['#1f2937', '#d4a24e'], ['#9d174d', '#f4a6c0'], ['#166534', '#a3c644'], ['#6d28d9', '#f0abfc'], ['#b45309', '#fcd34d'], ['#b91c1c', '#fbbf77'], ['#1d4ed8', '#38bdf8'], ['#7c4a2d', '#e0b88a'],
];
/** ramo → símbolos e paletas preferidas. O primeiro que casar vale. */
const RAMOS: [RegExp, string[], number[]][] = [
  [/dent|odont|ortodon/i, ['tooth', 'smiley', 'sparkle', 'shield-plus', 'heart', 'star-four'], [1, 0, 8]],
  [/fisio|quiro|osteo|pilates|rpg\b/i, ['person-simple-tai-chi', 'person-arms-spread', 'heartbeat', 'hand-heart', 'bone', 'wave-sine'], [1, 4, 0]],
  [/psic|terap|mental|coach/i, ['brain', 'flower-lotus', 'leaf', 'chats-circle', 'butterfly', 'hand-heart'], [1, 5, 4]],
  [/est[eé]tic|beleza|sal[aã]o|cabelei|sobrancel|unha|manicure|maqui|spa\b|depil/i, ['flower-lotus', 'sparkle', 'scissors', 'flower-tulip', 'butterfly', 'drop', 'hair-dryer'], [3, 2, 9]],
  [/barb/i, ['scissors', 'crown-simple', 'seal', 'knife'], [2, 7, 9]],
  [/pet|veterin|animal|c[aã]o|gato/i, ['paw-print', 'dog', 'cat', 'bone', 'heart', 'bird'], [6, 1, 4]],
  [/pizz/i, ['pizza', 'fire', 'chef-hat', 'flame'], [7, 6, 4]],
  [/caf[eé]|cafeter/i, ['coffee', 'coffee-bean', 'cookie', 'plant'], [9, 6, 2]],
  [/padar|confeit|bolo|doce/i, ['bread', 'cake', 'cookie', 'chef-hat', 'grains', 'cherries'], [6, 9, 3]],
  [/restaur|lanch|hamb|comida|bar\b|chur|a[cç]a[ií]/i, ['fork-knife', 'chef-hat', 'hamburger', 'cooking-pot', 'flame', 'bowl-food', 'pepper'], [7, 6, 2]],
  [/advog|advoc|jur[ií]d|direito/i, ['scales', 'gavel', 'bank', 'shield-check', 'seal-check'], [2, 0, 9]],
  [/cont[aá]b|finan|conta(dor|bil)/i, ['chart-line-up', 'calculator', 'coins', 'handshake', 'chart-bar'], [0, 4, 8]],
  [/imob|im[oó]ve|corretor|constru|engenh|arquit|reform|marcen|m[oó]ve/i, ['house-line', 'buildings', 'key', 'blueprint', 'compass-tool', 'armchair', 'hammer'], [0, 2, 9]],
  [/academ|crossfit|personal|fitness|muscula/i, ['barbell', 'lightning', 'person-simple-run', 'heartbeat', 'trophy', 'mountains'], [7, 2, 8]],
  [/ar.condicionado|climat|refriger/i, ['snowflake', 'fan', 'wind', 'thermometer-cold', 'drop'], [8, 0, 1]],
  [/mec[aâ]n|auto|carro|oficina|moto|pneu/i, ['wrench', 'car-profile', 'gear-six', 'steering-wheel', 'engine', 'tire'], [7, 2, 0]],
  [/m[eé]dic|cl[ií]nic|sa[uú]de|cardio|derma|pediat|hospital|nutri/i, ['heartbeat', 'stethoscope', 'hand-heart', 'first-aid', 'drop', 'leaf', 'asclepius'], [1, 0, 4]],
  [/agr|fazend|jardin|flor|planta|sement/i, ['plant', 'tree', 'grains', 'tractor', 'leaf', 'sun-horizon'], [4, 6, 9]],
  [/escol|curso|ensino|idioma|creche|educa/i, ['graduation-cap', 'book-open', 'pencil-simple', 'puzzle-piece', 'lightbulb', 'chalkboard-teacher'], [8, 6, 5]],
  [/agência|agencia|market|public|design|digital|site/i, ['megaphone-simple', 'rocket-launch', 'target', 'lightning', 'cursor-click', 'planet'], [5, 8, 2]],
  [/roupa|moda|loja|boutique|joia|semijoia/i, ['dress', 'coat-hanger', 'diamond', 'handbag', 'crown-simple'], [3, 2, 5]],
  [/turism|viag|hotel|pousad/i, ['compass', 'airplane-tilt', 'tree-palm', 'mountains', 'sun-horizon', 'suitcase'], [8, 6, 1]],
  [/foto|filma|v[ií]deo|event|festa/i, ['camera', 'aperture', 'confetti', 'sparkle', 'balloon'], [2, 5, 3]],
  [/limp|lavand|higien/i, ['sparkle', 'broom', 'drop', 'washing-machine', 'hand-soap'], [8, 1, 4]],
  [/inform|tecnolog|celular|comput|software|energia|solar|el[eé]tric/i, ['circuitry', 'cpu', 'lightning', 'sun', 'plug', 'cube'], [8, 6, 0]],
];
const GERAIS = ['star-four', 'handshake', 'seal-check', 'mountains', 'compass', 'diamond', 'sparkle'];

const luz = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contraste = (a: string, b: string) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Escurece a cor até ela aparecer bem no fundo branco. */
export function legivel(hex: string, minimo = 3.2): string {
  let c = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#1f2937';
  for (let k = 0; k < 30 && contraste(c, '#ffffff') < minimo; k++) c = '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.92).toString(16).padStart(2, '0')).join('');
  return c;
}

export const iniciais = (nome: string) => {
  const p = nome.replace(/[^\p{L}\p{N}\s&]/gu, ' ').split(/\s+/).filter(w => w && !/^(de|da|do|das|dos|e|&|a|o|the|dra?|dr)$/i.test(w));
  return ((p[0]?.[0] || 'L') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
};

/** Sem a IA (ou junto com ela): os símbolos do ramo com paletas e letras que combinam com o estilo. */
export function ideiasDoRamo(ramo: string, nome: string, estilo: Estilo | ''): Ideia[] {
  const [, icones, cores] = RAMOS.find(([re]) => re.test(ramo)) || RAMOS.find(([re]) => re.test(nome)) || [null, GERAIS, [0, 2, 8]] as const;
  const estilos = Object.keys(ESTILOS) as Estilo[];
  return icones.map((icone, i) => {
    const e = estilo || estilos[i % estilos.length], [cor, cor2] = PALETAS[cores[i % cores.length]];
    return { icone, cor, cor2, estilo: e, fonte: ESTILOS[e].fontes[i % ESTILOS[e].fontes.length] };
  });
}

const RECEITAS: { marca: Marca; forma: Forma; arranjo: Arranjo }[] = [
  { marca: 'solido', forma: 'quadro', arranjo: 'lado' }, { marca: 'forma', forma: 'circulo', arranjo: 'pilha' }, { marca: 'monograma', forma: 'folha', arranjo: 'lado' }, { marca: 'duotom', forma: 'quadro', arranjo: 'pilha' },
  { marca: 'solido', forma: 'circulo', arranjo: 'selo' }, { marca: 'forma', forma: 'arco', arranjo: 'lado' }, { marca: 'solido', forma: 'quadro', arranjo: 'nome' }, { marca: 'monograma', forma: 'circulo', arranjo: 'pilha' },
  { marca: 'forma', forma: 'folha', arranjo: 'lado' }, { marca: 'solido', forma: 'quadro', arranjo: 'pilha' }, { marca: 'forma', forma: 'hexagono', arranjo: 'lado' }, { marca: 'monograma', forma: 'escudo', arranjo: 'lado' },
];
/** Seis logos por rodada, cada uma com uma montagem diferente. */
export function montarLogos(ideias: Ideia[], nome: string, slogan: string, rodada = 0): Logo[] {
  if (!ideias.length) return [];
  return Array.from({ length: 6 }, (_, k) => {
    const n = rodada * 6 + k, i = ideias[(n + rodada) % ideias.length], volta = Math.floor(n / ideias.length), fontes = ESTILOS[i.estilo].fontes;
    const receita = RECEITAS[(n + Math.floor(n / RECEITAS.length) * 5) % RECEITAS.length], paleta = volta > 0 && volta % 2 === 0 ? PALETAS[(n * 3) % PALETAS.length] : [i.cor, i.cor2];
    return { ...i, ...receita, arranjo: receita.arranjo === 'selo' && nome.length > 24 ? 'pilha' : receita.arranjo, cor: legivel(paleta[0]), cor2: paleta[1], fonte: volta || !FONTES[i.fonte] ? fontes[n % fontes.length] : i.fonte, nome: nome.trim(), slogan: slogan.trim() };
  });
}

/* ------------------------------------------------------------ letras e símbolos */
const CDN = 'https://cdn.jsdelivr.net';
const guardados = new Map<string, Promise<any>>();
const umaVez = <T,>(chave: string, buscar: () => Promise<T>): Promise<T> => {
  if (!guardados.has(chave)) guardados.set(chave, buscar().catch(e => { guardados.delete(chave); throw e; }));
  return guardados.get(chave)!;
};
export const carregarFonte = (id: string, peso = FONTES[id].peso): Promise<Font> => umaVez(`f:${id}:${peso}`, async () => {
  const [{ parse }, r] = await Promise.all([import('opentype.js'), fetch(`${CDN}/fontsource/fonts/${id}@latest/latin-${peso}-normal.ttf`)]);
  if (!r.ok) throw new Error('Não consegui carregar a letra desta logo. Confira a internet e tente de novo.');
  return parse(await r.arrayBuffer());
});
type Traco = { d: string; claro: boolean };
export const carregarSimbolo = (nome: string, tipo: 'fill' | 'duotone'): Promise<Traco[]> => umaVez(`s:${nome}:${tipo}`, async () => {
  const r = await fetch(`${CDN}/npm/@phosphor-icons/core@2.1.1/assets/${tipo}/${nome}-${tipo}.svg`);
  if (!r.ok) throw new Error(`Símbolo não encontrado: ${nome}`);
  return lerSimbolo(await r.text());
});
export const lerSimbolo = (svg: string): Traco[] => [...svg.matchAll(/<path\b([^>]*)>/g)].map(m => ({ d: / d="([^"]+)"/.exec(m[1])?.[1] || '', claro: / opacity="/.test(m[1]) })).filter(t => /^[\dMmLlHhVvCcSsQqTtAaZz.,\s-]+$/.test(t.d));

/* ------------------------------------------------------------ desenho */
const n2 = (v: number) => Math.round(v * 100) / 100;
type Caixa = { x1: number; y1: number; x2: number; y2: number };
type Texto = { d: string; caixa: Caixa };

function escrever(f: Font, texto: string, corpo: number, espaco: number): Texto {
  const p = f.getPath(texto, 0, 0, corpo, { kerning: true, letterSpacing: espaco } as any), b = p.getBoundingBox();
  return { d: p.toPathData(2), caixa: b };
}
/** O nome em uma ou duas linhas: quebra no espaço que deixa as linhas mais parecidas. */
export function linhasDoNome(nome: string, maximo = 15): string[] {
  const p = nome.split(/\s+/);
  if (nome.length <= maximo || p.length < 2) return [nome];
  let melhor = 1, menor = Infinity;
  for (let i = 1; i < p.length; i++) { const m = Math.max(p.slice(0, i).join(' ').length, p.slice(i).join(' ').length); if (m < menor) { menor = m; melhor = i; } }
  return [p.slice(0, melhor).join(' '), p.slice(melhor).join(' ')];
}
const FORMAS: Record<Forma, string> = {
  quadro: '<rect width="100" height="100" rx="24"/>', circulo: '<circle cx="50" cy="50" r="50"/>', folha: '<path d="M50 0H94a6 6 0 0 1 6 6V50a50 50 0 0 1-50 50H6a6 6 0 0 1-6-6V50A50 50 0 0 1 50 0Z"/>',
  arco: '<path d="M50 0A44 44 0 0 1 94 44V93a7 7 0 0 1-7 7H13a7 7 0 0 1-7-7V44A44 44 0 0 1 50 0Z"/>', hexagono: '<path d="M43 2a14 14 0 0 1 14 0L87 19a14 14 0 0 1 7 12V69a14 14 0 0 1-7 12L57 98a14 14 0 0 1-14 0L13 81a14 14 0 0 1-7-12V31a14 14 0 0 1 7-12Z"/>',
  escudo: '<path d="M50 0C62 8 77 12 92 12a3 3 0 0 1 3 3V48c0 26-18 44-45 52C23 92 5 74 5 48V15a3 3 0 0 1 3-3C23 12 38 8 50 0Z"/>',
};

export type Recursos = { fonte: Font; apoio: Font; simbolo: Traco[]; duotom: Traco[] };
export async function carregarRecursos(l: Pick<Logo, 'fonte' | 'icone' | 'marca' | 'arranjo'>): Promise<Recursos> {
  const usa = l.marca !== 'monograma' || l.arranjo === 'selo';
  const [fonte, apoio, simbolo, duotom] = await Promise.all([
    carregarFonte(FONTES[l.fonte] ? l.fonte : 'outfit'), carregarFonte('manrope', 600),
    usa ? carregarSimbolo(l.icone, 'fill').catch(() => carregarSimbolo('star-four', 'fill')) : [], usa && l.marca === 'duotom' ? carregarSimbolo(l.icone, 'duotone').catch(() => []) : [],
  ]);
  return { fonte, apoio, simbolo, duotom };
}

/** Devolve o SVG pronto. `branca` e `preta` são de uma cor só: o que era vazado vira furo de verdade. */
export function desenharLogo(l: Logo, r: Recursos, versao: Versao = 'cor', id = 'm'): { svg: string; largura: number; altura: number } {
  const uma = versao === 'branca' ? '#ffffff' : versao === 'preta' ? '#111111' : '', cor = uma || l.cor, cor2 = uma || l.cor2, cinza = uma || '#5b6472';
  const def = FONTES[l.fonte] || FONTES.outfit, nome = def.alta ? l.nome.toUpperCase() : l.nome;
  const caminhos = (t: Traco[]) => t.map(q => `<path d="${q.d}"/>`).join('');
  const icone = (lado: number, cx: number, cy: number, fill: string) => `<g fill="${fill}" transform="translate(${n2(cx - lado / 2)} ${n2(cy - lado / 2)}) scale(${n2(lado / 256 * 1000) / 1000})">${caminhos(r.simbolo)}</g>`;
  const furar = (forma: string, dentro: (fill: string) => string) => uma
    ? `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/>${dentro('#000')}</mask><g mask="url(#${id})" fill="${cor}">${forma}</g>`
    : `<g fill="${cor}">${forma}</g>${dentro('#ffffff')}`;

  // o símbolo, numa caixa de 100 x 100
  const simbolo = (): string => {
    if (l.marca === 'monograma') {
      const t = iniciais(l.nome), corpo = t.length > 1 ? 50 : 66, q = escrever(r.fonte, t, corpo, 0), c = q.caixa;
      const larg = c.x2 - c.x1, esc = Math.min(1, 62 / larg);
      return furar(FORMAS[l.forma], f => `<path fill="${f}" transform="translate(${n2(50 - (c.x1 + larg / 2) * esc)} ${n2(50 - ((c.y1 + c.y2) / 2) * esc)}) scale(${n2(esc)})" d="${q.d}"/>`);
    }
    if (l.marca === 'forma') return furar(FORMAS[l.forma], f => icone(62, 50, l.forma === 'arco' ? 54 : 50, f));
    if (l.marca === 'duotom' && r.duotom.length) return `<g transform="translate(-8 -8) scale(.453)">${r.duotom.map(q => `<path d="${q.d}" fill="${q.claro ? cor2 : cor}"${q.claro && uma ? ' opacity=".35"' : ''}/>`).join('')}</g>`;
    return icone(116, 50, 50, cor);
  };

  const partes: string[] = [], caixa: Caixa = { x1: 0, y1: 0, x2: 0, y2: 0 };
  const cresce = (x1: number, y1: number, x2: number, y2: number) => { caixa.x1 = Math.min(caixa.x1, x1); caixa.y1 = Math.min(caixa.y1, y1); caixa.x2 = Math.max(caixa.x2, x2); caixa.y2 = Math.max(caixa.y2, y2); };
  const por = (t: Texto, x: number, y: number, fill: string) => { partes.push(`<path fill="${fill}" transform="translate(${n2(x)} ${n2(y)})" d="${t.d}"/>`); cresce(x + t.caixa.x1, y + t.caixa.y1, x + t.caixa.x2, y + t.caixa.y2); };

  if (l.arranjo === 'selo') {
    // o nome dá a volta por cima e o slogan (ou dois pontos) por baixo
    const R = 100, fino = `<circle r="${R}" fill="none" stroke="${cor}" stroke-width="3.5"/><circle r="64" fill="none" stroke="${cor}" stroke-width="1.6"/>`;
    const curva = (f: Font, texto: string, corpo: number, espaco: number, embaixo: boolean, maximo: number, fill: string) => {
      const larg = (c: number) => [...texto].reduce((s, ch) => s + f.getAdvanceWidth(ch, c) + espaco * c, 0) - espaco * c;
      const raioBase = (c: number) => (embaixo ? 82 + c * 0.35 : 82 - c * 0.35);
      while (larg(corpo) / raioBase(corpo) > maximo && corpo > 7) corpo -= 0.5;
      const raio = raioBase(corpo); let a = -larg(corpo) / raio / 2;
      for (const ch of texto) {
        const w = f.getAdvanceWidth(ch, corpo), meio = a + w / 2 / raio, d = f.getPath(ch, -w / 2, 0, corpo).toPathData(2), g = (meio * 180) / Math.PI;
        if (d) partes.push(`<path fill="${fill}" transform="${embaixo ? `rotate(${n2(-g)}) translate(0 ${n2(raio)})` : `rotate(${n2(g)}) translate(0 ${n2(-raio)})`}" d="${d}"/>`);
        a += (w + espaco * corpo) / raio;
      }
    };
    partes.push(fino);
    curva(r.fonte, l.nome.toUpperCase(), 23, 0.08, false, 3.6, cor);
    if (l.slogan && l.slogan.length <= 34) curva(r.apoio, l.slogan.toUpperCase(), 11.5, 0.12, true, 2.1, cinza);
    else partes.push(`<g fill="${cor2}"><circle cx="0" cy="82" r="3.6"/><circle cx="-13" cy="80.6" r="2"/><circle cx="13" cy="80.6" r="2"/></g>`);
    partes.push(l.marca === 'monograma' ? `<g transform="translate(-40 -40) scale(.8)">${simbolo()}</g>` : icone(88, 0, 0, cor));
    cresce(-102, -102, 102, 102);
  } else {
    const lado = l.arranjo === 'lado', soNome = l.arranjo === 'nome', linhas = linhasDoNome(nome, soNome ? 22 : lado ? 15 : 20);
    let corpo = linhas.length > 1 ? 46 : 60;
    const maior = Math.max(...linhas.map(t => { const c = escrever(r.fonte, t, corpo, def.espaco).caixa; return c.x2 - c.x1; }));
    if (maior > 470) corpo *= 470 / maior;
    const textos = linhas.map(t => escrever(r.fonte, t, corpo, def.espaco)), larguras = textos.map(t => t.caixa.x2 - t.caixa.x1), largNome = Math.max(...larguras);
    const altas = -r.fonte.getPath('H', 0, 0, corpo).getBoundingBox().y1, passo = corpo * 1.04;
    let slogan: Texto | null = null, corpoS = 0;
    if (l.slogan) {
      corpoS = corpo * 0.34; slogan = escrever(r.apoio, l.slogan, corpoS, 0.02);
      const larg = slogan.caixa.x2 - slogan.caixa.x1, teto = Math.max(largNome, 190);
      if (larg > teto) { corpoS = Math.max(9, corpoS * teto / larg); slogan = escrever(r.apoio, l.slogan, corpoS, 0.02); }
    }
    const bloco = altas + (linhas.length - 1) * passo + (slogan ? corpoS * 1.95 : 0);
    const x0 = lado ? 126 : 0, topo = lado ? 50 - bloco / 2 : soNome ? 0 : 126;
    const centro = !lado && !soNome;
    textos.forEach((t, i) => {
      const x = (centro ? -larguras[i] / 2 : x0) - t.caixa.x1, y = topo + altas + i * passo;
      if (soNome && linhas.length === 1 && /\s/.test(linhas[0])) {
        // duas cores no próprio nome: a primeira palavra em destaque
        const corte = linhas[0].indexOf(' '), a = escrever(r.fonte, linhas[0].slice(0, corte), corpo, def.espaco);
        const avanco = r.fonte.getAdvanceWidth(linhas[0].slice(0, corte + 1), corpo, { letterSpacing: def.espaco } as any);
        por(a, x, y, cor); por(escrever(r.fonte, linhas[0].slice(corte + 1), corpo, def.espaco), x + avanco, y, uma || (contraste(l.cor2, '#ffffff') > 2.6 ? l.cor2 : '#3b4452'));
      } else por(t, x, y, cor);
    });
    if (soNome && !(linhas.length === 1 && /\s/.test(linhas[0]))) {
      const y = topo + altas + (linhas.length - 1) * passo, x = larguras[linhas.length - 1] + corpo * 0.14;
      partes.push(`<circle cx="${n2(x)}" cy="${n2(y - corpo * 0.075)}" r="${n2(corpo * 0.085)}" fill="${cor2}"/>`); cresce(x, y - 5, x + corpo * 0.1, y);
    }
    if (slogan) por(slogan, (centro ? -(slogan.caixa.x2 - slogan.caixa.x1) / 2 : x0) - slogan.caixa.x1, topo + altas + (linhas.length - 1) * passo + corpoS * 1.95, cinza);
    if (!soNome) { partes.unshift(centro ? `<g transform="translate(-50 0)">${simbolo()}</g>` : simbolo()); if (centro) cresce(-50, 0, 50, 100); else cresce(0, 0, 100, 100); }
  }
  const m = 8, w = caixa.x2 - caixa.x1 + m * 2, h = caixa.y2 - caixa.y1 + m * 2, seguro = l.nome.replace(/[<>&"]/g, '');
  return { largura: w, altura: h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n2(caixa.x1 - m)} ${n2(caixa.y1 - m)} ${n2(w)} ${n2(h)}" width="${n2(w * 2)}" height="${n2(h * 2)}" role="img" aria-label="${seguro}">${partes.join('')}</svg>` };
}

export const svgParaUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** PNG com fundo transparente (ou da cor pedida). */
export async function logoEmPng(svg: string, larg: number, alt: number, maior = 2000, fundo = ''): Promise<Blob> {
  const img = new Image(); img.src = svgParaUri(svg); await img.decode();
  const e = maior / Math.max(larg, alt), c = document.createElement('canvas');
  c.width = Math.round(larg * e); c.height = Math.round(alt * e);
  const x = c.getContext('2d')!;
  if (fundo) { x.fillStyle = fundo; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, erro) => c.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui gerar a imagem.'))), 'image/png'));
}
