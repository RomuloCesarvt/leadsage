import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Download, Loader2, Maximize, Music, Pause, Play, RotateCcw, Share2, VolumeX, X } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { ehEmpresa } from '../lib/modoDaConta';
import { MESES, milhar, montarCenas, type Cena, type Posicao, type Retrospectiva as Dados } from '../lib/retrospectiva';
import { FONTES, MONO, PALETAS, SANS, cardDaRetrospectiva, criarTrilha, grao, pintarLuz, type CorDoCard } from '../lib/retrospectivaArte';
import { Logo } from './Logo';

const TEMPO_MS = 8000;
const CHAVE_SOM = 'leadsage_retro_som';
const semAnimacao = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const mono: React.CSSProperties = { fontFamily: MONO };
const ROTULO = 'uppercase tracking-[0.14em] text-[11px] sm:text-xs font-medium text-[#b4c6e4]';
const PILULA = 'min-h-11 min-w-11 px-3 sm:px-4 rounded-full border border-white/15 bg-[#0a1222]/60 text-white text-[11px] font-bold uppercase tracking-[0.12em] inline-flex items-center justify-center gap-2 hover:bg-white/10 transition-colors disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/** Os feixes de luz: uma tela pequena, ampliada, a uns 30 quadros por segundo; parada quando a pessoa pausa. */
const Luz: React.FC<{ cena: number; parada: boolean }> = ({ cena, parada }) => {
  const ref = useRef<HTMLCanvasElement>(null), alvo = useRef(cena), estado = useRef({ cena, t: 0 });
  const [textura] = useState(() => { try { return grao().toDataURL(); } catch { return ''; } });
  alvo.current = cena;
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d');
    if (!c || !x) return;
    const medir = () => { const e = 340 / Math.max(window.innerWidth, window.innerHeight); c.width = Math.max(40, Math.round(window.innerWidth * e)); c.height = Math.max(40, Math.round(window.innerHeight * e)); };
    const pintar = () => pintarLuz(x, c.width, c.height, estado.current.t, estado.current.cena);
    const redimensionar = () => { medir(); pintar(); };
    redimensionar();
    window.addEventListener('resize', redimensionar);
    let quadro = 0, antes = 0;
    const fixa = semAnimacao();
    const passo = (agora: number) => {
      quadro = requestAnimationFrame(passo);
      if (agora - antes < 32) return;
      const dt = Math.min(0.1, (agora - antes) / 1000), s = estado.current; antes = agora;
      const falta = alvo.current - s.cena;
      if (parada && Math.abs(falta) < 0.004) return;
      s.cena += falta * Math.min(1, dt * 2.6);           // a luz se rearranja de uma tela para a outra
      if (!parada) s.t += dt * 1.6;
      pintar();
    };
    if (fixa) { estado.current.cena = cena; pintar(); } else quadro = requestAnimationFrame(passo);
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('resize', redimensionar); };
  }, [parada, semAnimacao() ? cena : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div aria-hidden="true" className="absolute inset-0">
      <canvas ref={ref} className="absolute inset-0 w-full h-full" />
      <div className="absolute inset-0" style={{ backgroundImage: textura ? `url(${textura})` : undefined }} />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(6,11,22,.55),rgba(6,11,22,.12)_60%,rgba(6,11,22,.3))]" />
    </div>
  );
};

/** O número sobe até o valor real. */
const Contador: React.FC<{ valor: number }> = ({ valor }) => {
  const [n, setN] = useState(() => (semAnimacao() ? valor : 0));
  useEffect(() => {
    if (semAnimacao()) { setN(valor); return; }
    let quadro = 0; const ini = performance.now();
    const passo = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - ini) / 1300));
      setN(p === 1 ? valor : valor * (1 - (1 - p) ** 4));
      if (p < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor]);
  return <><span aria-hidden="true" className="tabular-nums">{milhar(n)}</span><span className="sr-only">{milhar(valor)}</span></>;
};

const Negrito: React.FC<{ t: string }> = ({ t }) => <>{t.split('**').map((p, i) => (i % 2 ? <strong key={i} className="font-extrabold">{p}</strong> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;

const Ranking: React.FC<{ titulo: string; linhas: Posicao[]; unidade: [string, string] }> = ({ titulo, linhas, unidade }) => {
  const maior = Math.max(1, ...linhas.map(l => l.total));
  return (
    <div>
      <p className={ROTULO} style={mono}>{titulo}</p>
      <ol className="mt-3 sm:mt-5 [@media(max-height:640px)]:mt-1 space-y-2.5 [@media(max-height:640px)]:space-y-1 sm:space-y-4">
        {linhas.map((l, i) => (
          <li key={l.nome} className="retro-linha" style={{ animationDelay: `${0.35 + i * 0.13}s` }}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={`min-w-0 truncate ${i ? 'text-base sm:text-xl font-light' : 'text-lg sm:text-2xl font-extrabold'}`}>{i + 1}º {l.nome}</span>
              <span className="shrink-0 text-[11px] sm:text-xs uppercase tracking-wider text-[#dbe6f8]" style={mono}>{milhar(l.total)}<span className="max-sm:hidden"> {l.total === 1 ? unidade[0] : unidade[1]}</span></span>
            </div>
            <div className="h-1 mt-1.5" aria-hidden="true">
              <div className="h-px retro-feixe relative" style={{ width: `${Math.max(8, (l.total / maior) * 100)}%`, animationDelay: `${0.45 + i * 0.13}s`, background: `linear-gradient(90deg, transparent, ${i ? '#56b2ff' : '#fbbf24'})` }}>
                <span className={`absolute right-0 top-1/2 -translate-y-1/2 rounded-full ${i ? 'w-1 h-1' : 'w-2 h-2'}`} style={{ background: i ? '#a9d8ff' : '#ffe08a', boxShadow: `0 0 14px 4px ${i ? 'rgba(86,178,255,.55)' : 'rgba(251,191,36,.75)'}` }} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
};

/** Os doze meses como colunas de luz, na altura do que aconteceu de verdade. */
const Meses: React.FC<{ r: Dados }> = ({ r }) => {
  const maior = Math.max(1, ...r.meses);
  return (
    <div className="flex items-end gap-1.5 sm:gap-3 h-[26vh] sm:h-[42vh] max-h-96" role="img" aria-label={r.meses.map((v, i) => `${MESES[i]}: ${milhar(v)}`).join(', ')}>
      {r.meses.map((v, i) => {
        const topo = i + 1 === r.mes_campeao, cor = topo ? '#fbbf24' : '#56b2ff';
        return (
          <div key={i} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
            <div className="w-full retro-coluna rounded-t-sm" style={{ height: `${v ? 4 + (v / maior) * 82 : 1}%`, animationDelay: `${0.25 + i * 0.05}s`, background: `linear-gradient(to top, transparent, ${cor})`, opacity: topo ? 1 : 0.6, borderTop: `2px solid ${topo ? '#fff3cf' : '#d3ebff'}`, boxShadow: topo ? '0 -6px 30px rgba(251,191,36,.6)' : undefined }} />
            <span className={`text-xs ${topo ? 'text-white font-bold' : 'text-[#b4c6e4]'}`} style={mono}>{MESES[i][0].toUpperCase()}</span>
          </div>
        );
      })}
    </div>
  );
};

/** O dia em um relógio de 24 horas: cada traço é uma hora, do tamanho das respostas que chegaram nela. */
const Horas: React.FC<{ r: Dados }> = ({ r }) => {
  const maior = Math.max(1, ...r.horas);
  const ponto = (h: number, raio: number) => { const a = (h / 24) * 2 * Math.PI - Math.PI / 2; return [200 + raio * Math.cos(a), 200 + raio * Math.sin(a)]; };
  return (
    <svg viewBox="0 0 400 400" className="w-full max-w-[min(72vw,30vh)] sm:max-w-[min(26rem,52vh)] mx-auto" role="img" aria-label={`Respostas por hora do dia, com pico às ${r.melhor_hora}h`}>
      <circle cx="200" cy="200" r="98" fill="none" stroke="#56b2ff" strokeOpacity=".45" />
      {r.horas.map((v, h) => {
        const [x1, y1] = ponto(h, 106), [x2, y2] = ponto(h, 110 + (v / maior) * 56), pico = h === r.melhor_hora, comercial = h >= 8 && h < 18;
        return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={pico ? 11 : 8} strokeLinecap="round" stroke={pico ? '#fbbf24' : comercial ? '#8fb4e6' : '#4fd3ff'}
          className="retro-linha" style={{ animationDelay: `${0.2 + h * 0.03}s`, filter: pico ? 'drop-shadow(0 0 8px #fbbf24)' : undefined }} />;
      })}
      {[0, 6, 12, 18].map(h => { const [x, y] = ponto(h, 82); return <text key={h} x={x} y={y + 5} textAnchor="middle" fontSize="14" fill="#c9d8f0" style={mono}>{h}h</text>; })}
      {r.fora_do_horario !== null && r.fora_do_horario > 0 && <>
        <text x="200" y="208" textAnchor="middle" fontSize="50" fontWeight="300" fill="#fff">{r.fora_do_horario}%</text>
        <text x="200" y="232" textAnchor="middle" fontSize="12.5" fill="#c9d8f0" style={mono}>fora do horário</text>
      </>}
    </svg>
  );
};

const Pontos: React.FC<{ total: number; legenda: string }> = ({ total, legenda }) => {
  const n = Math.min(total, 60);
  return (
    <div>
      <p className={ROTULO} style={mono}>{legenda}{total > n ? ` (${n} de ${milhar(total)})` : ''}</p>
      <div className="mt-6 grid grid-cols-10 justify-items-center gap-y-5 sm:gap-y-7 max-w-md" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => <span key={i} className="retro-linha w-2.5 h-2.5 rounded-full bg-[#fff3cf]" style={{ animationDelay: `${0.3 + i * 0.05}s`, boxShadow: `0 0 ${12 + (i * 7) % 14}px ${3 + (i * 5) % 4}px rgba(251,191,36,.7)` }} />)}
      </div>
    </div>
  );
};

const Numeros: React.FC<{ itens: Posicao[] }> = ({ itens }) => (
  <dl className="space-y-5 sm:space-y-9">
    {itens.map((q, i) => (
      <div key={q.nome} className="retro-linha flex flex-col-reverse" style={{ animationDelay: `${0.45 + i * 0.25}s` }}>
        <dt className="text-lg sm:text-2xl font-light">{q.nome}</dt><dd className="text-5xl sm:text-7xl font-extrabold tracking-tight leading-none">{milhar(q.total)}</dd>
      </div>
    ))}
  </dl>
);

const TelaDaCena: React.FC<{ c: Cena; r: Dados }> = ({ c, r }) => {
  const v = c.visual, longo = (c.destaque || '').length;
  const tamanho = c.destaque
    ? longo > 16 ? 'text-[clamp(2.5rem,5vw,5rem)]' : longo > 9 ? 'text-[clamp(2.75rem,5vw,5rem)]' : longo > 5 ? 'text-[clamp(3.5rem,6.4vw,5.9rem)]' : 'text-[clamp(5rem,11vw,11rem)]'
    : (c.numero || 0) >= 10000 ? 'text-[clamp(4.5rem,9vw,9.5rem)]' : 'text-[clamp(5.25rem,12vw,12rem)]';
  return (
    <div className={`grid gap-6 [@media(max-height:640px)]:gap-3 sm:gap-14 items-center ${v ? 'sm:grid-cols-2' : ''}`}>
      <div className="retro-entra min-w-0">
        <p className={ROTULO} style={mono}>{c.rotulo}</p>
        <p className={`retro-brilho font-extrabold tracking-[-0.045em] leading-[0.95] my-2 sm:my-4 break-words ${tamanho}`}>{c.destaque ? c.destaque[0].toUpperCase() + c.destaque.slice(1) : <Contador valor={c.numero || 0} />}</p>
        {c.depois && <p className="text-2xl sm:text-4xl font-extrabold tracking-tight">{c.depois}</p>}
        {c.frase && <p className="mt-2 sm:mt-4 text-lg sm:text-2xl font-light leading-snug max-w-xl"><Negrito t={c.frase} /></p>}
      </div>
      {v && <div className="min-w-0">
        {v.tipo === 'ranking' && <Ranking {...v} />}{v.tipo === 'meses' && <Meses r={r} />}{v.tipo === 'horas' && <Horas r={r} />}
        {v.tipo === 'pontos' && <Pontos {...v} />}{v.tipo === 'numeros' && <Numeros itens={v.itens} />}
      </div>}
    </div>
  );
};

const Final: React.FC<{ r: Dados; nome: string; empresa: boolean; deNovo: () => void }> = ({ r, nome, empresa, deNovo }) => {
  const [cor, setCor] = useState<CorDoCard>('azul');
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [aviso, setAviso] = useState('');
  // a imagem fica pronta antes do toque: o celular só abre o compartilhamento se ele vier direto do clique
  useEffect(() => {
    let vivo = true, url = '';
    cardDaRetrospectiva(r, nome, cor, empresa).then(blob => { if (vivo) { url = URL.createObjectURL(blob); setCard({ blob, url }); } })
      .catch(e => { if (vivo) setAviso(e?.message || 'Não consegui gerar a imagem.'); });
    return () => { vivo = false; if (url) setTimeout(() => URL.revokeObjectURL(url), 10000); };
  }, [r, nome, cor, empresa]);
  const arquivo = `retrospectiva-leadsage-${r.ano}.png`;
  const baixar = () => {
    if (!card) return;
    const a = document.createElement('a');
    a.href = card.url; a.download = arquivo; a.click();
    setAviso('Imagem salva neste aparelho.');
  };
  const compartilhar = async () => {
    if (!card) return;
    const files = [new File([card.blob], arquivo, { type: 'image/png' })];
    if (!navigator.canShare?.({ files })) { baixar(); return; }
    try { await navigator.share({ files }); } catch (e: any) { if (e?.name !== 'AbortError') baixar(); }
  };
  const botao = 'w-full min-h-12 rounded-full font-bold uppercase tracking-[0.12em] text-xs flex items-center justify-center gap-2 disabled:opacity-60 transition-colors';
  return (
    <div className="grid gap-5 lg:gap-12 items-center lg:grid-cols-[1fr_auto_minmax(13rem,17rem)]">
      <div className="retro-entra max-lg:text-center">
        <p className={ROTULO} style={mono}>Seu título de {r.ano}</p>
        <p className="text-3xl lg:text-5xl xl:text-6xl font-extrabold tracking-tight leading-[1.02] mt-1 lg:mt-3 text-amber-300">{r.titulo.nome}</p>
        <p className="mt-1.5 lg:mt-4 text-base lg:text-2xl font-light">{r.titulo.motivo}.</p>
      </div>
      <div className="mx-auto h-[42dvh] lg:h-[66vh] aspect-[9/16] rounded-xl overflow-hidden bg-white/5 grid place-items-center shadow-[0_0_70px_rgba(47,123,255,.4)]">
        {card ? <img src={card.url} alt={`Card da retrospectiva ${r.ano} para compartilhar`} className="w-full h-full object-cover" /> : <Loader2 className="w-7 h-7 animate-spin" />}
      </div>
      <div className="w-full max-w-sm mx-auto">
        <div className="flex items-center gap-2 max-lg:justify-center mb-3 lg:mb-5" role="group" aria-label="Cor do card">
          <span className={`${ROTULO} mr-1`} style={mono}>Cor do card</span>
          {(Object.keys(PALETAS) as CorDoCard[]).map(k => (
            <button key={k} type="button" onClick={() => setCor(k)} aria-label={PALETAS[k].nome} aria-pressed={cor === k} className="w-11 h-11 grid place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-white">
              <span className={`w-7 h-7 rounded-full ${cor === k ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0f1d38]' : ''}`} style={{ background: PALETAS[k].amostra }} />
            </button>
          ))}
        </div>
        <div className="space-y-2 lg:space-y-3" style={mono}>
          <button type="button" onClick={compartilhar} disabled={!card} className={`${botao} bg-white text-[#0a1222] hover:bg-blue-50`}><Share2 className="w-4 h-4" />Compartilhar</button>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 lg:gap-3">
            <button type="button" onClick={baixar} disabled={!card} className={`${botao} border border-white/30 bg-[#0a1222]/60 hover:bg-white/10`}><Download className="w-4 h-4" />Baixar</button>
            <button type="button" onClick={deNovo} className={`${botao} border border-white/30 bg-[#0a1222]/60 hover:bg-white/10`}><RotateCcw className="w-4 h-4" />Ver de novo</button>
          </div>
        </div>
        <p role="status" className="text-sm mt-3 min-h-5 text-[#c9d8f0] max-lg:text-center">{aviso || 'O card não mostra dados de clientes.'}</p>
      </div>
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
  const [som, setSom] = useState(() => { try { return localStorage.getItem(CHAVE_SOM) !== '0'; } catch { return true; } });
  const caixa = useRef<HTMLDivElement>(null);
  const trilha = useRef<ReturnType<typeof criarTrilha>>(null);

  useEffect(() => {
    if (document.querySelector(`link[href="${FONTES}"]`)) return;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONTES; document.head.appendChild(l);
  }, []);

  useEffect(() => {
    let vivo = true;
    setErro('');
    api.retrospectiva(ano)
      .then(d => { if (vivo) { if (Array.isArray(d?.meses)) setR(d); else setErro('Não consegui montar a sua retrospectiva agora.'); } })
      .catch((e: any) => { if (vivo) setErro(e?.message || 'Não consegui montar a sua retrospectiva agora.'); });
    return () => { vivo = false; };
  }, [ano, tentativa]);

  const cenas = r ? montarCenas(r, empresa) : [];
  const total = cenas.length + 2;                       // abertura + números + card
  const pronta = !!r && !r.vazia;
  const ultima = pronta && i === total - 1;
  const ir = useCallback((passo: number) => setI(a => Math.min(total - 1, Math.max(0, a + passo))), [total]);

  useEffect(() => {
    if (!pronta || pausado || ultima) return;
    const t = setTimeout(() => ir(1), TEMPO_MS);
    return () => clearTimeout(t);
  }, [i, pronta, pausado, ultima, ir]);

  // a música só toca com a retrospectiva na frente: para na pausa, em outra aba e ao sair
  useEffect(() => {
    if (!pronta) return;
    const conferir = () => {
      if (som && !pausado && !document.hidden) { try { trilha.current ||= criarTrilha(); trilha.current?.tocar(); } catch { /* sem som */ } } else trilha.current?.pausar();
    };
    conferir();
    document.addEventListener('visibilitychange', conferir);
    return () => document.removeEventListener('visibilitychange', conferir);
  }, [som, pausado, pronta]);
  useEffect(() => () => { trilha.current?.fechar(); trilha.current = null; }, []);
  const trocarSom = () => setSom(s => { try { localStorage.setItem(CHAVE_SOM, s ? '0' : '1'); } catch { /* sem armazenamento */ } return !s; });

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null, rolagem = document.body.style.overflow, el = caixa.current;
    document.body.style.overflow = 'hidden';
    el?.focus();
    return () => { document.body.style.overflow = rolagem; if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => undefined); antes?.focus?.(); };
  }, []);
  const telaCheia = () => { (document.fullscreenElement ? document.exitFullscreen() : caixa.current?.requestFullscreen?.())?.catch?.(() => undefined); };

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') fechar();
    else if (e.key === 'ArrowRight') ir(1);
    else if (e.key === 'ArrowLeft') ir(-1);
    else if (e.key === 'Tab') {
      const f = [...(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled])') || [])].filter(b => b.offsetParent !== null);
      const alvo = e.shiftKey ? f[0] : f[f.length - 1];
      if (f.length && (document.activeElement === alvo || document.activeElement === caixa.current)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    }
  };

  return createPortal(
    <div ref={caixa} role="dialog" aria-modal="true" aria-label={`Retrospectiva ${ano}`} tabIndex={-1} onKeyDown={teclas} data-testid="retrospectiva"
      className="fixed inset-0 z-[300] overflow-hidden bg-[#0a1222] text-white outline-none" style={{ fontFamily: SANS }}>
      <Luz cena={i} parada={pausado} />

      {/* tocar nos lados passa a tela, como nos stories */}
      {pronta && !ultima && <div className="absolute inset-0 flex" aria-hidden="true"><div className="w-1/3" onClick={() => ir(-1)} /><div className="flex-1" onClick={() => ir(1)} /></div>}

      <div className="relative h-full max-w-6xl mx-auto px-5 sm:px-10 flex flex-col pointer-events-none" style={{ paddingTop: 'calc(.75rem + env(safe-area-inset-top))', paddingBottom: 'calc(.75rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between gap-2 pointer-events-auto" style={mono}>
          <div className="flex gap-2">
            {pronta && <>
              <button type="button" className={PILULA} onClick={() => ir(-1)} disabled={i === 0} aria-label="Tela anterior"><ArrowLeft className="w-4 h-4" /><span className="max-md:hidden">Anterior</span></button>
              <button type="button" className={PILULA} onClick={() => ir(1)} disabled={ultima} aria-label="Próxima tela"><span className="max-md:hidden">Próxima</span><ArrowRight className="w-4 h-4" /></button>
            </>}
          </div>
          <div className="flex gap-2">
            {pronta && <>
              <button type="button" className={PILULA} onClick={trocarSom} aria-pressed={som} aria-label="Música">{som ? <Music className="w-4 h-4 text-amber-300" /> : <VolumeX className="w-4 h-4" />}<span className="max-md:hidden">Música</span></button>
              <button type="button" className={PILULA} onClick={() => setPausado(p => !p)} aria-label={pausado ? 'Continuar' : 'Pausar'}>{pausado ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}</button>
              {document.fullscreenEnabled && <button type="button" className={`${PILULA} max-md:hidden`} onClick={telaCheia}><Maximize className="w-4 h-4" />Tela cheia</button>}
            </>}
            <button type="button" className={PILULA} onClick={fechar} aria-label="Sair da retrospectiva"><span className="max-md:hidden">Sair</span><X className="w-4 h-4" /></button>
          </div>
        </div>

        {pronta && (
          <div className="mt-4 sm:mt-6">
            <div className="flex gap-1.5" aria-hidden="true">
              {Array.from({ length: total }, (_, n) => (
                <span key={n} className="h-0.5 flex-1 bg-white/25 overflow-hidden">
                  <span key={n === i ? `a${i}` : 'f'} className={`block h-full bg-white ${n === i && !ultima ? 'retro-barra' : ''}`} style={{ width: n <= i ? '100%' : 0, animationDuration: `${TEMPO_MS}ms`, animationPlayState: pausado ? 'paused' : 'running' }} />
                </span>
              ))}
            </div>
            <div className="mt-3 flex items-start justify-between gap-4">
              <p className={`${ROTULO} min-w-0`} style={mono}><span className="block truncate">{nome ? `${nome} · ` : ''}{ano}</span>{String(i + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</p>
              <Logo size={24} fundo="escuro" texto="text-lg" className="shrink-0" />
            </div>
          </div>
        )}

        <div aria-live="polite" className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden retro-sem-barra flex flex-col py-3 -mx-5 px-5 sm:-mx-10 sm:px-10 ${ultima || !pronta ? 'pointer-events-auto' : ''}`}>
          <div className="my-auto w-full">
            {!r && !erro && <p className="flex items-center gap-3 text-2xl font-light"><Loader2 className="w-6 h-6 animate-spin" />Juntando o seu ano…</p>}
            {erro && <><p className="text-3xl font-extrabold mb-6 max-w-xl">{erro}</p><button type="button" onClick={() => setTentativa(t => t + 1)} className="min-h-12 px-7 rounded-full bg-white text-[#0a1222] font-bold">Tentar de novo</button></>}
            {r?.vazia && (
              <div className="retro-entra max-w-2xl">
                <p className="text-5xl sm:text-7xl font-extrabold tracking-tight leading-none">Sua história aqui está só começando</p>
                <p className="text-xl font-light my-6">Ainda não há buscas nem conversas suas em {ano}. Faça a primeira e ela já entra na próxima retrospectiva.</p>
                <button type="button" onClick={() => { fechar(); setViewState('hero'); }} className="min-h-12 px-7 rounded-full bg-white text-[#0a1222] font-bold">Fazer uma busca</button>
              </div>
            )}
            {pronta && i === 0 && (
              <div key="abre" className="grid gap-6 sm:gap-10 items-center md:grid-cols-[auto_1fr]">
                <div className="retro-entra"><p className="retro-brilho text-[clamp(7.5rem,20vw,17rem)] font-extrabold tracking-[-0.06em] leading-[0.85] -ml-1">{ano}</p></div>
                <div className="retro-entra min-w-0">
                  <p className="text-4xl sm:text-5xl font-light">{nome ? 'Oi,' : 'Oi!'}</p>
                  {nome && <p className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight break-words">{nome}</p>}
                  <p className="mt-3 sm:mt-5 text-xl sm:text-2xl font-light max-w-sm">Este foi o seu ano no LeadSage, contado em números.</p>
                </div>
              </div>
            )}
            {pronta && i > 0 && !ultima && <TelaDaCena key={cenas[i - 1].id} c={cenas[i - 1]} r={r!} />}
            {ultima && <Final r={r!} nome={nome} empresa={empresa} deNovo={() => setI(0)} />}
          </div>
        </div>
      </div>
    </div>, document.body);
};

export default Retrospectiva;
