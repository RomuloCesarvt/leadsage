import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Loader2, Pause, Play, RotateCcw, Share2, X } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { ehEmpresa } from '../lib/modoDaConta';
import { CORES, MESES, imagemDaRetrospectiva, milhar, montarCenas, resumo, type Cena, type Retrospectiva as Dados, type Tom } from '../lib/retrospectiva';
import { LogoMark } from './Logo';

const TEMPO_MS = 6500;
const semAnimacao = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** O número sobe até o valor real. */
const Contador: React.FC<{ valor: number }> = ({ valor }) => {
  const [n, setN] = useState(() => (semAnimacao() ? valor : 0));
  useEffect(() => {
    if (semAnimacao()) { setN(valor); return; }
    let quadro = 0; const ini = performance.now();
    const passo = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - ini) / 1100));
      setN(p === 1 ? valor : valor * (1 - (1 - p) ** 4));
      if (p < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor]);
  return <><span aria-hidden="true">{milhar(n)}</span><span className="sr-only">{milhar(valor)}</span></>;
};

/** Os doze meses de verdade no rodapé de todas as telas; na tela do mês campeão eles crescem e ganham nome. */
const Meses: React.FC<{ r: Dados; tom: Tom; grande?: boolean; fim?: boolean }> = ({ r, tom, grande, fim }) => {
  const maior = Math.max(1, ...r.meses);
  return (
    <div aria-hidden="true" className={`absolute inset-x-0 bottom-0 flex items-end gap-1 px-3 transition-[height] duration-700 ease-out motion-reduce:transition-none ${grande ? 'h-[34%]' : 'h-[13%]'} ${fim ? '[@media(max-height:760px)]:hidden' : ''}`}>
      {r.meses.map((v, i) => (
        <div key={i} className="flex-1 h-full flex flex-col justify-end items-center gap-1.5">
          <div className="w-full rounded-t-md" style={{ height: `${4 + (v / maior) * 90}%`, background: grande && i + 1 === r.mes_campeao ? '#f59e0b' : CORES[tom].barra }} />
          {grande && <span className="text-xs font-semibold pb-2" style={{ color: CORES[tom].suave }}>{MESES[i][0].toUpperCase()}</span>}
        </div>
      ))}
    </div>
  );
};

const CenaDeNumero: React.FC<{ c: Cena }> = ({ c }) => {
  const cor = CORES[c.tom];
  return (
    <div className="retro-entra">
      <p className="text-xl font-semibold" style={{ color: cor.suave }}>{c.antes}</p>
      <p className={`font-extrabold leading-none tracking-tight my-2 break-words ${c.destaque ? 'text-6xl capitalize' : (c.numero || 0) >= 100000 ? 'text-7xl' : 'text-8xl'}`}>
        {c.destaque || <Contador valor={c.numero || 0} />}
      </p>
      <p className="text-3xl font-bold leading-tight text-balance">{c.depois}</p>
      {c.detalhes.length > 0 && (
        <ul className="mt-7 space-y-2.5 text-lg leading-snug" style={{ color: cor.suave }}>{c.detalhes.map(d => <li key={d}>{d}</li>)}</ul>
      )}
    </div>
  );
};

export const Retrospectiva: React.FC<{ ano: number; fechar: () => void }> = ({ ano, fechar }) => {
  const { user, setViewState } = useApp() as any;
  const empresa = ehEmpresa(user);
  const nome = String(user?.company_name || user?.name || '').trim();
  const [r, setR] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const [i, setI] = useState(0);
  const [pausado, setPausado] = useState(semAnimacao);
  const [imagem, setImagem] = useState<Blob | null>(null);
  const [aviso, setAviso] = useState('');
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    setErro('');
    api.retrospectiva(ano)
      .then(d => { if (vivo) { if (Array.isArray(d?.meses)) setR(d); else setErro('Não consegui montar a sua retrospectiva agora.'); } })
      .catch((e: any) => { if (vivo) setErro(e?.message || 'Não consegui montar a sua retrospectiva agora.'); });
    return () => { vivo = false; };
  }, [ano, tentativa]);

  const cenas = r ? montarCenas(r, empresa) : [];
  const total = cenas.length + 2;                       // abertura + números + resumo
  const pronta = !!r && !r.vazia;
  const ultima = pronta && i === total - 1;
  const ir = useCallback((passo: number) => setI(a => Math.min(total - 1, Math.max(0, a + passo))), [total]);

  useEffect(() => {
    if (!pronta || pausado || ultima) return;
    const t = setTimeout(() => ir(1), TEMPO_MS);
    return () => clearTimeout(t);
  }, [i, pronta, pausado, ultima, ir]);

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null, rolagem = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    caixa.current?.focus();
    return () => { document.body.style.overflow = rolagem; antes?.focus?.(); };
  }, []);

  // a imagem fica pronta antes do toque: o celular só abre o compartilhamento se ele vier direto do clique
  useEffect(() => {
    if (!ultima || !r) return;
    let vivo = true;
    imagemDaRetrospectiva(r, nome, empresa).then(b => { if (vivo) setImagem(b); }).catch(e => { if (vivo) setAviso(e?.message || 'Não consegui gerar a imagem.'); });
    return () => { vivo = false; };
  }, [ultima, r, nome, empresa]);

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') fechar();
    else if (e.key === 'ArrowRight') ir(1);
    else if (e.key === 'ArrowLeft') ir(-1);
    else if (e.key === 'Tab') {
      const f = [...(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled])') || [])];
      const alvo = e.shiftKey ? f[0] : f[f.length - 1];
      if (f.length && (document.activeElement === alvo || document.activeElement === caixa.current)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    }
  };

  const arquivo = `retrospectiva-leadsage-${ano}.png`;
  const baixar = () => {
    if (!imagem) return;
    const url = URL.createObjectURL(imagem), a = document.createElement('a');
    a.href = url; a.download = arquivo; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    setAviso('Imagem salva neste aparelho.');
  };
  const compartilhar = async () => {
    if (!imagem) return;
    const files = [new File([imagem], arquivo, { type: 'image/png' })];
    if (!navigator.canShare?.({ files })) { baixar(); return; }
    try { await navigator.share({ files }); } catch (e: any) { if (e?.name !== 'AbortError') baixar(); }
  };

  const tom: Tom = !pronta || i === 0 || ultima ? 'noite' : cenas[i - 1].tom;
  const cor = CORES[tom];
  const botao = 'min-h-11 min-w-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current';

  return createPortal(
    <div ref={caixa} role="dialog" aria-modal="true" aria-label={`Retrospectiva ${ano}`} tabIndex={-1} onKeyDown={teclas} data-testid="retrospectiva"
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950 outline-none">
      {pronta && <button type="button" onClick={() => ir(-1)} disabled={i === 0} aria-label="Tela anterior" className={`${botao} hidden sm:grid mr-3 text-white hover:bg-white/10 disabled:opacity-0`}><ChevronLeft className="w-7 h-7" /></button>}
      <div className="relative w-full h-dvh sm:max-w-[430px] sm:h-[min(860px,94dvh)] sm:rounded-3xl overflow-hidden flex flex-col transition-colors duration-500 motion-reduce:transition-none"
        style={{ background: cor.fundo, color: cor.texto, paddingTop: 'env(safe-area-inset-top)' }}>
        {pronta && <Meses r={r!} tom={tom} grande={!ultima && i > 0 && cenas[i - 1].id === 'meses'} fim={ultima} />}

        <div className="relative z-10 px-4 pt-3">
          {pronta && (
            <div className="flex gap-1" aria-hidden="true">
              {Array.from({ length: total }, (_, n) => (
                <span key={n} className="h-1 flex-1 rounded-full overflow-hidden" style={{ background: `${cor.texto}40` }}>
                  <span key={n === i ? `a${i}` : 'f'} className={`block h-full rounded-full ${n === i && !ultima ? 'retro-barra' : ''}`}
                    style={{ background: cor.texto, width: n <= i ? '100%' : 0, animationDuration: `${TEMPO_MS}ms`, animationPlayState: pausado ? 'paused' : 'running' }} />
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between mt-1">
            <span className="flex items-center gap-2 text-sm font-bold"><LogoMark size={24} fundo={tom === 'noite' ? 'escuro' : 'claro'} />LeadSage {ano}</span>
            <span className="flex -mr-2">
              {pronta && !ultima && <button type="button" className={`${botao} grid`} onClick={() => setPausado(p => !p)} aria-label={pausado ? 'Continuar' : 'Pausar'}>{pausado ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}</button>}
              <button type="button" className={`${botao} grid`} onClick={fechar} aria-label="Fechar a retrospectiva"><X className="w-6 h-6" /></button>
            </span>
          </div>
        </div>

        {/* tocar nos lados passa a tela, como nos stories */}
        {pronta && <div className="absolute inset-0 z-0 flex" aria-hidden="true"><div className="w-1/3" data-testid="retro-antes" onClick={() => ir(-1)} /><div className="flex-1" data-testid="retro-depois" onClick={() => ir(1)} /></div>}

        <div aria-live="polite" className={`relative z-[1] flex-1 min-h-0 flex flex-col px-7 ${ultima ? 'overflow-y-auto' : 'justify-center pointer-events-none pb-[24%]'}`}>
          {!r && !erro && <p className="flex items-center gap-3 text-xl font-semibold"><Loader2 className="w-6 h-6 animate-spin" />Juntando o seu ano…</p>}
          {erro && (
            <div className="pointer-events-auto">
              <p className="text-2xl font-bold mb-5">{erro}</p>
              <button type="button" onClick={() => setTentativa(t => t + 1)} className="min-h-12 px-6 rounded-xl bg-white text-slate-900 font-bold">Tentar de novo</button>
            </div>
          )}
          {r?.vazia && (
            <div className="pointer-events-auto">
              <p className="text-4xl font-extrabold leading-tight mb-3">Sua história aqui está só começando</p>
              <p className="text-lg mb-6" style={{ color: cor.suave }}>Ainda não há buscas nem conversas suas em {ano}. Faça a primeira e ela já entra na próxima retrospectiva.</p>
              <button type="button" onClick={() => { fechar(); setViewState('hero'); }} className="min-h-12 px-6 rounded-xl bg-white text-slate-900 font-bold">Fazer uma busca</button>
            </div>
          )}
          {pronta && i === 0 && (
            <div key="abre" className="retro-entra">
              {nome && <p className="text-xl font-semibold mb-2 break-words" style={{ color: cor.suave }}>{nome}</p>}
              <p className="text-5xl min-[360px]:text-6xl font-extrabold leading-[1.02] tracking-tight">Seu {ano} no LeadSage</p>
              <p className="text-xl mt-5" style={{ color: cor.suave }}>Tudo o que você fez este ano, em poucos toques.</p>
            </div>
          )}
          {pronta && i > 0 && !ultima && <CenaDeNumero key={cenas[i - 1].id} c={cenas[i - 1]} />}
          {ultima && (
            <div key="fim" className="retro-entra pt-3 pb-5 my-auto">
              <p className="text-lg font-semibold" style={{ color: cor.suave }}>Seu título de {ano}</p>
              <p className="text-4xl font-extrabold leading-tight text-amber-400">{r!.titulo.nome}</p>
              <p className="mt-1" style={{ color: cor.suave }}>{r!.titulo.motivo}</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 my-6">
                {resumo(r!, empresa).map(q => (
                  <div key={q.rotulo} className="flex flex-col-reverse"><dt className="text-sm" style={{ color: cor.suave }}>{q.rotulo}</dt><dd className="text-3xl font-extrabold leading-tight">{q.valor}</dd></div>
                ))}
              </dl>
              <button type="button" onClick={compartilhar} disabled={!imagem} className="w-full min-h-12 rounded-xl bg-white text-slate-900 font-bold flex items-center justify-center gap-2 disabled:opacity-60">
                {imagem ? <Share2 className="w-5 h-5" /> : <Loader2 className="w-5 h-5 animate-spin" />}Compartilhar meu ano
              </button>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <button type="button" onClick={baixar} disabled={!imagem} className="min-h-11 rounded-xl bg-white/10 font-semibold flex items-center justify-center gap-2 disabled:opacity-60"><Download className="w-4 h-4" />Baixar</button>
                <button type="button" onClick={() => { setAviso(''); setI(0); }} className="min-h-11 rounded-xl bg-white/10 font-semibold flex items-center justify-center gap-2"><RotateCcw className="w-4 h-4" />Ver de novo</button>
              </div>
              <p role="status" className="text-sm mt-3 min-h-5" style={{ color: cor.suave }}>{aviso || 'A imagem mostra só os seus totais, sem dados de clientes.'}</p>
            </div>
          )}
        </div>
      </div>
      {pronta && <button type="button" onClick={() => ir(1)} disabled={ultima} aria-label="Próxima tela" className={`${botao} hidden sm:grid ml-3 text-white hover:bg-white/10 disabled:opacity-0`}><ChevronRight className="w-7 h-7" /></button>}
    </div>, document.body);
};

export default Retrospectiva;
