/**
 * Marca do LeadSage: uma coruja, porque Sage quer dizer sábio, com o corpo em forma de pino de mapa, que é onde o produto acha o cliente.
 * O desenho mora em lib/marca.ts. Duas cores cheias, sem contorno fino, para sobreviver a 16 px.
 */
import React from 'react';
import { AMBAR, AMBAR_NO_ESCURO, BICO, CORPO, MARINHO, NOME, OLHOS, PUPILAS, QUADRO, RAIO_OLHO, RAIO_PUPILA } from '../lib/marca';

type Props = {
  /** lado do quadrado, em px */
  size?: number;
  /** no fundo escuro a coruja fica branca */
  fundo?: 'claro' | 'escuro';
  className?: string;
};

const Coruja: React.FC<{ corpo: string; olho: string; pupila: string; bico: string; fechados?: boolean }> = ({ corpo, olho, pupila, bico, fechados }) => (
  <>
    <path d={CORPO} fill={corpo} />
    {fechados
      ? OLHOS.map(([x, y]) => <path key={x} d={`M${x - 11} ${y}q11 9 22 0`} fill="none" stroke={olho} strokeWidth="5" strokeLinecap="round" />)
      : <>{OLHOS.map(([x, y]) => <circle key={x} cx={x} cy={y} r={RAIO_OLHO} fill={olho} />)}{PUPILAS.map(([x, y]) => <circle key={x} cx={x} cy={y} r={RAIO_PUPILA} fill={pupila} />)}</>}
    <path d={BICO} fill={bico} />
  </>
);

export const LogoMark: React.FC<Props> = ({ size = 32, fundo = 'claro', className }) => (
  <svg width={size} height={size} viewBox={QUADRO} className={className} role="img" aria-label="LeadSage">
    {fundo === 'escuro'
      ? <Coruja corpo="#ffffff" olho="#0b1a36" pupila="#ffffff" bico={AMBAR_NO_ESCURO} />
      : <Coruja corpo={MARINHO} olho="#ffffff" pupila={MARINHO} bico={AMBAR} />}
  </svg>
);

/** Símbolo + nome, do jeito que aparece no menu e no login. */
export const Logo: React.FC<Props> = ({ size = 32, fundo = 'claro', className }) => (
  <div className={`flex items-center ${className || ''}`} style={{ gap: size * 0.3 }}>
    <LogoMark size={size} fundo={fundo} />
    <svg height={size * 0.72} width={size * 0.72 * NOME.proporcao} viewBox={NOME.quadro} aria-hidden="true" style={{ marginTop: size * 0.12 }}><path d={NOME.d} fill={fundo === 'escuro' ? '#ffffff' : MARINHO} /></svg>
  </div>
);

/** O mascote do LS é a própria coruja, com contorno branco para aparecer sobre qualquer tela. */
export const MascoteLS: React.FC<{ size?: number; className?: string; piscando?: boolean }> = ({ size = 48, className, piscando = false }) => (
  <svg width={size} height={size} viewBox="1 4 98 98" className={className} role="img" aria-label="Agente LeadSage">
    <path d={CORPO} fill="#ffffff" stroke="#ffffff" strokeWidth="7" strokeLinejoin="round" />
    <Coruja corpo={MARINHO} olho="#ffffff" pupila={MARINHO} bico={AMBAR} fechados={piscando} />
  </svg>
);
