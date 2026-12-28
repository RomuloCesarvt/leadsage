import React, { Suspense, lazy, useState } from 'react';
import { Play } from 'lucide-react';
import { anoDaRetrospectiva } from '../lib/retrospectiva';

const Retrospectiva = lazy(() => import('./Retrospectiva'));
const ALTURAS = [30, 46, 38, 58, 50, 70, 62, 84, 74, 92, 80, 100];

/** O convite no painel: aparece sozinho em dezembro e janeiro, todo ano. Nada é calculado até a pessoa tocar. */
export const CartaoRetrospectiva: React.FC<{ hoje?: Date }> = ({ hoje }) => {
  const [aberta, setAberta] = useState(false);
  const ano = anoDaRetrospectiva(hoje);
  if (!ano) return null;
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} data-testid="abrir-retrospectiva"
        className="relative w-full mb-3 md:mb-6 overflow-hidden rounded-2xl bg-slate-950 text-white text-left p-5 md:p-6 flex items-center gap-4 hover:bg-slate-900 transition-colors">
        <span aria-hidden="true" className="absolute right-0 bottom-0 h-full w-1/2 hidden sm:flex items-end gap-1 pr-4">
          {ALTURAS.map((h, i) => <span key={i} className={`flex-1 rounded-t ${i === 11 ? 'bg-amber-500' : 'bg-blue-900/60'}`} style={{ height: `${h * 0.7}%` }} />)}
        </span>
        <span className="w-12 h-12 shrink-0 rounded-full bg-amber-400 text-slate-950 grid place-items-center"><Play className="w-5 h-5 fill-current ml-0.5" /></span>
        <span className="relative min-w-0">
          <span className="block text-xl md:text-2xl font-extrabold leading-tight">Sua retrospectiva {ano} chegou</span>
          <span className="block text-sm text-slate-300 mt-0.5">Clientes, conversas e negócios do seu ano. Com música.</span>
        </span>
      </button>
      {aberta && <Suspense fallback={null}><Retrospectiva ano={ano} fechar={() => setAberta(false)} /></Suspense>}
    </>
  );
};
