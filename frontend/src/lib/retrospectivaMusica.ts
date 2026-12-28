/** A música da retrospectiva: uma gravação de licença livre (CC BY 4.0, exige o crédito que aparece no menu) ou um arquivo que a pessoa escolhe e que fica só no aparelho dela. */
import danceTheNightAway from '../assets/dance-the-night-away.mp3';

export type Som = { tocar: () => void; pausar: () => void; fechar: () => void };
export const FAIXA = {
  nome: 'Dance the Night Away', artista: 'JMHBM (Beat Mekanik)', pagina: 'https://freemusicarchive.org/music/beat-mekanik/single/dance-the-night-away',
  licenca: 'https://creativecommons.org/licenses/by/4.0/', inicio: 8.16,      // os 4 primeiros compassos são quase parados
};

function tocador(url: string, inicio: number, falhou: () => void, soltar?: () => void): Som {
  const a = new Audio(); let quer = false;
  a.preload = 'auto'; a.loop = true; a.volume = 0.75; a.onerror = falhou;
  if (inicio) a.addEventListener('loadedmetadata', () => { a.currentTime = inicio; }, { once: true });
  a.src = url;
  // alguns celulares só liberam som depois de um toque: tenta de novo no primeiro
  const noToque = () => { if (quer && a.paused) tentar(); };
  const tentar = () => { a.play().catch(e => { if (e?.name === 'NotSupportedError') falhou(); }); };
  document.addEventListener('pointerup', noToque);
  return {
    tocar() { quer = true; tentar(); },
    pausar() { quer = false; a.pause(); },
    fechar() { quer = false; document.removeEventListener('pointerup', noToque); a.onerror = null; a.pause(); a.removeAttribute('src'); a.load(); soltar?.(); },
  };
}
export const tocarFaixa = (): Som => tocador(danceTheNightAway, FAIXA.inicio, () => undefined);
export function tocarArquivo(arquivo: Blob, falhou: () => void): Som {
  const url = URL.createObjectURL(arquivo);
  return tocador(url, 0, falhou, () => URL.revokeObjectURL(url));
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
