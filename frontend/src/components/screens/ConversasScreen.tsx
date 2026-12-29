/**
 * Conversas: a caixa de entrada de tudo que o usuário conversa, com filtro por canal.
 */
import React, { useState } from 'react';
import { Lock, MessagesSquare } from 'lucide-react';
import { CaixaDeEntrada } from '../CaixaDeEntrada';
import { ChatWhatsApp } from '../ChatWhatsApp';
import { useApp } from '../../context/AppContext';

export const ConversasScreen: React.FC = () => {
  const { setViewState } = useApp() as any;
  const [bloqueado, setBloqueado] = useState('');
  const [aba, setAba] = useState<'whatsapp' | 'canais'>('whatsapp');

  if (bloqueado) {
    return (
      <div className="flex-1 overflow-y-auto max-w-2xl mx-auto w-full px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm text-center mt-8">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7 text-blue-600" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Conversas</h2>
          <p className="text-slate-500 mb-6">{bloqueado}</p>
          <button onClick={() => setViewState('subscription')} className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl">
            Ver planos
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full bg-white">
      <div className="shrink-0 px-3 md:px-4 h-12 flex items-center justify-between gap-3 border-b border-slate-200">
        <h1 className="text-base font-bold text-slate-800 flex items-center gap-2 md:invisible">
          <MessagesSquare className="w-5 h-5 text-blue-600" /> Conversas
        </h1>
        <div className="flex gap-1" role="tablist" aria-label="Origem das conversas">
          {([['whatsapp', 'WhatsApp'], ['canais', 'Todos os canais']] as const).map(([id, rotulo]) => (
            <button key={id} role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
              className={`px-3 py-1.5 rounded-lg text-sm font-bold ${aba === id ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100'}`}>
              {rotulo}
            </button>
          ))}
        </div>
      </div>
      {aba === 'whatsapp'
        ? <ChatWhatsApp irConectar={() => setViewState('robo')} />
        : <CaixaDeEntrada onBloqueio={setBloqueado} irConfigurar={() => setViewState('robo')} />}
    </div>
  );
};
