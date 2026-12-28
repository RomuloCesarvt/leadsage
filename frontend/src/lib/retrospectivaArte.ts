/** A arte da retrospectiva: os feixes de luz do fundo, o card 1080x1920 e a trilha. Tudo desenhado e tocado em código, sem arquivos. */
import { resumo, type Retrospectiva } from './retrospectiva';

export const FONTES = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700&family=Outfit:wght@300;500;800&display=swap';
export const SANS = 'Outfit, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, Consolas, monospace';

export type CorDoCard = 'azul' | 'ambar' | 'claro';
type Paleta = { nome: string; amostra: string; fundo: [string, string]; luz: string; texto: string; suave: string; realce: string; escuro: boolean };
export const PALETAS: Record<CorDoCard, Paleta> = {
  azul: { nome: 'Azul', amostra: '#2f7bff', fundo: ['#12367a', '#070d1a'], luz: '92,166,255', texto: '#ffffff', suave: '#b9cbe8', realce: '#fbbf24', escuro: true },
  ambar: { nome: 'Âmbar', amostra: '#f59e0b', fundo: ['#6b3a04', '#120a04'], luz: '255,168,84', texto: '#ffffff', suave: '#f0d9b5', realce: '#ffd469', escuro: true },
  claro: { nome: 'Claro', amostra: '#e3ecff', fundo: ['#ffffff', '#d5e3ff'], luz: '120,170,255', texto: '#0a1222', suave: '#3f5275', realce: '#1d4ed8', escuro: false },
};

/** Fundo + feixes. Feito para uma tela pequena que depois é ampliada: é a ampliação que deixa a luz macia, sem filtro pesado no celular. */
export function pintarLuz(x: CanvasRenderingContext2D, w: number, h: number, t: number, cena: number, cor: CorDoCard = 'azul') {
  const p = PALETAS[cor];
  x.globalCompositeOperation = 'source-over';
  const g = x.createRadialGradient(w * 0.62, h * 0.4, 0, w * 0.62, h * 0.4, Math.max(w, h) * 0.75);
  g.addColorStop(0, p.fundo[0]); g.addColorStop(1, p.fundo[1]);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = p.escuro ? 'lighter' : 'multiply';
  x.lineCap = 'round'; x.lineJoin = 'round';
  const base = Math.min(w, h * 0.9);
  for (let k = 0; k < 4; k++) {
    const f = k * 1.9 + cena * 0.8, forca = [1, 0.5, 0.35, 0.28][k], centro = w * ([0.62, 0.95, 0.12, 0.4][k] + 0.07 * Math.sin(cena * 1.3 + k)), tomba = 0.32 * Math.sin(f * 0.9);
    const passo = h / 60, pts: [number, number][] = [];
    for (let y = -h * 0.1; y <= h * 1.1; y += passo) {
      const v = y / h;
      pts.push([centro + base * (0.17 * Math.sin(v * 3.4 + t * 0.22 + f) + 0.07 * Math.sin(v * 7.1 - t * 0.31 + f * 2) + tomba * (v - 0.5)), y]);
    }
    const brilho = x.createLinearGradient(0, 0, 0, h), pico = 0.5 + 0.28 * Math.sin(t * 0.17 + f);
    brilho.addColorStop(0, `rgba(${p.luz},0.25)`); brilho.addColorStop(Math.min(0.95, Math.max(0.05, pico)), `rgba(${p.luz},1)`); brilho.addColorStop(1, `rgba(${p.luz},0.1)`);
    x.strokeStyle = brilho;
    for (let c = 12; c > 0; c--) {
      x.globalAlpha = forca * (p.escuro ? 0.085 : 0.03);
      x.lineWidth = base * 0.2 * (c / 12) ** 2 + 1.2;
      x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke();
    }
  }
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
}

/** O granulado fino por cima da luz. */
export function grao(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 180;
  const x = c.getContext('2d')!, d = x.createImageData(180, 180);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 26; }
  x.putImageData(d, 0, 0);
  return c;
}

/** O card vertical (1080x1920) para Status e Stories. Só totais, ramos e cidades: nunca o nome ou o telefone de um cliente. */
export async function cardDaRetrospectiva(r: Retrospectiva, nome: string, cor: CorDoCard, empresa = false): Promise<Blob> {
  // sem internet para a fonte, segue com a do aparelho
  await Promise.race([Promise.all([`300 40px Outfit`, `500 40px Outfit`, `800 40px Outfit`, `500 24px "JetBrains Mono"`].map(f => document.fonts?.load(f))), new Promise(ok => setTimeout(ok, 2500))]).catch(() => undefined);
  const W = 1080, H = 1920, p = PALETAS[cor], tela = document.createElement('canvas'), mini = document.createElement('canvas');
  tela.width = W; tela.height = H; mini.width = 270; mini.height = 480;
  const x = tela.getContext('2d'), m = mini.getContext('2d');
  if (!x || !m) throw new Error('Este navegador não conseguiu montar a imagem.');
  pintarLuz(m, 270, 480, 2, 3, cor);
  x.imageSmoothingQuality = 'high'; x.drawImage(mini, 0, 0, W, H);
  // o lado do texto fica mais calmo, para a luz não atrapalhar a leitura
  const v = x.createLinearGradient(0, 0, 0, H), tinta = p.escuro ? '8,14,28' : '255,255,255';
  v.addColorStop(0, `rgba(${tinta},0.1)`); v.addColorStop(0.45, `rgba(${tinta},0.45)`); v.addColorStop(1, `rgba(${tinta},0.62)`);
  x.fillStyle = v; x.fillRect(0, 0, W, H);
  x.fillStyle = x.createPattern(grao(), 'repeat')!; x.globalAlpha = p.escuro ? 0.9 : 0.4; x.fillRect(0, 0, W, H); x.globalAlpha = 1;

  const txt = (t: string, px: number, y: number, tam: number, o: { c?: string; peso?: number; larg?: number; mono?: boolean; meio?: boolean } = {}) => {
    x.fillStyle = o.c || p.texto; x.textAlign = o.meio ? 'center' : 'left';
    let s = o.mono ? t.toUpperCase() : t;
    try { (x as any).letterSpacing = o.mono ? '3px' : tam > 100 ? '-6px' : '0px'; } catch { /* navegador antigo */ }
    for (let f = tam; ; f -= 2) {
      x.font = `${o.peso || 800} ${f}px ${o.mono ? MONO : SANS}`;
      if (x.measureText(s).width <= (o.larg || 920)) break;
      if (f <= tam * 0.8) { while (s.length > 4 && x.measureText(s + '…').width > (o.larg || 920)) s = s.slice(0, -1); s = s.trimEnd() + '…'; break; }
    }
    x.fillText(s, px, y);
    return x.measureText(s).width;
  };
  txt('Retrospectiva LeadSage', W / 2, 130, 30, { mono: true, peso: 500, c: p.suave, meio: true });
  if (p.escuro) { x.shadowColor = `rgba(${p.luz},0.75)`; x.shadowBlur = 50; }
  txt(String(r.ano), W / 2, 470, 420, { meio: true, larg: 960 });
  x.shadowBlur = 0; x.shadowColor = 'transparent';
  if (nome) txt(nome, 80, 610, 64, { peso: 500 });
  txt(r.titulo.nome, 80, nome ? 680 : 620, 50, { c: p.realce });

  const [maior, ...outros] = resumo(r, empresa);
  if (maior) { txt(maior.rotulo, 80, 810, 28, { mono: true, peso: 500, c: p.suave }); txt(maior.valor, 74, 985, 200); }
  outros.forEach((q, i) => {
    const px = 80 + i * 316;
    txt(q.valor, px, 1125, 84, { larg: 290 });
    q.rotulo.split(' ').forEach((pal, k) => txt(pal, px, 1170 + k * 32, 24, { mono: true, peso: 500, c: p.suave, larg: 290 }));
  });
  const listas = [{ t: 'Ramos do ano', l: r.top_ramos || [] }, { t: 'Cidades do ano', l: r.top_cidades || [] }].filter(q => q.l.length);
  listas.forEach((q, i) => {
    const px = 80 + i * 480, larg = listas.length > 1 ? 380 : 860;
    txt(q.t, px, 1330, 26, { mono: true, peso: 500, c: p.suave, larg: 440 });
    q.l.slice(0, 5).forEach((it, k) => { txt(String(k + 1), px, 1392 + k * 60, 34, { c: p.realce }); txt(it.nome, px + 44, 1392 + k * 60, 36, { peso: 500, larg }); });
  });
  txt(window.location.host || 'LeadSage', 80, 1815, 26, { mono: true, peso: 500, c: p.suave });
  return new Promise((ok, erro) => tela.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui gerar a imagem.'))), 'image/png'));
}

/** Trilha calma gerada na hora (acordes, baixo e uma batida leve). Devolve os controles; null quando o aparelho não tem som. */
export function criarTrilha(): { tocar: () => void; pausar: () => void; fechar: () => void } | null {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  const a: AudioContext = new Ctx(), saida = a.createGain(), filtro = a.createBiquadFilter();
  saida.gain.value = 0; filtro.type = 'lowpass'; filtro.frequency.value = 1500;
  filtro.connect(saida); saida.connect(a.destination);
  const nota = (f: number, em: number, dur: number, vol: number, tipo: OscillatorType, ataque: number) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = tipo; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, em); g.gain.linearRampToValueAtTime(vol, em + ataque); g.gain.exponentialRampToValueAtTime(0.0001, em + dur);
    o.connect(g); g.connect(filtro); o.start(em); o.stop(em + dur + 0.05);
    return o;
  };
  const hz = (m: number) => 440 * 2 ** ((m - 69) / 12), TEMPO = 60 / 104;
  const ACORDES = [[57, 60, 64, 71], [53, 57, 60, 67], [48, 55, 64, 67], [55, 59, 62, 69]];
  let passo = 0, prox = 0, relogio = 0;
  const agenda = () => {
    while (prox < a.currentTime + 0.4) {
      const ac = ACORDES[Math.floor(passo / 8) % 4], n = passo % 8;
      if (n === 0) ac.forEach(m => nota(hz(m), prox, TEMPO * 4.4, 0.055, 'triangle', 0.5));
      if (n % 2 === 0) { const b = nota(110, prox, 0.24, 0.32, 'sine', 0.005); b.frequency.exponentialRampToValueAtTime(42, prox + 0.12); }
      if (n === 3 || n === 6) nota(hz(ac[0] - 12), prox, TEMPO * 0.9, 0.16, 'triangle', 0.01);
      nota(hz(ac[(passo * 3) % 4] + 12), prox + TEMPO / 4, 0.4, 0.035, 'sine', 0.01);
      passo++; prox += TEMPO / 2;
    }
  };
  const volume = (v: number) => { saida.gain.cancelScheduledValues(a.currentTime); saida.gain.setTargetAtTime(v, a.currentTime, 0.25); };
  return {
    tocar() { a.resume().catch(() => undefined); if (!relogio) { prox = Math.max(prox, a.currentTime + 0.05); relogio = window.setInterval(agenda, 120); agenda(); } volume(0.5); },
    pausar() { window.clearInterval(relogio); relogio = 0; volume(0); },
    fechar() { window.clearInterval(relogio); relogio = 0; volume(0); setTimeout(() => a.close().catch(() => undefined), 500); },
  };
}
