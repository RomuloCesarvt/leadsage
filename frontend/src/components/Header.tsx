import React from 'react';
import { Menu, Zap, Bell } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { naoLidos, useAvisos } from '../lib/avisos';

export const Header: React.FC<{ toggleSidebar: () => void }> = ({ toggleSidebar }) => {
  const { user, setIsProfileModalOpen, viewState, setViewState } = useApp() as any;
  const pendentes = naoLidos(useAvisos());

  const getPageTitle = () => {
    switch(viewState) {
      case 'dashboard': return 'Visão Geral';
      case 'hero': return 'Nova Busca';
      case 'workspace': return 'Meus Leads';
      case 'pipeline': return 'Pipeline de Vendas';
      case 'conversas': return 'Conversas';
      case 'equipe': return 'Equipe de IA';
      case 'fila': return 'Fila de envio';
      case 'history': return 'Histórico de Buscas';
      case 'ai-outreach': return 'IA de Abordagem';
      case 'proposals': return 'Propostas';
      case 'contracts': return 'Contratos';
      case 'calculator': return 'Precificador';
      case 'create-site': return 'Construtor de Sites';
      case 'create-logo': return 'Criar Logo';
      case 'my-sites': return 'Meus Projetos (Sites)';
      case 'tutorials': return 'Tutoriais';
      case 'notifications': return 'Avisos';
      case 'settings': return 'Configurações';
      case 'help': return 'Central de Ajuda';
      case 'subscription': return 'Planos & Preços';
      default: return 'LeadSage';
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-slate-50/95 backdrop-blur border-b border-slate-200" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="h-14 md:h-16 px-3 md:px-8 flex items-center justify-between">
        
        <div className="flex items-center gap-4">
          <button
            onClick={toggleSidebar}
            aria-label="Abrir menu"
            className="w-11 h-11 -ml-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-200 md:hidden transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-bold text-slate-800 tracking-tight hidden md:block">
            {getPageTitle()}
          </h1>
        </div>

        <div className="flex items-center gap-1 md:gap-4">
          
          <div className="hidden md:flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-slate-200 text-sm font-bold text-slate-700 shadow-sm">
            <Zap className="w-4 h-4 text-amber-500 fill-amber-500" />
            <span>{user?.semDados ? '—' : (user?.credits ?? 0)} créditos</span>
          </div>

          <button
            onClick={() => setViewState('notifications')}
            aria-label={pendentes ? `${pendentes} avisos novos` : 'Avisos'}
            className="relative w-11 h-11 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
          >
            <Bell className="w-5 h-5" />
            {pendentes > 0 && (
              <span data-testid="avisos-contador" className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center">
                {pendentes > 9 ? '9+' : pendentes}
              </span>
            )}
          </button>

          <div className="h-6 w-px bg-slate-200 mx-1"></div>

          <button
            onClick={() => setIsProfileModalOpen(true)}
            className="w-9 h-9 rounded-full overflow-hidden ring-2 ring-white shadow-sm border border-slate-200 hover:ring-blue-100 transition-all"
          >
            <Avatar src={user?.avatar} nome={user?.name} className="w-full h-full" />
          </button>

        </div>
      </div>
    </header>
  );
};
