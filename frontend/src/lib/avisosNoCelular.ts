/**
 * Avisos no celular (Web Push): chegam com o LeadSage fechado. O aparelho pede um endereço ao serviço de avisos do navegador e o entrega
 * ao servidor, que manda o aviso quando um lead responde, pede uma pessoa ou abre a prévia (backend/app/avisos_push.py).
 * No iPhone só existe com o LeadSage instalado na Tela de Início (regra da Apple).
 */
import { useSyncExternalStore } from 'react';
import { api } from '../services/api';
import { aparelhoDe, jaInstalado } from './instalar';
import { gravarModoLocal } from './modoDaConta';

export type Situacao = 'carregando' | 'ligado' | 'desligado' | 'bloqueado' | 'instalar' | 'indisponivel';

const CHAVE = 'leadsage_avisos_celular';     // 'sim' quando a pessoa ligou neste aparelho
const lembrar = (v: boolean) => { try { if (v) localStorage.setItem(CHAVE, 'sim'); else localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ } };
const quer = () => { try { return localStorage.getItem(CHAVE) === 'sim'; } catch { return false; } };

export const bytesDaChave = (b64: string): Uint8Array<ArrayBuffer> => {
  const cru = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(cru.length);
  for (let i = 0; i < cru.length; i++) out[i] = cru.charCodeAt(i);
  return out;
};

export const mesmaChave = (atual: ArrayBuffer | null | undefined, chave: Uint8Array): boolean => {
  const a = atual ? new Uint8Array(atual) : null;
  return !!a && a.length === chave.length && a.every((b, i) => b === chave[i]);
};

export function situacaoInicial(tem: { sw: boolean; push: boolean; permissao: string; iphone: boolean; instalado: boolean }): Situacao {
  if (tem.iphone && !tem.instalado) return 'instalar';
  if (!tem.sw || !tem.push) return 'indisponivel';
  return tem.permissao === 'denied' ? 'bloqueado' : 'desligado';
}

const daqui = (): Situacao => typeof window === 'undefined' ? 'indisponivel' : situacaoInicial({
  sw: 'serviceWorker' in navigator, push: 'PushManager' in window && typeof Notification !== 'undefined',
  permissao: typeof Notification === 'undefined' ? '' : Notification.permission,
  iphone: aparelhoDe(navigator.userAgent, navigator.maxTouchPoints) === 'iphone', instalado: jaInstalado(),
});

let estado: Situacao = 'carregando';
const ouvintes = new Set<() => void>();
const publicar = (s: Situacao) => { if (s !== estado) { estado = s; ouvintes.forEach(f => f()); } };
export const avisosDoCelularLigados = () => estado === 'ligado';
export const useAvisosDoCelular = (): Situacao => useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado, () => estado);

/** O service worker pronto; sem ele em 8 s (desenvolvimento, navegação privada) desiste em vez de travar o botão. */
const trabalhador = (): Promise<ServiceWorkerRegistration> => Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_, nao) => setTimeout(() => nao(new Error('O aplicativo ainda não terminou de carregar neste navegador. Atualize a página e tente de novo.')), 8000)),
]);

const dados = (s: PushSubscription) => { const j = s.toJSON(); return { endpoint: s.endpoint, p256dh: j.keys?.p256dh || '', auth: j.keys?.auth || '' }; };

async function inscrever(): Promise<PushSubscription> {
  const reg = await trabalhador();
  const texto = await api.celularChave();
  if (!texto) throw new Error('Os avisos no celular ainda não estão ligados no servidor.');
  const chave = bytesDaChave(texto);
  let s = await reg.pushManager.getSubscription();
  if (s && !mesmaChave(s.options?.applicationServerKey, chave)) { await s.unsubscribe(); s = null; }   // a chave do servidor mudou
  s = s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
  await api.celular('', dados(s));
  return s;
}

/** Ao abrir o app já logado: confere se este aparelho continua ligado e renova o cadastro (o navegador troca o endereço de tempos em tempos). */
export async function conferirAvisosDoCelular(): Promise<void> {
  const s = daqui();
  if (s !== 'desligado' || !quer() || Notification.permission !== 'granted') { publicar(s); return; }
  try { await inscrever(); publicar('ligado'); } catch { publicar('desligado'); }
}

export async function ligarAvisosDoCelular(): Promise<void> {
  const permissao = await Notification.requestPermission();     // primeiro de tudo: o iPhone só aceita o pedido logo depois do toque
  if (permissao !== 'granted') { publicar(daqui()); throw new Error(permissao === 'denied' ? 'O navegador bloqueou os avisos.' : 'Você precisa tocar em "Permitir" para receber os avisos.'); }
  const s = await inscrever();
  lembrar(true);
  publicar('ligado');
  await api.celular('/teste', dados(s));
}

/** Nunca levanta erro nem demora: roda também ao sair da conta. */
export async function desligarAvisosDoCelular(): Promise<void> {
  const estava = quer();
  lembrar(false);
  if (estado === 'ligado') publicar(daqui());
  if (!estava || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const tirar = async () => {
    const s = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
    if (!s) return;
    await s.unsubscribe();                                       // já basta para o aparelho não receber mais nada
    await api.celular('/desligar', { endpoint: s.endpoint });
  };
  await Promise.race([tirar().catch(() => undefined), new Promise(ok => setTimeout(ok, 3000))]);
}

/** ?modo= no endereço (toque num aviso do outro modo): abre no espaço certo. O perfil confere depois se a conta tem esse modo. */
export function aplicarModoDoEndereco(uid: string): void {
  try {
    const url = new URL(window.location.href);
    const modo = url.searchParams.get('modo');
    if (modo !== 'empresa' && modo !== 'agencia') return;
    gravarModoLocal(uid, modo);
    url.searchParams.delete('modo');
    window.history.replaceState(null, '', url);                  // F5 depois de trocar de modo não pode voltar para este
  } catch { /* sem endereço legível */ }
}
