/**
 * Equipe de IA: dez especialistas, cada um com uma função. A pessoa escolhe quem consultar, diz sobre qual lead ou site, e recebe texto.
 * Nada é enviado nem publicado daqui: a mensagem vai para a Fila de envio como rascunho, o texto do site abre no construtor e a proposta abre preenchida.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BarChart3, Check, Copy, Crosshair, Eye, FileSearch, FileText, ListPlus, Loader2, MessageCircle, MessageSquareQuote, PenLine, RotateCcw, Send,
  ShieldCheck, Sparkles, Target, Type,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { modoDaConta } from '../../lib/modoDaConta';
import { propostaDaOpcao, siteComTextos } from '../../lib/equipeAcoes';
import { linkDoWhats, oQueFalta, pedeLead, pedeTexto, type DadosDaEquipe, type Especialista, type OpcaoDaProposta, type RespostaDaEquipe } from '../../lib/equipe';

const ICONES: Record<string, any> = {
  cacador: Crosshair, detetive: FileSearch, redator: PenLine, objecoes: MessageSquareQuote, resgatador: RotateCcw, estrategista: Target,
  critico: Eye, redator_site: Type, guardiao: ShieldCheck, analista: BarChart3,
};
const campo = 'w-full px-3.5 py-3 text-base md:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100';
const rotulo = 'block text-sm font-semibold text-slate-700 mb-1.5';

const botao = 'min-h-11 px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60';
const botaoClaro = `${botao} bg-white border border-slate-300 text-slate-800 hover:bg-slate-50`;
const botaoForte = `${botao} bg-blue-600 text-white hover:bg-blue-700`;

/** Ir ao construtor ou à fila e voltar não pode apagar a resposta (cada consulta gasta cota). Guardado por conta e modo, só nesta aba. */
let guardado: { de: string; atual: string; lead: string; respostas: Record<string, RespostaDaEquipe> } = { de: '', atual: '', lead: '', respostas: {} };

export const EquipeScreen: React.FC = () => {
  const { user, leads, setViewState, setSiteEmEdicao, setPropostaInicial } = useApp() as any;
  const conta = `${user?.uid || ''}:${modoDaConta(user)}`;
  const antes = guardado.de === conta ? guardado : null;
  const [dados, setDados] = useState<DadosDaEquipe | null>(null);
  const [erroGeral, setErroGeral] = useState('');
  const [atual, setAtual] = useState(antes?.atual || '');
  const [lead, setLead] = useState(antes?.lead || '');
  const [site, setSite] = useState('');
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [respostas, setRespostas] = useState<Record<string, RespostaDaEquipe>>(antes?.respostas || {});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pensando, setPensando] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [capas, setCapas] = useState<Record<string, number>>({});
  // andamento da ação de cada resposta, por especialista: fila | trocar (já havia rascunho) | erro
  const [acao, setAcao] = useState<{ id: string; estado: 'andando' | 'na_fila' | 'trocar' | 'erro'; texto?: string } | null>(null);
  const painel = useRef<HTMLDivElement>(null);
  useEffect(() => { guardado = { de: conta, atual, lead, respostas }; }, [conta, atual, lead, respostas]);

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
    setAtual(id); setCopiado(false); setAcao(null);
    if (window.innerWidth < 1024) requestAnimationFrame(() => painel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const consultar = async () => {
    if (falta || pensando || semCota) return;
    const id = esp.id;
    setPensando(id); setErros(e => ({ ...e, [id]: '' })); setCopiado(false); setAcao(null);
    try {
      const nova = await api.equipeConsultar({ agente: id, lead_id: pedeLead(esp) ? lead : '', site_id: esp.precisa.includes('site') ? site : '', texto: pedeTexto(esp) ? texto : '' });
      setRespostas(x => ({ ...x, [id]: nova })); setCapas(c => ({ ...c, [id]: 0 }));
      setDados(d => (d ? { ...d, cota: nova.cota } : d));
    } catch (e: any) { setErros(x => ({ ...x, [id]: e?.message || 'Não deu certo agora. Tente de novo em instantes.' })); }
    finally { setPensando(''); }
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(r.mensagem); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* o texto segue visível para copiar à mão */ }
  };
  const agir = async (fazer: () => Promise<void>) => {
    if (acao?.estado === 'andando') return;
    setAcao({ id: esp.id, estado: 'andando' });
    try { await fazer(); }
    catch (e: any) { setAcao({ id: esp.id, estado: 'erro', texto: e?.message || 'Não deu certo agora. Tente de novo em instantes.' }); }
  };
  const porNaFila = (substituir = false) => agir(async () => {
    const x = await api.equipeParaFila({ agente: esp.id, lead_id: r.lead_id, texto: r.mensagem, substituir });
    setAcao({ id: esp.id, estado: x.resultado === 'ja_tem_rascunho' ? 'trocar' : 'na_fila' });
  });
  const siteDoLead = r?.site ? dados.sites.find(s => s.lead_id && s.lead_id === r.lead_id) : undefined;
  const usarNoSite = () => agir(async () => {
    const textosDoSite = r.site!;
    const l = (leads || []).find((x: any) => x.id === r.lead_id) || r.lead;
    const [salvo, fotos] = await Promise.all([
      siteDoLead ? api.getSite(siteDoLead.id) : null,
      siteDoLead ? [] : api.imagens(l?.niche || l?.role || '').then(x => x.imagens.map(f => f.url)).catch(() => []),
    ]);
    const pronto = siteComTextos(l, salvo as any, textosDoSite, textosDoSite.capas[capas[esp.id] || 0] || textosDoSite.capas[0], fotos);
    setSiteEmEdicao({ ...pronto, aviso: `Os textos do Redator já estão no site. Confira${r.conferir.length ? ` (principalmente ${r.conferir.join(', ')})` : ''} e clique em ${pronto.id ? 'Salvar alterações' : 'Publicar'} para valer.` });
    setViewState('create-site');
  });
  const abrirSite = (id: string) => agir(async () => { setSiteEmEdicao(await api.getSite(id)); setViewState('create-site'); });
  const abrirProposta = (o: OpcaoDaProposta) => { setPropostaInicial(propostaDaOpcao(r.lead_id, o)); setViewState('proposals'); };
  const andando = acao?.id === esp.id && acao.estado === 'andando';
  const zap = r?.mensagem && r.telefone ? linkDoWhats(r.telefone, r.mensagem) : '';

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto pb-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">Equipe de IA</h1>
          <p className="text-slate-600 text-sm mt-1 max-w-xl">Escolha quem pode ajudar agora. Eles analisam e escrevem; quem envia e publica é sempre você.</p>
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

                {r.conferir.length > 0 && (
                  <p className="p-3.5 rounded-xl bg-amber-50 text-sm text-amber-900">
                    <b>Confira antes de usar:</b> {r.conferir.join(', ')} {r.conferir.length > 1 ? 'não estavam' : 'não estava'} nos seus dados.
                  </p>
                )}

                {r.mensagem && (
                  <div className="rounded-xl bg-emerald-50 p-4">
                    <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-900 max-w-[68ch]">{r.mensagem}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {r.lead_id && !(acao?.id === esp.id && (acao.estado === 'na_fila' || acao.estado === 'trocar')) && (
                        <button onClick={() => void porNaFila()} disabled={andando} className={botaoForte}>
                          {andando ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListPlus className="w-4 h-4" />} Pôr na fila para revisar
                        </button>
                      )}
                      <button onClick={() => void copiar()} className={botaoClaro}>
                        {copiado ? <><Check className="w-4 h-4 text-emerald-600" /> Copiado</> : <><Copy className="w-4 h-4" /> Copiar</>}
                      </button>
                      {zap && (
                        <a href={zap} target="_blank" rel="noopener noreferrer" className="min-h-11 px-4 rounded-xl bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 hover:bg-emerald-800">
                          <MessageCircle className="w-4 h-4" /> Abrir no WhatsApp
                        </a>
                      )}
                    </div>
                    {acao?.id === esp.id && acao.estado === 'na_fila' && (
                      <p className="mt-3 text-sm text-slate-800 flex flex-wrap items-center gap-x-3">
                        <span className="inline-flex items-center gap-1.5"><Check className="w-4 h-4 text-emerald-700" /> Está na fila como rascunho. Só sai se você aprovar.</span>
                        <button onClick={() => setViewState('fila')} className="min-h-11 font-bold text-blue-700 hover:text-blue-900">Abrir a fila</button>
                      </p>
                    )}
                    {acao?.id === esp.id && acao.estado === 'trocar' && (
                      <p className="mt-3 text-sm text-slate-800 flex flex-wrap items-center gap-x-4">
                        <span>Já existe um rascunho para esse lead na fila.</span>
                        <button onClick={() => void porNaFila(true)} className="min-h-11 font-bold text-blue-700 hover:text-blue-900">Trocar por este</button>
                        <button onClick={() => setAcao(null)} className="min-h-11 font-bold text-slate-600 hover:text-slate-900">Manter o que está lá</button>
                      </p>
                    )}
                  </div>
                )}

                {acao?.id === esp.id && acao.estado === 'erro' && <p className="p-3.5 rounded-xl bg-red-50 text-sm text-red-800">{acao.texto}</p>}

                {r.site && (
                  <div className="space-y-5">
                    <fieldset>
                      <legend className="text-sm font-bold text-slate-800 mb-2">Escolha a frase de capa</legend>
                      {r.site.capas.map((c, i) => (
                        <label key={i} className="flex items-start gap-3 min-h-11 py-2 text-[15px] text-slate-800 cursor-pointer">
                          <input type="radio" name="eq-capa" className="mt-1 w-4 h-4 accent-blue-600" checked={(capas[esp.id] || 0) === i} onChange={() => setCapas(x => ({ ...x, [esp.id]: i }))} />{c}
                        </label>
                      ))}
                    </fieldset>
                    {r.site.sobre && <div><h3 className="text-sm font-bold text-slate-800 mb-1.5">Sobre</h3><p className="text-sm leading-relaxed text-slate-700 max-w-[68ch]">{r.site.sobre}</p></div>}
                    {r.site.servicos.length > 0 && (
                      <div>
                        <h3 className="text-sm font-bold text-slate-800 mb-1.5">Serviços</h3>
                        <ul className="space-y-1.5">{r.site.servicos.map((s, i) => <li key={i} className="text-sm leading-relaxed text-slate-700 max-w-[68ch]"><b className="text-slate-800">{s.titulo}:</b> {s.descricao}</li>)}</ul>
                      </div>
                    )}
                    {r.site.botao && <p className="text-sm text-slate-700"><b className="text-slate-800">Botão:</b> {r.site.botao}</p>}
                    <div>
                      <button onClick={() => void usarNoSite()} disabled={andando} className={`${botaoForte} w-full sm:w-auto`}>
                        {andando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PenLine className="w-4 h-4" />} {siteDoLead ? 'Usar no site deste lead' : 'Criar o site com estes textos'}
                      </button>
                      <p className="mt-2 text-[13px] text-slate-600">Abre no construtor para você conferir. Nada muda no ar até você salvar lá.</p>
                    </div>
                  </div>
                )}

                {r.opcoes?.length > 0 && (
                  <div className="divide-y divide-slate-200 border-y border-slate-200">
                    {r.opcoes.map((o, i) => (
                      <div key={i} className="py-4 flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-6">
                        <div className="flex-1 min-w-0">
                          <h3 className="text-[15px] font-bold text-slate-800">{o.nome}{o.valor && <span className="font-semibold text-slate-600"> · {o.valor}</span>}</h3>
                          {o.para_quem && <p className="text-sm text-slate-600 mt-0.5">{o.para_quem}</p>}
                          <ul className="mt-2 space-y-1 list-disc pl-5 marker:text-slate-400">{o.inclui.map((t, n) => <li key={n} className="text-sm leading-relaxed text-slate-700">{t}</li>)}</ul>
                        </div>
                        <button onClick={() => abrirProposta(o)} className={`${botaoClaro} shrink-0`}><FileText className="w-4 h-4" /> Montar proposta</button>
                      </div>
                    ))}
                  </div>
                )}

                {esp.id === 'critico' && site && (
                  <button onClick={() => void abrirSite(site)} disabled={andando} className={botaoClaro}>
                    {andando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PenLine className="w-4 h-4" />} Abrir o site escolhido no construtor
                  </button>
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
