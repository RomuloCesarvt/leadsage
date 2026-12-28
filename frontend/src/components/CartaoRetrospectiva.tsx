import React, { Suspense, lazy, useState } from 'react';
import { anoDaRetrospectiva } from '../lib/retrospectiva';
import { LogoMark } from './Logo';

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
        className="relative w-full mb-3 md:mb-6 overflow-hidden rounded-2xl bg-[#070d1a] text-white text-left p-5 md:p-6 flex items-center gap-4 hover:bg-[#0c1730] transition-colors">
        <span aria-hidden="true" className="absolute right-0 bottom-0 h-full w-1/2 hidden sm:flex items-end gap-1 pr-4">
          {ALTURAS.map((h, i) => <span key={i} className={`flex-1 rounded-t ${i === 11 ? 'bg-amber-500' : 'bg-[#1a2f5c]'}`} style={{ height: `${h * 0.7}%` }} />)}
        </span>
        <span aria-hidden="true" className="shrink-0"><LogoMark size={48} fundo="escuro" /></span>
        <span className="relative min-w-0">
          <span className="block text-xl md:text-2xl font-extrabold leading-tight">Sua retrospectiva {ano} chegou</span>
          <span className="block text-sm text-[#b6c3dc] mt-0.5">Seu ano em números, com música.</span>
        </span>
      </button>
      {aberta && <Suspense fallback={null}><Retrospectiva ano={ano} fechar={() => setAberta(false)} /></Suspense>}
    </>
  );
};
