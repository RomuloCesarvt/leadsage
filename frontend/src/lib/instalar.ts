/** Instalar o LeadSage como aplicativo: o convite do navegador (Android e computador) e o passo a passo de quem não tem convite (iPhone). */
import { useSyncExternalStore } from 'react';

export type Aparelho = 'iphone' | 'android' | 'computador';

export const aparelhoDe = (ua: string, toques = 0): Aparelho =>
  /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && toques > 1) ? 'iphone' : /android/i.test(ua) ? 'android' : 'computador';

/** Navegador de dentro do Instagram, Facebook etc.: não consegue instalar nada. */
export const dentroDeOutroApp = (ua: string): boolean => /instagram|fban|fbav|fb_iab|linkedinapp|tiktok|musical_ly|; wv\)/i.test(ua);

export function passosParaInstalar(aparelho: Aparelho, outroApp: boolean): string[] {
  if (outroApp) return [`Abra este endereço no ${aparelho === 'iphone' ? 'Safari' : 'Chrome'}: dentro de outro aplicativo não dá para instalar.`, 'Entre na sua conta e toque em "Instalar no celular" de novo.'];
  if (aparelho === 'iphone') return [
    'Toque em Compartilhar, o quadrado com a seta para cima. Se não aparecer, toque nos três pontinhos e depois em Compartilhar.',
    'Desça a lista e toque em "Adicionar à Tela de Início".', 'Toque em "Adicionar". O LeadSage aparece junto dos seus aplicativos.'];
  if (aparelho === 'android') return ['Toque nos três pontinhos do navegador.', 'Toque em "Instalar aplicativo" ou "Adicionar à tela inicial".', 'Confirme. O LeadSage aparece junto dos seus aplicativos.'];
  return ['No celular, abra o endereço abaixo no Chrome (Android) ou no Safari (iPhone).', 'Entre na mesma conta, abra o Menu e toque em "Instalar no celular".'];
}

const noNavegador = typeof window !== 'undefined';
export const jaInstalado = (): boolean =>
  noNavegador && (Boolean((navigator as any).standalone) || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
    || Boolean((window as any).Capacitor?.isNativePlatform?.()));

// o convite do navegador chega uma vez só, antes de qualquer tela montar: por isso é guardado aqui, no carregamento
let convite: any = null, instalado = jaInstalado();
const ouvintes = new Set<() => void>();
const avisar = () => { estado = { temConvite: !!convite, instalado }; ouvintes.forEach(f => f()); };
let estado = { temConvite: false, instalado };
if (noNavegador) {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; avisar(); });
  window.addEventListener('appinstalled', () => { convite = null; instalado = true; avisar(); });
}

export const useInstalacao = () => useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado, () => estado);

/** Abre a janela de instalação do próprio aparelho. false: não há convite, mostre o passo a passo. */
export async function pedirInstalacao(): Promise<boolean> {
  if (!convite) return false;
  const c = convite;
  convite = null;                       // o navegador só aceita usar cada convite uma vez
  try { await c.prompt(); await c.userChoice; } catch { avisar(); return false; }
  avisar();
  return true;
}
