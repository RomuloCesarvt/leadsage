/** A arte da retrospectiva com a cara do LeadSage: o mapa, a coruja, as barras com a mais alta em âmbar. Tudo desenhado em código, sem arquivos. */
import { resumo, type Retrospectiva } from './retrospectiva';
import { AMBAR, AMBAR_NO_ESCURO, BICO, CORPO, MARINHO, OLHOS, PUPILAS, RAIO_OLHO, RAIO_PUPILA } from './marca';

// a mesma letra da página de apresentação do LeadSage
export const FONTES = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;700;800&display=swap';
export const SANS = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export type Tema = 'noite' | 'azul' | 'claro';
type Paleta = { nome: string; chao: string; rua: string; quadra: string; agua: string; luz: string; texto: string; suave: string; realce: string; painel: string; barra: string; escuro: boolean };
export const TEMAS: Record<Tema, Paleta> = {
  noite: { nome: 'Noite', chao: '#070d1a', rua: '#13213d', quadra: '#0a1324', agua: '#050a14', luz: '96,150,255', texto: '#ffffff', suave: '#b6c3dc', realce: '#fbbf24', painel: 'rgba(12,21,40,.86)', barra: '#24407a', escuro: true },
  azul: { nome: 'Azul', chao: '#0f2a6b', rua: '#1b3c8c', quadra: '#0d2560', agua: '#0b1f52', luz: '130,176,255', texto: '#ffffff', suave: '#cbd9f7', realce: '#fbbf24', painel: 'rgba(9,24,66,.86)', barra: '#3d63bd', escuro: true },
  claro: { nome: 'Claro', chao: '#eef2f8', rua: '#ffffff', quadra: '#e5ebf4', agua: '#d8e2f1', luz: '11,47,107', texto: '#0f172a', suave: '#475569', realce: '#0b2f6b', painel: '#ffffff', barra: '#c3d2ee', escuro: false },
};

const sorte = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/** A cidade vista de cima, à noite: ruas apagadas e as avenidas acesas. `cena` pode ser quebrada: entre uma parada e outra a câmera anda. */
export function pintarMapa(x: CanvasRenderingContext2D, w: number, h: number, cena: number, tema: Tema, t = 0) {
  const p = TEMAS[tema];
  x.fillStyle = p.chao; x.fillRect(0, 0, w, h);
  x.save();
  const e = Math.max(w, h) / 900, raio = 760;
  const cx = cena * 300 + t * 12, cy = 130 * Math.sin(cena * 1.7) + 3 * Math.sin(t * 0.3);
  x.translate(w / 2, h / 2); x.scale(e, e); x.rotate(-0.3); x.translate(-cx, -cy);
  const Q = 104, i0 = Math.floor((cx - raio) / Q), i1 = Math.ceil((cx + raio) / Q), j0 = Math.floor((cy - raio) / Q), j1 = Math.ceil((cy + raio) / Q);
  const vx = (i: number) => i * Q + (sorte(i) - 0.5) * 50, hy = (j: number) => j * Q + (sorte(j + 500) - 0.5) * 50;
  x.fillStyle = p.quadra;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (sorte(i * 31 + j * 17) > 0.7) x.fillRect(vx(i), hy(j), vx(i + 1) - vx(i), hy(j + 1) - hy(j));
  x.lineCap = 'round'; x.lineJoin = 'round';
  const linha = (cor: string, larg: number, caminho: Path2D) => { x.strokeStyle = cor; x.lineWidth = larg; x.stroke(caminho); };
  const ruas = new Path2D(), rio = new Path2D(), avenidas = new Path2D();
  for (let i = i0; i <= i1; i++) { ruas.moveTo(vx(i), cy - raio); ruas.lineTo(vx(i), cy + raio); }
  for (let j = j0; j <= j1; j++) { ruas.moveTo(cx - raio, hy(j)); ruas.lineTo(cx + raio, hy(j)); }
  for (let a = cx - raio; a <= cx + raio; a += 30) { const y = 330 + 90 * Math.sin(a / 260) + 40 * Math.sin(a / 97); if (a === cx - raio) rio.moveTo(a, y); else rio.lineTo(a, y); }
  for (let k = Math.floor((cx - raio) / 640) - 1; k * 640 < cx + raio + 640; k++) { avenidas.moveTo(k * 640 - 420, cy - raio); avenidas.bezierCurveTo(k * 640 - 60, cy - raio + 480, k * 640 + 40, cy + 120, k * 640 + 420, cy + raio); }
  avenidas.moveTo(cx - raio, -190); avenidas.lineTo(cx + raio, -190);
  linha(p.rua, p.escuro ? 3 : 8, ruas); linha(p.agua, 80, rio);
  if (p.escuro) {
    // o clarão de cada avenida: do halo largo e fraco até o fio aceso
    x.globalCompositeOperation = 'lighter';
    for (let c = 16; c > 0; c--) linha(`rgba(${p.luz},${0.012 + 0.03 * (1 - c / 16) ** 2})`, 4 + 120 * (c / 16) ** 1.8, avenidas);
    linha(`rgba(${p.luz},0.5)`, 1.8, avenidas);
    // o trânsito: faróis num sentido, lanternas em âmbar no outro
    for (const [cor, larg, traco, vao, passo] of [['190,215,255', 3.2, 34, 230, -120], ['251,191,36', 2.6, 22, 340, 85]] as const) {
      x.setLineDash([traco, vao]); x.lineDashOffset = t * passo;
      linha(`rgba(${cor},0.22)`, larg * 3.4, avenidas); linha(`rgba(${cor},0.85)`, larg, avenidas);
    }
    x.setLineDash([]);
    x.globalCompositeOperation = 'source-over';
  } else linha(p.rua, 22, avenidas);
  x.restore();
  if (p.escuro) {
    // as bordas apagam, para o texto e os números ficarem na frente
    const v = x.createRadialGradient(w * 0.62, h * 0.42, 0, w * 0.62, h * 0.42, Math.max(w, h) * 0.72);
    v.addColorStop(0, `${p.chao}00`); v.addColorStop(1, `${p.chao}f0`);
    x.fillStyle = v; x.fillRect(0, 0, w, h);
  }
}

/** A coruja da marca. */
function coruja(x: CanvasRenderingContext2D, px: number, py: number, tam: number, corpo: string, olho: string, bico: string) {
  const bola = (cor: string, r: number) => ([a, b]: readonly [number, number]) => { x.fillStyle = cor; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
  x.save(); x.translate(px, py); x.scale(tam / 90, tam / 90); x.translate(-5, -8);
  x.fillStyle = corpo; x.fill(new Path2D(CORPO));
  OLHOS.forEach(bola(olho, RAIO_OLHO)); PUPILAS.forEach(bola(corpo, RAIO_PUPILA));
  x.fillStyle = bico; x.fill(new Path2D(BICO));
  x.restore();
}

/** O card vertical (1080x1920) para Status e Stories: as barras do logo com os números do ano. Nunca leva nome ou telefone de cliente. */
export async function cardDaRetrospectiva(r: Retrospectiva, nome: string, tema: Tema, empresa = false): Promise<Blob> {
  // sem internet para a fonte, segue com a do aparelho
  await Promise.race([Promise.all([500, 700, 800].map(f => document.fonts?.load(`${f} 40px "Plus Jakarta Sans"`))), new Promise(ok => setTimeout(ok, 2500))]).catch(() => undefined);
  const W = 1080, H = 1920, p = TEMAS[tema], tela = document.createElement('canvas');
  tela.width = W; tela.height = H;
  const x = tela.getContext('2d');
  if (!x) throw new Error('Este navegador não conseguiu montar a imagem.');
  pintarMapa(x, W, H, 0.4, tema, 40);

  const txt = (t: string, px: number, y: number, tam: number, o: { c?: string; peso?: number; larg?: number; dir?: boolean } = {}) => {
    x.fillStyle = o.c || p.texto; x.textAlign = o.dir ? 'right' : 'left';
    let s = t; const larg = o.larg || 920;
    for (let f = tam; ; f -= 2) {
      x.font = `${o.peso || 800} ${f}px ${SANS}`;
      try { (x as any).letterSpacing = f > 90 ? `${-f * 0.04}px` : '0px'; } catch { /* navegador antigo */ }
      if (x.measureText(s).width <= larg) break;
      if (f <= tam * 0.72) { while (s.length > 4 && x.measureText(s + '…').width > larg) s = s.slice(0, -1); s = s.trimEnd() + '…'; break; }
    }
    x.fillText(s, px, y);
  };
  coruja(x, 62, 74, 92, p.escuro ? '#ffffff' : MARINHO, p.escuro ? p.chao : '#ffffff', p.escuro ? AMBAR_NO_ESCURO : AMBAR);
  txt('LeadSage', 160, 138, 50); txt(`Meu ano de ${r.ano}`, W - 80, 136, 40, { peso: 700, dir: true, larg: 420 });
  if (nome) txt(nome, 80, 290, 46, { peso: 700, c: p.suave });
  txt(r.titulo.nome, 80, nome ? 380 : 340, 82);

  // as barras crescem como no logo; o número mais importante fica na mais alta, em destaque
  const n = resumo(r, empresa).slice(0, 3).reverse(), base = 1250, vao = 24, larg = n.length ? (W - 160 - vao * (n.length - 1)) / n.length : 0;
  const ALT = [[], [640], [430, 700], [340, 500, 740]][n.length];
  n.forEach((q, i) => {
    const px = 80 + i * (larg + vao), alt = ALT[i], topo = base - alt, alta = i === n.length - 1;
    const fundo = alta ? '#fbbf24' : p.barra;
    const letra = alta || !p.escuro ? '#0f172a' : '#ffffff';
    x.fillStyle = fundo; x.beginPath(); x.roundRect(px, topo, larg, alt, 14); x.fill();
    txt(q.valor, px + 28, topo + 130, alta ? 124 : 96, { c: letra, larg: larg - 56 });
    q.rotulo.split(' ').forEach((pal, k) => txt(pal, px + 28, topo + 190 + k * 42, 34, { c: letra, peso: 700, larg: larg - 56 }));
  });

  const listas = [{ t: 'Ramos que mais procurei', l: r.top_ramos || [] }, { t: 'Cidades', l: r.top_cidades || [] }].filter(q => q.l.length);
  if (listas.length) {
    x.fillStyle = p.painel; x.beginPath(); x.roundRect(80, 1300, W - 160, 430, 14); x.fill();
    const meia = (W - 160 - 72 - (listas.length - 1) * 40) / listas.length;
    listas.forEach((q, i) => {
      const px = 116 + i * (meia + 40);
      txt(q.t, px, 1370, 30, { peso: 700, c: p.suave, larg: meia });
      q.l.slice(0, 4).forEach((it, k) => { const y = 1448 + k * 74; txt(String(k + 1), px, y, 38, { c: k ? p.suave : p.realce }); txt(it.nome, px + 44, y, 38, { peso: 700, larg: meia - 44 }); });
    });
  }
  txt(window.location.host || 'LeadSage', 80, 1830, 34, { peso: 700, c: p.suave });
  return new Promise((ok, erro) => tela.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui gerar a imagem.'))), 'image/png'));
}
