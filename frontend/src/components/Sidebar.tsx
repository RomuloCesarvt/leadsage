import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { 
  Search, 
  ShieldCheck,
  Users, 
  Kanban,
  FileText,
  Settings,
  ChevronLeft,
  LayoutDashboard,
  History,
  MessageSquare,
  ScrollText,
  Calculator,
  Globe,
  LayoutTemplate,
  PlayCircle,
  Bell,
  HelpCircle,
  CreditCard,
  Bot,
  ListChecks,
  MessagesSquare,
  CalendarCheck,
  Sparkles, Shapes
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Logo } from './Logo';
import { ehEmpresa } from '../lib/modoDaConta';
import { SeletorDeModo } from './SeletorDeModo';
import { InstalarApp } from './InstalarApp';

export const Sidebar: React.FC<{ isOpen: boolean; toggleSidebar: () => void }> = ({ isOpen, toggleSidebar }) => {
  const { viewState, setViewState, user } = useApp() as any;
  const [admin, setAdmin] = useState(false);
  const empresa = ehEmpresa(user);
  useEffect(() => { if (user) api.meuPlano().then(p => setAdmin(Boolean(p.admin))).catch(() => {}); }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const NavItem = ({ id, icon: Icon, label, disabled = false }: { id: string, icon: any, label: string, disabled?: boolean }) => (
    <button
      onClick={() => { if (disabled) return; setViewState(id); if (window.innerWidth < 768 && isOpen) toggleSidebar(); }}
      disabled={disabled}
      className={`w-full py-3 md:py-2.5 px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all ${
        viewState === id 
          ? 'bg-blue-50 text-blue-600' 
          : disabled 
            ? 'text-slate-300 cursor-not-allowed'
            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
      }`}
    >
      <Icon className={`w-5 h-5 ${viewState === id ? 'text-blue-600' : disabled ? 'text-slate-300' : 'text-slate-400'}`} />
      <span>{label}</span>
    </button>
  );

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 w-[82vw] max-w-72 md:w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-300 ease-in-out ${
        isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}
    >
      <div className="h-16 px-6 border-b border-slate-100 flex items-center justify-between">
        <Logo size={30} />
        <button
          onClick={toggleSidebar}
          className="p-2.5 -mr-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors md:hidden"
          title="Recolher Menu"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
      </div>

      <div key={empresa ? 'empresa' : 'agencia'} className="menu-modo-entra flex-1 overflow-y-auto overscroll-contain px-4 py-5 md:py-6 space-y-6 md:space-y-8 custom-scrollbar" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        
        {/* Principal Section */}
        <div className="space-y-1">
          <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Principal</p>
          <NavItem id="dashboard" icon={LayoutDashboard} label="Dashboard" />
          <NavItem id="hero" icon={Search} label="Nova Busca" />
          <NavItem id="results" icon={ListChecks} label="Resultados" />
          <NavItem id="workspace" icon={Users} label="Meus Leads" />
          <NavItem id="pipeline" icon={Kanban} label="Pipeline de Vendas" />
          <NavItem id="history" icon={History} label="Histórico" />
        </div>

        {/* Ferramentas de Vendas Section */}
        <div className="space-y-1">
          <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Ferramentas de Vendas</p>
          <NavItem id="equipe" icon={Sparkles} label="Equipe de IA" />
          <NavItem id="ai-outreach" icon={MessageSquare} label="IA de Abordagem" />
          <NavItem id="conversas" icon={MessagesSquare} label="Conversas" />
          <NavItem id="fila" icon={ListChecks} label="Fila de envio" />
          {empresa && <NavItem id="visitas" icon={CalendarCheck} label="Visitas e retornos" />}
          <NavItem id="robo" icon={Bot} label="Robô de Atendimento" />
          <NavItem id="proposals" icon={FileText} label="Propostas" />
          <NavItem id="contracts" icon={ScrollText} label="Contratos" />
          {!empresa && <NavItem id="calculator" icon={Calculator} label="Precificador" />}
        </div>

        {/* Construtor Section (só agência: o modo empresa não vende site) */}
        {!empresa && (
        <div className="space-y-1">
          <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Construtor</p>
          <NavItem id="create-site" icon={Globe} label="Criar Site" />
          <NavItem id="create-logo" icon={Shapes} label="Criar Logo" />
          <NavItem id="my-sites" icon={LayoutTemplate} label="Meus Sites" />
        </div>
        )}

        {/* Ajuda & Conta Section */}
        <div className="space-y-1">
          <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Ajuda & Conta</p>
          <InstalarApp tipo="menu" />
          <NavItem id="tutorials" icon={PlayCircle} label="Tutoriais" />
          <NavItem id="notifications" icon={Bell} label="Avisos" />
          <NavItem id="settings" icon={Settings} label="Configurações" />
          <NavItem id="help" icon={HelpCircle} label="Ajuda" />
          {!user?.oculta_assinatura && <NavItem id="subscription" icon={CreditCard} label="Assinatura" />}
          {admin && <NavItem id="admin" icon={ShieldCheck} label="Administração" />}
        </div>

      </div>

      <SeletorDeModo aoTrocar={() => { if (window.innerWidth < 768 && isOpen) toggleSidebar(); }} />
    </aside>
  );
};
