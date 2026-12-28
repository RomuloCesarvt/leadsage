import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, Download, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { api } from '../services/api';
import {
  ESTILOS, FONTES, PALETAS, carregarRecursos, carregarSimbolo, desenharLogo, ideiasDoRamo, legivel, logoEmPng, montarLogos, svgParaUri,
  type Arranjo, type Estilo, type Forma, type Ideia, type Logo, type Marca, type Recursos, type Versao,
} from '../lib/logos';

const CAMPO = 'w-full min-h-12 px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-base md:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-600';
const ROTULO = 'block text-[13px] font-bold text-slate-700 mb-1.5';
const opcao = (ativa: boolean) => `min-h-11 px-3.5 rounded-xl border text-sm font-semibold transition-colors ${ativa ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-slate-500'}`;
const ARRANJOS: [Arranjo, string][] = [['lado', 'Ao lado'], ['pilha', 'Em cima'], ['selo', 'Selo'], ['nome', 'Só o nome']];
const MARCAS: [Marca, string][] = [['solido', 'Símbolo'], ['duotom', 'Duas cores'], ['forma', 'Dentro da forma'], ['monograma', 'Iniciais']];
const NOMES_FORMA: [Forma, string][] = [['quadro', 'Quadrado'], ['circulo', 'Círculo'], ['folha', 'Folha'], ['arco', 'Arco'], ['hexagono', 'Hexágono'], ['escudo', 'Escudo']];

const chave = (l: Logo) => JSON.stringify([l.nome, l.slogan, l.icone, l.cor, l.cor2, l.fonte, l.marca, l.forma, l.arranjo]);

/** Desenha uma logo na tela. Enquanto letra e símbolo chegam, mostra o carregando. */
const Desenho: React.FC<{ logo: Logo; versao?: Versao; className?: string; aoFalhar?: (m: string) => void }> = ({ logo, versao = 'cor', className, aoFalhar }) => {
  const [uri, setUri] = useState('');
  const k = chave(logo);
  useEffect(() => {
    let vivo = true;
    carregarRecursos(logo).then(r => { if (vivo) setUri(svgParaUri(desenharLogo(logo, r, versao).svg)); }).catch(e => { if (vivo) aoFalhar?.(e?.message || 'Não consegui desenhar esta logo.'); });
    return () => { vivo = false; };
  }, [k, versao]); // eslint-disable-line react-hooks/exhaustive-deps
  return uri ? <img src={uri} alt={`Logo ${logo.nome}`} className={className} /> : <Loader2 className="w-6 h-6 animate-spin text-slate-400" />;
};

type Props = { nome?: string; ramo?: string; aoUsar?: (uri: string, logo: Logo) => Promise<void> | void; rotuloUsar?: string; formato?: 'svg' | 'png' };

export const CriadorDeLogos: React.FC<Props> = ({ nome: nome0 = '', ramo: ramo0 = '', aoUsar, rotuloUsar = 'Usar esta logo', formato = 'svg' }) => {
  const [nome, setNome] = useState(nome0), [ramo, setRamo] = useState(ramo0), [slogan, setSlogan] = useState(''), [descricao, setDescricao] = useState('');
  const [estilo, setEstilo] = useState<Estilo | ''>('');
  const [ideias, setIdeias] = useState<Ideia[]>([]);
  const [logos, setLogos] = useState<Logo[]>([]);
  const [rodada, setRodada] = useState(0);
  const [criando, setCriando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [aberta, setAberta] = useState<Logo | null>(null);
  const [ocupado, setOcupado] = useState('');
  const topo = useRef<HTMLDivElement>(null);

  const criar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!nome.trim() || criando) return;
    setCriando(true); setAviso(''); setAberta(null);
    const reserva = ideiasDoRamo(ramo, nome, estilo);
    let lista: Ideia[] = [];
    try {
      const r = await api.ideiasDeLogo({ nome: nome.trim(), ramo, estilo, descricao });
      // a IA pode sugerir um símbolo que não existe na biblioteca: esse fica de fora
      const certos = await Promise.all((r.ideias || []).map(i => carregarSimbolo(i.icone, 'fill').then(() => true, () => false)));
      lista = r.ideias.filter((_, i) => certos[i]).map(i => ({ ...i, estilo: estilo || i.estilo }));
    } catch (err: any) {
      setAviso(/plano/i.test(err?.message || '') ? err.message : 'A IA não respondeu agora. Estas saíram dos símbolos do ramo; tente criar de novo daqui a pouco para ter ideias novas.');
    }
    const nomes = new Set(lista.map(i => i.icone));
    const todas = [...lista, ...reserva.filter(i => !nomes.has(i.icone)).slice(0, Math.max(0, 6 - lista.length))];
    setIdeias(todas); setRodada(0); setLogos(montarLogos(todas, nome, slogan)); setCriando(false);
  };
  const mais = () => { const n = rodada + 1; setRodada(n); setLogos(l => [...l, ...montarLogos(ideias, nome, slogan, n)]); };
  const abrir = (l: Logo | null) => { setAberta(l); setAviso(''); topo.current?.scrollIntoView({ block: 'start' }); };
  const mudar = (m: Partial<Logo>) => setAberta(l => (l ? { ...l, ...m } : l));

  const recursos = async (l: Logo): Promise<Recursos> => carregarRecursos(l);
  const fazer = async (qual: string, acao: () => Promise<void>) => { setOcupado(qual); setAviso(''); try { await acao(); } catch (e: any) { setAviso(e?.message || 'Não deu certo. Tente de novo.'); } finally { setOcupado(''); } };
  const baixar = (tipo: 'png' | 'svg' | 'branca') => fazer(tipo, async () => {
    const l = aberta!, d = desenharLogo(l, await recursos(l), tipo === 'branca' ? 'branca' : 'cor');
    const blob = tipo === 'svg' ? new Blob([d.svg], { type: 'image/svg+xml' }) : await logoEmPng(d.svg, d.largura, d.altura);
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = `logo-${l.nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'marca'}${tipo === 'branca' ? '-branca' : ''}.${tipo === 'svg' ? 'svg' : 'png'}`;
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    setAviso('Arquivo salvo neste aparelho.');
  });
  const usar = () => fazer('usar', async () => {
    const l = aberta!, d = desenharLogo(l, await recursos(l));
    if (formato === 'svg') return void await aoUsar!(svgParaUri(d.svg), l);
    const b = await logoEmPng(d.svg, d.largura, d.altura, 700), f = new FileReader();
    const uri = await new Promise<string>((ok, erro) => { f.onload = () => ok(String(f.result)); f.onerror = erro; f.readAsDataURL(b); });
    await aoUsar!(uri, l);
  });
  const simbolos = useMemo(() => [...new Set([...(aberta ? [aberta.icone] : []), ...ideias.map(i => i.icone), ...ideiasDoRamo(ramo, nome, '').map(i => i.icone)])].slice(0, 14), [aberta?.icone, ideias, ramo, nome]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = aviso && <p role="status" className="text-sm text-slate-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{aviso}</p>;

  if (aberta) return (
    <div ref={topo} className="space-y-5" data-testid="editor-de-logo">
      <button type="button" onClick={() => abrir(null)} className="min-h-11 inline-flex items-center gap-2 text-sm font-bold text-slate-700 hover:text-blue-700"><ArrowLeft className="w-4 h-4" />Voltar às opções</button>
      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] items-start">
        <div className="space-y-3 lg:sticky lg:top-4">
          <div className="h-56 sm:h-80 rounded-2xl bg-white border border-slate-200 grid place-items-center p-6"><Desenho logo={aberta} aoFalhar={setAviso} className="max-w-full max-h-44 sm:max-h-64 w-auto" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="h-28 rounded-2xl grid place-items-center p-4" style={{ background: aberta.cor }}><Desenho logo={aberta} versao="branca" className="max-w-full max-h-20 w-auto" /></div>
            <div className="h-28 rounded-2xl bg-white border border-slate-200 grid place-items-center p-4"><Desenho logo={aberta} versao="preta" className="max-w-full max-h-20 w-auto" /></div>
          </div>
          {aberta.conceito && <p className="text-sm text-slate-600">{aberta.conceito}</p>}
          {status}
          <div className="flex flex-wrap gap-2">
            {aoUsar && <button type="button" onClick={usar} disabled={!!ocupado} className="min-h-12 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-60">{ocupado === 'usar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}{rotuloUsar}</button>}
            {([['png', 'PNG transparente'], ['branca', 'PNG branca'], ['svg', 'SVG para gráfica']] as const).map(([t, r]) => (
              <button key={t} type="button" onClick={() => baixar(t)} disabled={!!ocupado} className="min-h-12 px-4 rounded-xl bg-white border border-slate-300 hover:border-slate-500 text-slate-800 text-sm font-bold inline-flex items-center gap-2 disabled:opacity-60">{ocupado === t ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}{r}</button>
            ))}
          </div>
          <p className="text-[13px] text-slate-600">Letras e símbolos têm licença livre para uso comercial, mas o símbolo não é exclusivo. Para registrar a marca, consulte o INPI antes.</p>
        </div>
        <div className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className={ROTULO} htmlFor="logo-ed-nome">Nome</label><input id="logo-ed-nome" className={CAMPO} maxLength={40} value={aberta.nome} onChange={e => mudar({ nome: e.target.value || ' ' })} /></div>
            <div><label className={ROTULO} htmlFor="logo-ed-slogan">Frase abaixo do nome</label><input id="logo-ed-slogan" className={CAMPO} maxLength={50} value={aberta.slogan} onChange={e => mudar({ slogan: e.target.value })} placeholder="Opcional" /></div>
          </div>
          <div role="group" aria-label="Montagem"><span className={ROTULO}>Montagem</span><div className="flex flex-wrap gap-2">{ARRANJOS.map(([v, r]) => <button key={v} type="button" aria-pressed={aberta.arranjo === v} onClick={() => mudar({ arranjo: v })} className={opcao(aberta.arranjo === v)}>{r}</button>)}</div></div>
          {aberta.arranjo !== 'nome' && <>
            <div role="group" aria-label="Tipo de símbolo"><span className={ROTULO}>Tipo de símbolo</span><div className="flex flex-wrap gap-2">{MARCAS.filter(([v]) => aberta.arranjo !== 'selo' || v === 'solido' || v === 'monograma').map(([v, r]) => <button key={v} type="button" aria-pressed={aberta.marca === v} onClick={() => mudar({ marca: v })} className={opcao(aberta.marca === v)}>{r}</button>)}</div></div>
            {(aberta.marca === 'forma' || aberta.marca === 'monograma') && <div role="group" aria-label="Forma"><span className={ROTULO}>Forma</span><div className="flex flex-wrap gap-2">{NOMES_FORMA.map(([v, r]) => <button key={v} type="button" aria-pressed={aberta.forma === v} onClick={() => mudar({ forma: v })} className={opcao(aberta.forma === v)}>{r}</button>)}</div></div>}
            {aberta.marca !== 'monograma' && <div role="group" aria-label="Símbolo"><span className={ROTULO}>Símbolo</span><div className="flex flex-wrap gap-2">{simbolos.map(s => <button key={s} type="button" aria-label={s.replace(/-/g, ' ')} aria-pressed={aberta.icone === s} onClick={() => mudar({ icone: s })} className={`w-12 h-12 rounded-xl border grid place-items-center ${aberta.icone === s ? 'border-blue-600 ring-2 ring-blue-600 bg-white' : 'border-slate-300 bg-white hover:border-slate-500'}`}><Simbolo nome={s} /></button>)}</div></div>}
          </>}
          <div role="group" aria-label="Letra"><span className={ROTULO}>Letra</span><div className="flex flex-wrap gap-2">{Object.entries(FONTES).map(([v, f]) => <button key={v} type="button" aria-pressed={aberta.fonte === v} onClick={() => mudar({ fonte: v })} className={opcao(aberta.fonte === v)}>{f.nome}</button>)}</div></div>
          <div role="group" aria-label="Cores"><span className={ROTULO}>Cores</span>
            <div className="flex flex-wrap items-center gap-2">
              {PALETAS.map(([a, b]) => <button key={a} type="button" aria-label={`Cores ${a} e ${b}`} aria-pressed={aberta.cor === legivel(a)} onClick={() => mudar({ cor: legivel(a), cor2: b })} className={`w-11 h-11 rounded-full overflow-hidden border border-slate-300 ${aberta.cor === legivel(a) ? 'ring-2 ring-blue-600 ring-offset-2' : ''}`} style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }} />)}
              {([['cor', 'Cor principal'], ['cor2', 'Cor de apoio']] as const).map(([k, r]) => <label key={k} className="min-h-11 pl-2 pr-3 rounded-xl border border-slate-300 bg-white inline-flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer"><input type="color" value={aberta[k]} onChange={e => mudar({ [k]: e.target.value })} className="w-8 h-8 cursor-pointer" />{r}</label>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div ref={topo} className="space-y-6" data-testid="criador-de-logos">
      <form onSubmit={criar} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={ROTULO} htmlFor="logo-nome">Nome do negócio</label><input id="logo-nome" className={CAMPO} maxLength={40} required value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Studio Aurora" /></div>
          <div><label className={ROTULO} htmlFor="logo-ramo">Ramo</label><input id="logo-ramo" className={CAMPO} maxLength={60} value={ramo} onChange={e => setRamo(e.target.value)} placeholder="Ex.: Clínica de estética" /></div>
          <div><label className={ROTULO} htmlFor="logo-slogan">Frase abaixo do nome (opcional)</label><input id="logo-slogan" className={CAMPO} maxLength={50} value={slogan} onChange={e => setSlogan(e.target.value)} placeholder="Ex.: Beleza e bem-estar" /></div>
          <div><label className={ROTULO} htmlFor="logo-desc">O que você imagina (opcional)</label><input id="logo-desc" className={CAMPO} maxLength={300} value={descricao} onChange={e => setDescricao(e.target.value)} placeholder="Ex.: uma flor, tons de rosa e dourado" /></div>
        </div>
        <div role="group" aria-label="Estilo"><span className={ROTULO}>Estilo</span><div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!estilo} onClick={() => setEstilo('')} className={opcao(!estilo)}>Variados</button>
          {(Object.keys(ESTILOS) as Estilo[]).map(v => <button key={v} type="button" aria-pressed={estilo === v} onClick={() => setEstilo(v)} className={opcao(estilo === v)}>{ESTILOS[v].nome}</button>)}
        </div></div>
        <button type="submit" disabled={criando || !nome.trim()} className="w-full sm:w-auto min-h-12 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60">{criando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{criando ? 'Criando as opções…' : logos.length ? 'Criar de novo' : 'Criar logos'}</button>
      </form>
      {status}
      {logos.length > 0 && <>
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {logos.map((l, i) => <button key={i} type="button" onClick={() => abrir(l)} aria-label={`Abrir a opção ${i + 1}`} className="h-44 sm:h-52 rounded-2xl bg-white border border-slate-200 hover:border-blue-600 grid place-items-center p-6 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600"><Desenho logo={l} className="max-w-full max-h-32 sm:max-h-38 w-auto" /></button>)}
        </div>
        <button type="button" onClick={mais} className="min-h-12 px-5 rounded-xl bg-white border border-slate-300 hover:border-slate-500 text-slate-800 text-sm font-bold inline-flex items-center gap-2"><RefreshCw className="w-4 h-4" />Mais opções</button>
      </>}
    </div>
  );
};

const Simbolo: React.FC<{ nome: string }> = ({ nome }) => {
  const [d, setD] = useState<string[]>([]);
  useEffect(() => { let vivo = true; carregarSimbolo(nome, 'fill').then(t => { if (vivo) setD(t.map(q => q.d)); }).catch(() => undefined); return () => { vivo = false; }; }, [nome]);
  return <svg viewBox="0 0 256 256" className="w-6 h-6 text-slate-800" fill="currentColor" aria-hidden="true">{d.map((q, i) => <path key={i} d={q} />)}</svg>;
};

/** O criador por cima da tela, para quem está montando um site ou a própria marca. */
export const JanelaDeLogos: React.FC<Props & { fechar: () => void }> = ({ fechar, ...p }) => {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { const antes = document.body.style.overflow; document.body.style.overflow = 'hidden'; caixa.current?.focus(); return () => { document.body.style.overflow = antes; }; }, []);
  // no documento: o botão com o foco some ao trocar de tela, e o Esc tem de continuar valendo
  useEffect(() => { const t = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); }; document.addEventListener('keydown', t); return () => document.removeEventListener('keydown', t); }, [fechar]);
  return createPortal(
    <div ref={caixa} role="dialog" aria-modal="true" aria-label="Criar logo" tabIndex={-1} className="fixed inset-0 z-[200] bg-slate-50 overflow-y-auto outline-none">
      <div className="max-w-6xl mx-auto p-4 sm:p-8" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
        <div className="flex items-center justify-between mb-5"><h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">Criar logo</h2><button type="button" onClick={fechar} aria-label="Fechar" className="w-11 h-11 grid place-items-center rounded-full hover:bg-slate-200"><X className="w-5 h-5" /></button></div>
        <CriadorDeLogos {...p} />
      </div>
    </div>, document.body);
};

export const LogosScreen: React.FC = () => (
  <div className="max-w-6xl mx-auto">
    <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900">Criar logo</h1>
    <p className="text-slate-600 mt-1 mb-6">Para o cliente que ainda não tem marca. Escolha uma opção, ajuste e baixe.</p>
    <CriadorDeLogos />
  </div>
);
