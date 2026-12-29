import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Smartphone, X } from 'lucide-react';
import { aparelhoDe, dentroDeOutroApp, passosParaInstalar, pedirInstalacao, useInstalacao } from '../lib/instalar';
import { useCelular } from '../lib/useCelular';

const CHAVE = 'leadsage_instalar_depois';
const DESCANSO_MS = 30 * 24 * 3600 * 1000;

export const PassoAPasso: React.FC<{ fechar: () => void }> = ({ fechar }) => {
  const aparelho = aparelhoDe(navigator.userAgent, navigator.maxTouchPoints);
  const outro = dentroDeOutroApp(navigator.userAgent);
  const endereco = window.location.host;
  const botao = useRef<HTMLButtonElement>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    botao.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', tecla);
    return () => { window.removeEventListener('keydown', tecla); antes?.focus?.(); };
  }, [fechar]);
  return createPortal(
    <div className="fixed inset-0 z-[300] bg-slate-900/50 flex items-end sm:items-center justify-center" onClick={fechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="instalar-titulo" onClick={e => e.stopPropagation()} data-testid="instalar-passos"
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl p-5" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <h2 id="instalar-titulo" className="text-xl font-bold text-slate-900">Instalar o LeadSage no celular</h2>
        <ol className="mt-4 space-y-3">
          {passosParaInstalar(aparelho, outro).map((p, i) => (
            <li key={p} className="flex gap-3 text-base leading-snug text-slate-700"><span className="w-7 h-7 shrink-0 rounded-full bg-blue-600 text-white text-sm font-bold grid place-items-center">{i + 1}</span><span className="pt-0.5">{p}</span></li>
          ))}
        </ol>
        {(outro || aparelho === 'computador') && (
          <button type="button" className="mt-4 w-full min-h-11 px-3 rounded-xl border border-slate-300 text-slate-900 font-semibold break-all"
            onClick={() => navigator.clipboard?.writeText(window.location.origin).then(() => setCopiado(true)).catch(() => undefined)}>{copiado ? 'Endereço copiado' : `Copiar ${endereco}`}</button>
        )}
        <button ref={botao} type="button" onClick={fechar} className="mt-4 w-full min-h-12 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold">Entendi</button>
      </div>
    </div>, document.body);
};

/** `menu`: item sempre à mão no menu. `cartao`: convite no painel, só no celular, que some por 30 dias em "Agora não". Instalado, os dois somem. */
export const InstalarApp: React.FC<{ tipo: 'menu' | 'cartao' }> = ({ tipo }) => {
  const { temConvite, instalado } = useInstalacao();
  const celular = useCelular();
  const [passos, setPassos] = useState(false);
  const [depois, setDepois] = useState(() => { try { return Date.now() - Number(localStorage.getItem(CHAVE) || 0) < DESCANSO_MS; } catch { return false; } });
  if (instalado || (tipo === 'cartao' && (!celular || depois))) return null;
  const instalar = async () => { if (!(await pedirInstalacao())) setPassos(true); };
  const adiar = () => { try { localStorage.setItem(CHAVE, String(Date.now())); } catch { /* sem armazenamento: volta na próxima */ } setDepois(true); };
  return (
    <>
      {tipo === 'menu' ? (
        <button type="button" onClick={instalar} data-testid="instalar-menu" className="w-full py-3 md:py-2.5 px-3 rounded-xl flex items-center gap-3 text-sm font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors">
          <Smartphone className="w-5 h-5 text-slate-400" /><span>{!celular && temConvite ? 'Instalar aplicativo' : 'Instalar no celular'}</span>
        </button>
      ) : (
        <div className="mb-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 flex items-center gap-3" data-testid="instalar-cartao">
          <img src="/icon-192.png" alt="" className="w-12 h-12 rounded-xl shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-slate-900 leading-tight">LeadSage no seu celular</p>
            <button type="button" onClick={instalar} className="mt-2 min-h-11 px-4 rounded-xl bg-blue-600 text-white text-sm font-bold">Instalar no celular</button>
          </div>
          <button type="button" onClick={adiar} aria-label="Agora não" className="self-start -mt-2 -mr-2 min-w-11 min-h-11 grid place-items-center text-slate-500"><X className="w-5 h-5" /></button>
        </div>
      )}
      {passos && <PassoAPasso fechar={() => setPassos(false)} />}
    </>
  );
};
