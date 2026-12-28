/**
 * Equipe de IA: dez especialistas, cada um com uma função. A pessoa escolhe quem consultar, diz sobre qual lead ou site, e recebe texto.
 * Nada é enviado daqui: a mensagem sai por "Copiar" ou abre no WhatsApp da pessoa, que decide se manda.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BarChart3, Check, Copy, Crosshair, Eye, FileSearch, Loader2, MessageCircle, MessageSquareQuote, PenLine, RotateCcw, Send,
  ShieldCheck, Sparkles, Target, Type,
} from 'lucide-react';
import { api } from '../../services/api';
import { linkDoWhats, oQueFalta, pedeLead, pedeTexto, type DadosDaEquipe, type Especialista, type RespostaDaEquipe } from '../../lib/equipe';

const ICONES: Record<string, any> = {
  cacador: Crosshair, detetive: FileSearch, redator: PenLine, objecoes: MessageSquareQuote, resgatador: RotateCcw, estrategista: Target,
  critico: Eye, redator_site: Type, guardiao: ShieldCheck, analista: BarChart3,
};
const campo = 'w-full px-3.5 py-3 text-base md:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100';
const rotulo = 'block text-sm font-semibold text-slate-700 mb-1.5';

export const EquipeScreen: React.FC = () => {
  const [dados, setDados] = useState<DadosDaEquipe | null>(null);
  const [erroGeral, setErroGeral] = useState('');
  const [atual, setAtual] = useState('');
  const [lead, setLead] = useState('');
  const [site, setSite] = useState('');
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [respostas, setRespostas] = useState<Record<string, RespostaDaEquipe>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pensando, setPensando] = useState('');
  const [copiado, setCopiado] = useState(false);
  const painel = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    setErroGeral('');
    try { const d = await api.equipe(); setDados(d); setAtual(a => a || d.agentes[0]?.id || ''); }
    catch (e: any) { setErroGeral(e?.message || 'Não consegui abrir a equipe agora.'); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  const grupos = useMemo(() => {
    const m = new Map<string, Especialista[]>();
    (dados?.agentes || []).forEach(a => m.set(a.grupo, [...(m.get(a.grupo) || []), a]));
    return [...m];
  }, [dados]);

  if (erroGeral) return (
    <div className="max-w-md mx-auto text-center py-16">
      <p className="text-slate-700 font-semibold">{erroGeral}</p>
      <button onClick={() => void carregar()} className="mt-4 min-h-11 px-5 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700">Tentar de novo</button>
    </div>
  );
  if (!dados) return <div className="flex items-center justify-center gap-2 py-20 text-slate-500"><Loader2 className="w-5 h-5 animate-spin" /> Chamando a equipe...</div>;

  const esp = dados.agentes.find(a => a.id === atual) || dados.agentes[0];
  const texto = textos[esp.id] || '';
  const r = respostas[esp.id];
  const falta = oQueFalta(esp, { lead, site, texto });
  const semCota = dados.cota.restantes === 0;
  const Icone = ICONES[esp.id] || Sparkles;

  const escolher = (id: string) => {
    setAtual(id); setCopiado(false);
    if (window.innerWidth < 1024) requestAnimationFrame(() => painel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const consultar = async () => {
    if (falta || pensando || semCota) return;
    const id = esp.id;
    setPensando(id); setErros(e => ({ ...e, [id]: '' })); setCopiado(false);
    try {
      const nova = await api.equipeConsultar({ agente: id, lead_id: pedeLead(esp) ? lead : '', site_id: esp.precisa.includes('site') ? site : '', texto: pedeTexto(esp) ? texto : '' });
      setRespostas(x => ({ ...x, [id]: nova }));
      setDados(d => (d ? { ...d, cota: nova.cota } : d));
    } catch (e: any) { setErros(x => ({ ...x, [id]: e?.message || 'Não deu certo agora. Tente de novo em instantes.' })); }
    finally { setPensando(''); }
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(r.mensagem); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* o texto segue visível para copiar à mão */ }
  };
  const zap = r?.mensagem && r.telefone ? linkDoWhats(r.telefone, r.mensagem) : '';

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto pb-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">Equipe de IA</h1>
          <p className="text-slate-600 text-sm mt-1 max-w-xl">Escolha quem pode ajudar agora. Eles analisam e escrevem; quem envia é sempre você.</p>
        </div>
        <p className="text-sm text-slate-600">
          {dados.cota.limite === null ? 'Consultas sem limite' : <><b className="text-slate-800 tabular-nums">{dados.cota.restantes}</b> de {dados.cota.limite} consultas hoje</>}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] items-start">
        <nav aria-label="Especialistas" className="space-y-5">
          {grupos.map(([nome, lista]) => (
            <div key={nome}>
              <h2 className="text-sm font-semibold text-slate-500 mb-2 px-1">{nome}</h2>
              <ul className="space-y-1">
                {lista.map(a => {
                  const I = ICONES[a.id] || Sparkles;
                  const ativo = a.id === esp.id;
                  return (
                    <li key={a.id}>
                      <button onClick={() => escolher(a.id)} aria-current={ativo ? 'true' : undefined}
                        className={`w-full text-left rounded-xl px-3 py-2.5 flex gap-3 transition-colors ${ativo ? 'bg-blue-50' : 'hover:bg-slate-100'}`}>
                        <I className={`w-5 h-5 mt-0.5 shrink-0 ${ativo ? 'text-blue-600' : 'text-slate-400'}`} />
                        <span className="min-w-0">
                          <span className={`block text-sm font-bold ${ativo ? 'text-blue-700' : 'text-slate-800'}`}>{a.nome}</span>
                          <span className="block text-[13px] leading-snug text-slate-600">{a.descricao}</span>
                        </span>
                        {pensando === a.id && <Loader2 className="w-4 h-4 ml-auto mt-0.5 shrink-0 animate-spin text-blue-600" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <section ref={painel} aria-label={esp.nome} className="scroll-mt-20 bg-white border border-slate-200 rounded-2xl p-5 md:p-7">
          <div className="flex items-center gap-3">
            <Icone className="w-6 h-6 text-blue-600 shrink-0" />
            <h2 className="text-lg font-bold text-slate-800">{esp.nome}</h2>
          </div>

          <form className="mt-5 space-y-4" onSubmit={e => { e.preventDefault(); void consultar(); }}>
            {pedeLead(esp) && (
              <div>
                <label htmlFor="eq-lead" className={rotulo}>{esp.precisa.includes('lead') ? 'Sobre qual lead?' : 'Sobre um lead específico? (opcional)'}</label>
                <select id="eq-lead" className={campo} value={lead} onChange={e => setLead(e.target.value)}>
                  <option value="">{esp.precisa.includes('lead') ? 'Escolha um lead' : 'Nenhum em especial'}</option>
                  {dados.leads.map(l => <option key={l.id} value={l.id}>{l.nome} ({l.etapa})</option>)}
                </select>
                {!dados.leads.length && <p className="mt-1.5 text-[13px] text-slate-600">Seu pipeline ainda está vazio. Salve leads em Nova Busca e eles aparecem aqui.</p>}
              </div>
            )}
            {esp.precisa.includes('site') && (
              <div>
                <label htmlFor="eq-site" className={rotulo}>Qual site?</label>
                <select id="eq-site" className={campo} value={site} onChange={e => setSite(e.target.value)}>
                  <option value="">Escolha um site</option>
                  {dados.sites.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
                {!dados.sites.length && <p className="mt-1.5 text-[13px] text-slate-600">Você ainda não tem sites. Crie um em Criar Site e volte aqui.</p>}
              </div>
            )}
            {pedeTexto(esp) && (
              <div>
                <label htmlFor="eq-texto" className={rotulo}>{esp.texto_rotulo || esp.texto_opcional}</label>
                <textarea id="eq-texto" rows={esp.precisa.includes('texto') ? 4 : 2} maxLength={1500} className={`${campo} resize-y`} placeholder={esp.texto_exemplo}
                  value={texto} onChange={e => setTextos(t => ({ ...t, [esp.id]: e.target.value }))} />
              </div>
            )}
            <button type="submit" disabled={!!falta || !!pensando || semCota}
              className="min-h-11 w-full sm:w-auto px-6 rounded-xl bg-blue-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 transition-colors">
              {pensando === esp.id ? <><Loader2 className="w-4 h-4 animate-spin" /> Analisando...</> : semCota ? 'Consultas de hoje acabaram' : falta || (r ? 'Consultar de novo' : 'Consultar')}
            </button>
          </form>

          <div aria-live="polite">
            {erros[esp.id] && <p className="mt-5 p-3.5 rounded-xl bg-red-50 text-sm text-red-800">{erros[esp.id]}</p>}

            {r && (
              <div className={`mt-7 pt-7 border-t border-slate-200 space-y-6 transition-opacity ${pensando === esp.id ? 'opacity-50' : ''}`}>
                {r.resumo && <p className="text-base leading-relaxed text-slate-800 font-medium max-w-[68ch]">{r.resumo}</p>}

                {r.funil && (
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
                    {Object.entries(r.funil.por_etapa).map(([etapa, n]) => (
                      <div key={etapa} className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
                        <dt className="text-[13px] text-slate-600">{etapa}</dt><dd className="font-bold tabular-nums text-slate-800">{n}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                {r.alertas.length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 mb-2">O sistema encontrou</h3>
                    <ul className="space-y-1.5">
                      {r.alertas.map(a => <li key={a} className="flex gap-2 text-sm text-slate-700"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />{a}</li>)}
                    </ul>
                  </div>
                )}

                {r.mensagem && (
                  <div className="rounded-xl bg-emerald-50 p-4">
                    <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-900 max-w-[68ch]">{r.mensagem}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button onClick={() => void copiar()} className="min-h-11 px-4 rounded-xl bg-white border border-slate-300 text-sm font-bold text-slate-800 inline-flex items-center gap-2 hover:bg-slate-50">
                        {copiado ? <><Check className="w-4 h-4 text-emerald-600" /> Copiado</> : <><Copy className="w-4 h-4" /> Copiar</>}
                      </button>
                      {zap && (
                        <a href={zap} target="_blank" rel="noopener noreferrer" className="min-h-11 px-4 rounded-xl bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 hover:bg-emerald-800">
                          <MessageCircle className="w-4 h-4" /> Abrir no WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {r.conferir.length > 0 && (
                  <p className="p-3.5 rounded-xl bg-amber-50 text-sm text-amber-900">
                    <b>Confira antes de usar:</b> {r.conferir.join(', ')} {r.conferir.length > 1 ? 'não estavam' : 'não estava'} nos seus dados.
                  </p>
                )}

                {r.blocos.map(b => (
                  <div key={b.titulo}>
                    <h3 className="text-sm font-bold text-slate-800 mb-2">{b.titulo}</h3>
                    <ul className="space-y-2 list-disc pl-5 marker:text-slate-400">
                      {b.itens.map((t, i) => <li key={i} className="text-sm leading-relaxed text-slate-700 max-w-[68ch] whitespace-pre-wrap">{t}</li>)}
                    </ul>
                  </div>
                ))}

                {r.proximo_passo && <p className="flex gap-2 text-sm font-semibold text-slate-800"><Send className="w-4 h-4 mt-0.5 shrink-0 text-blue-600" />{r.proximo_passo}</p>}

                {r.destaques.length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 mb-2">Preparar o contato</h3>
                    <div className="flex flex-wrap gap-2">
                      {r.destaques.map(d => (
                        <button key={d.id} onClick={() => { setLead(d.id); escolher('redator'); }}
                          className="min-h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">{d.nome}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
