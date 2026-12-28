/**
 * Pergunta ao servidor de tempos em tempos, mas só com a aba à vista e alguém mexendo nela.
 *
 * O Firestore cobra por documento lido; uma tela esquecida em segundo plano
 * consultando a cada 10 s gastava a cota do dia inteiro sem ninguém olhar.
 * Uma aba à vista num monitor parado (ninguém mexe há minutos) também não conta:
 * cada consulta é uma função na Vercel, e a conta gratuita foi pausada por CPU.
 * Ao voltar para a aba, ou ao mexer de novo depois de parado, atualiza na hora.
 */

/** Sem mouse, teclado, toque ou rolagem por este tempo, a tela para de perguntar ao servidor. */
export const PARADO_MS = 5 * 60_000;

let ultimaAtividade = Date.now();
const aoRetomar = new Set<() => void>();
let ouvindo = false;

function registrarAtividade() {
  const estavaParado = Date.now() - ultimaAtividade > PARADO_MS;
  ultimaAtividade = Date.now();
  if (estavaParado) aoRetomar.forEach(fn => fn());
}

function ouvirAtividade() {
  if (ouvindo || typeof window === 'undefined') return;
  ouvindo = true;
  const opcoes = { passive: true, capture: true } as AddEventListenerOptions;
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus']) {
    window.addEventListener(ev, registrarAtividade, opcoes);
  }
}

/** Alguém mexeu na tela nos últimos minutos? (para testes e para quem quiser a mesma regra) */
export function usuarioAtivo(agora = Date.now()): boolean {
  return agora - ultimaAtividade <= PARADO_MS;
}

export function sondar(fn: () => void, intervaloMs: number): () => void {
  ouvirAtividade();
  const visivel = () => typeof document === 'undefined' || document.visibilityState === 'visible';
  const id = setInterval(() => { if (visivel() && usuarioAtivo()) fn(); }, intervaloMs);
  const aoVoltar = () => { if (visivel()) { ultimaAtividade = Date.now(); fn(); } };
  const retomou = () => { if (visivel()) fn(); };
  document.addEventListener('visibilitychange', aoVoltar);
  aoRetomar.add(retomou);
  return () => {
    clearInterval(id);
    document.removeEventListener('visibilitychange', aoVoltar);
    aoRetomar.delete(retomou);
  };
}
