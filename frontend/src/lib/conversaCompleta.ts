/**
 * A conversa inteira numa linha do tempo só: o que o WhatsApp entregou + o que o LeadSage guardou, sem repetir.
 * (Mesma regra de backend/app/thread_whatsapp.py.) O WhatsApp pode ainda não ter trazido uma fala, ou trazer só o seu lado
 * depois de reconectar; mostrar apenas uma das fontes fazia a mensagem do cliente sumir.
 */
import type { MensagemWhats } from './conectorLocal';
import type { RoboMensagem } from '../types';

export type Fala = MensagemWhats & { autor?: 'robo'; falhou?: string; iguaisAntes?: number };

const TOLERANCIA_S = 15 * 60;
const COLADAS_S = 120;
const norm = (t: string) => (t || '').replace(/\s+/g, ' ').trim().toLowerCase();
const segundos = (iso?: string) => Math.floor((Date.parse(iso || '') || 0) / 1000);

/** O mesmo número com ou sem 55 e com ou sem o 9 da frente (o WhatsApp guarda muitos números sem o 9). */
export const chaveDoTelefone = (t: string): string => {
  let d = (t || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length === 11 && d[2] === '9') d = d.slice(0, 2) + d.slice(3);
  return d;
};

export function juntarFalas(whats: MensagemWhats[], guardadas: (RoboMensagem & { meta_id?: string })[]): Fala[] {
  const usadas = new Set<number>();
  const g = guardadas.map(m => ({ ...m, n: norm(m.texto), t: segundos(m.em), minha: m.de !== 'contato' }));
  const saida: Fala[] = whats.filter(w => w.texto || w.miniatura).map(w => {
    const n = norm(w.texto);
    let i = w.id ? g.findIndex((x, k) => !usadas.has(k) && x.meta_id === w.id) : -1;
    if (i < 0) {
      let melhor = TOLERANCIA_S + 1;
      g.forEach((x, k) => {
        const dist = x.t && w.quando ? Math.abs(x.t - w.quando) : 0;
        if (!usadas.has(k) && x.minha === w.minha && x.n === n && dist < melhor) { melhor = dist; i = k; }
      });
    }
    if (i < 0) return w;
    usadas.add(i);
    return g[i].de === 'robo' ? { ...w, autor: 'robo' as const } : w;
  });
  g.forEach((x, k) => {
    if (usadas.has(k) || !x.n) return;
    // o robô manda uma resposta longa em pedaços (ou o contrário): se o WhatsApp já mostra a mesma fala, não repete
    const jaEsta = saida.some(w => {
      if (w.minha !== x.minha) return false;
      const dist = x.t && w.quando ? Math.abs(x.t - w.quando) : 0, n = norm(w.texto);
      return (n === x.n && dist <= COLADAS_S) || (x.minha && dist <= TOLERANCIA_S && n.length >= 15 && x.n.length >= 15 && (x.n.includes(n) || n.includes(x.n)));
    });
    if (jaEsta) return;
    saida.push({
      id: x.meta_id || `g${k}-${x.t}`, texto: x.texto, minha: x.minha, quando: x.t, tipo: 'text', midia: false, status: x.entrega === 'falhou' ? 0 : 2,
      ...(x.de === 'robo' ? { autor: 'robo' as const } : {}), ...(x.entrega === 'falhou' ? { falhou: x.erro || 'o WhatsApp não confirmou o envio' } : {}),
    });
  });
  return saida.map((m, i) => ({ m, i })).sort((a, b) => a.m.quando - b.m.quando || a.i - b.i).map(x => x.m);
}

/** O que você acabou de mandar aparece na hora e some da espera quando o WhatsApp devolve a mesma fala. */
export const iguais = (lista: Fala[], texto: string) => lista.filter(m => m.minha && norm(m.texto) === norm(texto)).length;
/** Conta quantas iguais já havia antes do envio, em vez de comparar horários: o relógio do computador pode estar errado. */
export const aindaEsperando = (pendentes: Fala[], lista: Fala[], agora = Date.now() / 1000): Fala[] =>
  pendentes.filter(p => agora - p.quando < 180 && iguais(lista, p.texto) <= (p.iguaisAntes || 0));
