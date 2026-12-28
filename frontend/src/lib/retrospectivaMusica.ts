/** A música da retrospectiva: uma trilha dançante própria, tocada em código, ou um arquivo que a pessoa escolhe e que fica só no aparelho dela. */
export type Som = { tocar: () => void; pausar: () => void; fechar: () => void };
export const BPM = 124;
const S = 60 / BPM / 4;                                     // uma semicolcheia
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
// dó, sol, lá menor, fá: um compasso cada
const BAIXO = [36, 31, 33, 29], ACORDES = [[60, 64, 67, 72], [59, 62, 67, 71], [60, 64, 69, 72], [57, 60, 65, 69]];
const MELODIA = [
  [76, 0, 0, 79, 0, 0, 76, 0, 74, 0, 72, 0, 74, 0, 0, 0], [74, 0, 0, 79, 0, 0, 74, 0, 71, 0, 74, 0, 67, 0, 0, 0],
  [72, 0, 0, 76, 0, 0, 81, 0, 79, 0, 76, 0, 72, 0, 0, 0], [77, 0, 0, 76, 0, 0, 72, 0, 74, 0, 72, 0, 69, 0, 71, 0],
];

/** Monta a mesa de som e devolve quem toca a semicolcheia `n` no instante `em`. Serve ao vivo e em gravação (teste). */
export function mesa(a: BaseAudioContext, destino: AudioNode) {
  const limite = a.createDynamicsCompressor(), corpo = a.createGain(), eco = a.createDelay(1), volta = a.createGain();
  limite.threshold.value = -10; limite.ratio.value = 8; limite.connect(destino);
  corpo.connect(limite);                                    // tudo menos a batida: abaixa a cada bumbo, é o que faz "bombar"
  eco.delayTime.value = S * 3; volta.gain.value = 0.28; eco.connect(volta); volta.connect(eco); volta.connect(corpo);
  const chiado = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate), d = chiado.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  const nota = (f: number, em: number, dur: number, vol: number, tipo: OscillatorType, corte: number, comEco = false) => {
    const o = a.createOscillator(), g = a.createGain(), q = a.createBiquadFilter();
    o.type = tipo; o.frequency.value = f; q.type = 'lowpass'; q.Q.value = 2;
    q.frequency.setValueAtTime(corte, em); q.frequency.exponentialRampToValueAtTime(Math.max(180, corte * 0.3), em + dur);
    g.gain.setValueAtTime(0.0001, em); g.gain.linearRampToValueAtTime(vol, em + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, em + dur);
    o.connect(q); q.connect(g); g.connect(corpo); if (comEco) g.connect(eco);
    o.start(em); o.stop(em + dur + 0.02);
  };
  const ruido = (em: number, dur: number, vol: number, tipo: BiquadFilterType, f: number) => {
    const b = a.createBufferSource(), g = a.createGain(), q = a.createBiquadFilter();
    b.buffer = chiado; q.type = tipo; q.frequency.value = f; q.Q.value = 0.8;
    g.gain.setValueAtTime(vol, em); g.gain.exponentialRampToValueAtTime(0.0001, em + dur);
    b.connect(q); q.connect(g); g.connect(limite); b.start(em); b.stop(em + dur + 0.02);
  };
  const bumbo = (em: number) => {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(165, em); o.frequency.exponentialRampToValueAtTime(48, em + 0.09);
    g.gain.setValueAtTime(0.85, em); g.gain.exponentialRampToValueAtTime(0.0001, em + 0.3);
    o.connect(g); g.connect(limite); o.start(em); o.stop(em + 0.32);
    corpo.gain.setValueAtTime(0.35, em); corpo.gain.linearRampToValueAtTime(1, em + S * 3);
  };

  return (n: number, em: number) => {
    const s = n % 16, comp = Math.floor(n / 16), c = comp % 4, parte = Math.floor(comp / 4) % 4;      // 4 partes de 4 compassos; a terceira respira
    const respiro = parte === 2, virada = comp % 4 === 3 && s >= 12;
    if (s % 4 === 0 && !respiro) bumbo(em);
    if (s === 4 || s === 12) { ruido(em, 0.16, 0.34, 'bandpass', 1700); ruido(em + 0.012, 0.1, 0.2, 'bandpass', 2300); }
    if (s % 4 === 2) ruido(em, 0.09, 0.2, 'highpass', 7500); else if (!respiro) ruido(em, 0.03, 0.07, 'highpass', 9000);
    if (virada) ruido(em, 0.08, 0.1 + (s - 12) * 0.06, 'bandpass', 1200);
    if (s % 4 === 2 || s === 7 || s === 15) nota(hz(BAIXO[c] + (s === 7 || s === 15 ? 12 : 0)), em, S * 1.7, 0.42, 'sawtooth', 620);
    if ([0, 3, 6, 10, 13].includes(s)) ACORDES[c].forEach(m => nota(hz(m), em, S * 2.2, 0.075, 'sawtooth', respiro ? 1500 : 2800));
    const m = parte ? MELODIA[c][s] : 0;
    if (m) { nota(hz(m), em, S * 2.8, 0.17, 'square', 3400, true); nota(hz(m + 12), em, S * 1.6, 0.05, 'triangle', 6000, true); }
  };
}

/** A trilha do LeadSage. null quando o aparelho não tem som. */
export function criarTrilha(): Som | null {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  const a: AudioContext = new Ctx(), saida = a.createGain();
  saida.gain.value = 0; saida.connect(a.destination);
  const bate = mesa(a, saida);
  let n = 0, prox = 0, relogio = 0;
  const agenda = () => { while (prox < a.currentTime + 0.35) { bate(n++, prox); prox += S; } };
  const volume = (v: number) => { saida.gain.cancelScheduledValues(a.currentTime); saida.gain.setTargetAtTime(v, a.currentTime, 0.12); };
  const parar = () => { window.clearInterval(relogio); relogio = 0; volume(0); };
  return {
    tocar() { a.resume().catch(() => undefined); if (!relogio) { prox = Math.max(prox, a.currentTime + 0.05); relogio = window.setInterval(agenda, 100); agenda(); } volume(0.55); },
    pausar: parar,
    fechar() { parar(); setTimeout(() => a.close().catch(() => undefined), 500); },
  };
}

export function tocarArquivo(arquivo: Blob, falhou: () => void): Som {
  const url = URL.createObjectURL(arquivo), a = new Audio(url);
  a.loop = true; a.volume = 0.75; a.onerror = falhou;
  return {
    tocar() { a.play().catch(e => { if (e?.name === 'NotSupportedError') falhou(); }); },
    pausar() { a.pause(); },
    fechar() { a.onerror = null; a.pause(); a.removeAttribute('src'); URL.revokeObjectURL(url); },
  };
}

// a música escolhida fica no IndexedDB deste aparelho; nunca vai para o servidor
const banco = <T,>(modo: IDBTransactionMode, usar: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, erro) => {
  const p = indexedDB.open('leadsage_retro', 1);
  p.onupgradeneeded = () => p.result.createObjectStore('musica');
  p.onerror = () => erro(p.error);
  p.onsuccess = () => {
    const q = usar(p.result.transaction('musica', modo).objectStore('musica'));
    q.onsuccess = () => { ok(q.result); p.result.close(); };
    q.onerror = () => { erro(q.error); p.result.close(); };
  };
});
export const lerMusica = (): Promise<File | null> => banco('readonly', s => s.get('minha')).then(f => (f as File) || null).catch(() => null);
export const guardarMusica = (f: File) => banco('readwrite', s => s.put(f, 'minha')).then(() => true).catch(() => false);
