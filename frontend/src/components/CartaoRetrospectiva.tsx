import React, { Suspense, lazy, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { anoDaRetrospectiva } from '../lib/retrospectiva';

const Retrospectiva = lazy(() => import('./Retrospectiva'));

/** O convite no painel: uma etiqueta discreta com uma luz piscando. Aparece em dezembro e janeiro, todo ano; nada é calculado até a pessoa tocar. */
export const CartaoRetrospectiva: React.FC<{ hoje?: Date }> = ({ hoje }) => {
  const [aberta, setAberta] = useState(false);
  const ano = anoDaRetrospectiva(hoje);
  if (!ano) return null;
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} data-testid="abrir-retrospectiva"
        className="retro-convite relative overflow-hidden mb-3 md:mb-5 min-h-11 pl-4 pr-3 rounded-full bg-[#070d1a] text-white text-sm font-bold inline-flex items-center gap-2.5 hover:bg-[#0f1c38] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
        <span aria-hidden="true" className="relative w-2.5 h-2.5 shrink-0"><span className="absolute inset-0 rounded-full bg-amber-400 animate-ping" /><span className="absolute inset-0 rounded-full bg-amber-400" /></span>
        Retrospectiva {ano}
        <ChevronRight className="w-4 h-4 text-[#b6c3dc]" />
      </button>
      {aberta && <Suspense fallback={null}><Retrospectiva ano={ano} fechar={() => setAberta(false)} /></Suspense>}
    </>
  );
};
