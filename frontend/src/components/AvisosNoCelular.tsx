import React, { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { desligarAvisosDoCelular, ligarAvisosDoCelular, useAvisosDoCelular } from '../lib/avisosNoCelular';
import { useCelular } from '../lib/useCelular';
import { PassoAPasso } from './InstalarApp';

const ADIADO = 'leadsage_avisos_celular_depois';
const DESCANSO_MS = 14 * 24 * 3600 * 1000;

/** `convite`: no painel, só no celular, até ligar ou adiar. `ajuste`: na tela de Avisos, sempre, com ligar e desligar. */
export const AvisosNoCelular: React.FC<{ tipo: 'convite' | 'ajuste' }> = ({ tipo }) => {
  const situacao = useAvisosDoCelular();
  const celular = useCelular();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [passos, setPassos] = useState(false);
  const [pronto, setPronto] = useState(false);
  const [depois, setDepois] = useState(() => { try { return Date.now() - Number(localStorage.getItem(ADIADO) || 0) < DESCANSO_MS; } catch { return false; } });
  if (situacao === 'carregando') return null;
  if (tipo === 'convite' && !pronto && (!celular || depois || situacao !== 'desligado')) return null;

  const fazer = async (acao: () => Promise<void>, deu?: () => void) => {
    setOcupado(true); setErro('');
    try { await acao(); deu?.(); } catch (e: any) { setErro(e?.message || 'Não deu certo agora. Tente de novo.'); } finally { setOcupado(false); }
  };
  const adiar = () => { try { localStorage.setItem(ADIADO, String(Date.now())); } catch { /* volta na próxima */ } setPronto(false); setDepois(true); };

  const aparelho = celular ? 'neste celular' : 'neste computador';
  const texto = {
    ligado: `Você recebe um aviso ${aparelho} quando um lead responde, pede uma pessoa ou abre a prévia, mesmo com o LeadSage fechado.`,
    desligado: 'Quando um lead responder, pedir uma pessoa ou abrir a prévia, o aviso chega mesmo com o LeadSage fechado.',
    bloqueado: 'Os avisos do LeadSage estão bloqueados neste navegador. Abra as configurações do site (o ícone ao lado do endereço), permita as notificações e atualize a página.',
    instalar: 'No iPhone, os avisos só funcionam com o LeadSage instalado. Instale na Tela de Início, abra por lá e volte aqui para ligar.',
    indisponivel: 'Este navegador não recebe avisos com o app fechado. No celular, use o Chrome (Android) ou o LeadSage instalado (iPhone).',
  }[situacao];

  return (
    <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 flex items-start gap-3" data-testid={`avisos-celular-${tipo}`}>
      <span className="w-11 h-11 shrink-0 rounded-xl bg-blue-600 text-white grid place-items-center"><BellRing className="w-5 h-5" /></span>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-slate-900 leading-tight">{situacao === 'ligado' ? `Avisos ligados ${aparelho}` : 'Saiba na hora quando um lead responder'}</p>
        <p className="mt-1 text-sm leading-snug text-slate-600">{texto}</p>
        {erro && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{erro}</p>}
        {pronto && !erro && <p role="status" className="mt-2 text-sm font-semibold text-emerald-700">Mandamos um aviso de teste. Se ele não apareceu, confira se o aparelho está no modo silencioso ou de foco.</p>}
        {situacao === 'desligado' && (
          <button type="button" disabled={ocupado} onClick={() => fazer(ligarAvisosDoCelular, () => setPronto(true))}
            className="mt-3 min-h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold">{ocupado ? 'Ligando…' : 'Ligar avisos'}</button>
        )}
        {situacao === 'instalar' && (
          <button type="button" onClick={() => setPassos(true)} className="mt-3 min-h-11 px-4 rounded-xl bg-blue-600 text-white text-sm font-bold">Como instalar</button>
        )}
        {situacao === 'ligado' && tipo === 'ajuste' && (
          <button type="button" disabled={ocupado} onClick={() => { setPronto(false); void fazer(desligarAvisosDoCelular); }}
            className="mt-3 min-h-11 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-bold disabled:opacity-60">Desligar {aparelho}</button>
        )}
      </div>
      {passos && <PassoAPasso fechar={() => setPassos(false)} />}
      {tipo === 'convite' && <button type="button" onClick={adiar} aria-label={pronto ? 'Fechar' : 'Agora não'} className="-mt-2 -mr-2 min-w-11 min-h-11 grid place-items-center text-slate-500"><X className="w-5 h-5" /></button>}
    </div>
  );
};
