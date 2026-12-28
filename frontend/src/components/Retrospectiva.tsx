import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Check, Download, FolderOpen, Loader2, Music, Pause, Play, RotateCcw, Share2, VolumeX, X } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { ehEmpresa } from '../lib/modoDaConta';
import { MESES, milhar, montarCenas, type Cena, type Posicao, type Retrospectiva as Dados } from '../lib/retrospectiva';
import { FONTES, SANS, TEMAS, cardDaRetrospectiva, pintarMapa, type Tema } from '../lib/retrospectivaArte';
import { FAIXA, guardarMusica, lerMusica, tocarArquivo, tocarFaixa, type Som } from '../lib/retrospectivaMusica';
import { LogoMark } from './Logo';

const TEMPO_MS = 8000;
const CHAVE_SOM = 'leadsage_retro_som';
type Musica = 'leadsage' | 'minha' | 'nenhuma';
const semAnimacao = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const REDONDO = 'w-11 h-11 shrink-0 rounded-full border border-white/15 bg-[#0c1528]/80 text-white grid place-items-center hover:bg-[#1a2a4c] transition-colors disabled:opacity-40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current';

/** O mapa do LeadSage: a cada tela a câmera anda até a próxima parada. */
const Mapa: React.FC<{ cena: number; parado: boolean }> = ({ cena, parado }) => {
  const ref = useRef<HTMLCanvasElement>(null), alvo = useRef(cena), estado = useRef({ cena, t: 0 });
  alvo.current = cena;
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d');
    if (!c || !x) return;
    const pintar = () => pintarMapa(x, c.width, c.height, estado.current.cena, 'noite', estado.current.t);
    const medir = () => { const e = Math.min(1.5, window.devicePixelRatio || 1); c.width = Math.round(window.innerWidth * e); c.height = Math.round(window.innerHeight * e); pintar(); };
    medir();
    window.addEventListener('resize', medir);
    let quadro = 0, antes = 0;
    const passo = (agora: number) => {
      quadro = requestAnimationFrame(passo);
      const s = estado.current, falta = alvo.current - s.cena, andando = Math.abs(falta) > 0.002;
      if ((!andando && parado) || (!andando && agora - antes < 40)) return;       // andando, tudo; parado na tela, uns 25 quadros
      const dt = Math.min(0.05, (agora - antes) / 1000); antes = agora;
      s.cena = andando ? s.cena + falta * Math.min(1, dt * 3.2) : alvo.current;
      if (!parado) s.t += dt;
      pintar();
    };
    if (semAnimacao()) { estado.current.cena = cena; pintar(); } else quadro = requestAnimationFrame(passo);
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('resize', medir); };
  }, [parado, semAnimacao() ? cena : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 w-full h-full" />;
};

/** Os números menores sobem até o valor real. */
const Contador: React.FC<{ valor: number; atraso?: number }> = ({ valor, atraso = 0 }) => {
  const [n, setN] = useState(() => (semAnimacao() ? valor : 0));
  useEffect(() => {
    if (semAnimacao()) { setN(valor); return; }
    let quadro = 0; const ini = performance.now() + atraso * 1000;
    const passo = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - ini) / 1900));
      setN(p === 1 ? valor : valor * (1 - (1 - p) ** 4));
      if (p < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor, atraso]);
  return <><span aria-hidden="true" className="tabular-nums">{milhar(n)}</span><span className="sr-only">{milhar(valor)}</span></>;
};

/** O número grande gira casa por casa, como um hodômetro; em palavras, as letras entram uma a uma. */
const Rolo: React.FC<{ texto: string }> = ({ texto }) => {
  if (semAnimacao()) return <>{texto}</>;
  let k = 0;
  return (
    <>
      <span className="sr-only">{texto}</span>
      <span aria-hidden="true" className="retro-vivo block">
        {texto.split(' ').map((palavra, p) => (
          <React.Fragment key={p}>{p > 0 && ' '}<span className="inline-block whitespace-nowrap">
            {[...palavra].map((l, i) => {
              const ordem = k++, d = Number(l);
              if (!/\d/.test(l)) return <span key={i} className="retro-letra inline-block" style={{ animationDelay: `${0.1 + ordem * 0.045}s` }}>{l}</span>;
              const voltas = 10 * (ordem < 2 ? 1 : 2) + d;
              return (
                <span key={i} className="retro-casa inline-block overflow-hidden align-top h-[1em] leading-[1] tabular-nums">
                  <span className="retro-rolo block" style={{ '--fim': `${-voltas}em`, animationDuration: `${1.5 + ordem * 0.35}s` } as React.CSSProperties}>
                    {Array.from({ length: voltas + 1 }, (_, n) => <span key={n} className="block h-[1em] leading-[1]">{n % 10}</span>)}
                  </span>
                </span>
              );
            })}
          </span></React.Fragment>
        ))}
      </span>
    </>
  );
};

const Negrito: React.FC<{ t: string }> = ({ t }) => <>{t.split('**').map((p, i) => (i % 2 ? <strong key={i} className="font-extrabold">{p}</strong> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;

/** O painel por cima do mapa: é nele que ficam os gráficos. */
const Balao: React.FC<{ titulo?: string; children: React.ReactNode }> = ({ titulo, children }) => (
  <div className="retro-flutua relative border border-white/12 bg-[#0c1528]/85 rounded-2xl p-4 sm:p-7 [@media(max-height:640px)]:p-3.5">
    {titulo && <p className="text-sm sm:text-base font-medium text-[#b6c3dc] mb-3 sm:mb-5 [@media(max-height:640px)]:mb-1.5">{titulo}</p>}
    {children}
  </div>
);

const Ranking: React.FC<{ linhas: Posicao[]; unidade: [string, string] }> = ({ linhas, unidade }) => {
  const maior = Math.max(1, ...linhas.map(l => l.total));
  return (
    <ol className="space-y-2.5 sm:space-y-4 [@media(max-height:640px)]:space-y-1">
      {linhas.map((l, i) => (
        <li key={l.nome} className="retro-linha max-sm:[@media(max-height:640px)]:nth-5:hidden" style={{ animationDelay: `${0.25 + i * 0.1}s` }}>
          <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-lg">
            <span className={`min-w-0 truncate ${i ? 'font-medium' : 'font-extrabold'}`}>{l.nome}</span>
            <span className="shrink-0 font-bold tabular-nums"><Contador valor={l.total} atraso={0.25 + i * 0.1} /><span className="sr-only"> {l.total === 1 ? unidade[0] : unidade[1]}</span></span>
          </div>
          <div className={`retro-feixe h-1.5 sm:h-2 mt-1.5 rounded-full ${i ? 'bg-blue-500' : 'bg-amber-400'}`} style={{ width: `${Math.max(3, (l.total / maior) * 100)}%`, animationDelay: `${0.3 + i * 0.1}s` }} />
        </li>
      ))}
    </ol>
  );
};

/** As barras do logo com dados de verdade: a mais alta sai em âmbar. */
const Barras: React.FC<{ valores: number[]; rotulos: string[]; nomes: string[]; topo: number }> = ({ valores, rotulos, nomes, topo }) => {
  const maior = Math.max(1, ...valores);
  return (
    <div className="flex items-end gap-1 sm:gap-1.5 h-[24vh] sm:h-[38vh] max-sm:[@media(max-height:640px)]:h-[19vh] max-h-80" role="img" aria-label={valores.map((v, i) => `${nomes[i]}: ${milhar(v)}`).join(', ')}>
      {valores.map((v, i) => (
        <div key={i} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center">
          <div className="w-full flex-1 min-h-0 pt-7 flex flex-col justify-end"><div className="w-full h-full flex flex-col justify-end relative">
          {i === topo && <span className="absolute left-1/2 -translate-x-1/2 text-sm sm:text-lg leading-none font-extrabold whitespace-nowrap" style={{ bottom: `calc(${3 + (v / maior) * 96}% + 6px)` }}><Contador valor={v} atraso={0.3} /></span>}
          <div className={`w-full retro-coluna rounded-sm ${i === topo ? 'bg-amber-400 retro-topo' : v ? 'bg-blue-500' : 'bg-white/20'}`} style={{ height: `${v ? 3 + (v / maior) * 96 : 1.5}%`, animationDelay: `${0.2 + i * (0.6 / valores.length)}s` }} />
          </div></div>
          <span className={`h-5 mt-1 text-xs whitespace-nowrap ${i === topo ? 'font-extrabold' : 'text-[#b6c3dc]'}`}>{rotulos[i]}</span>
        </div>
      ))}
    </div>
  );
};

/** Um pino fincado por negócio, reunião ou serviço. */
const Pinos: React.FC<{ total: number }> = ({ total }) => {
  const n = Math.min(total, 40), lado = n <= 6 ? 'w-16 sm:w-24' : n <= 15 ? 'w-11 sm:w-16' : 'w-7 sm:w-10';
  return (
    <div className="flex flex-wrap gap-2 sm:gap-3" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <span key={i} className={`retro-finca ${lado}`} style={{ animationDelay: `${0.25 + i * 0.06}s` }}><LogoMark size={48} fundo="escuro" className={`w-full h-auto retro-flutua ${i % 2 ? '[animation-delay:-3s]' : ''}`} /></span>)}
    </div>
  );
};

const Numeros: React.FC<{ itens: Posicao[] }> = ({ itens }) => (
  <dl className="divide-y divide-white/12">
    {itens.map((q, i) => (
      <div key={q.nome} className="retro-linha flex flex-col-reverse py-3 sm:py-5 first:pt-0 last:pb-0" style={{ animationDelay: `${0.3 + i * 0.18}s` }}>
        <dt className="text-base sm:text-xl font-medium text-[#b6c3dc]">{q.nome}</dt><dd className="text-4xl sm:text-6xl font-extrabold tracking-tight"><Contador valor={q.total} atraso={0.3 + i * 0.18} /></dd>
      </div>
    ))}
  </dl>
);

const HORAS = Array.from({ length: 24 }, (_, h) => h);

const TelaDaCena: React.FC<{ c: Cena; r: Dados }> = ({ c, r }) => {
  const v = c.visual, longo = Math.max(0, ...(c.destaque || '').split(' ').map(q => q.length)), muito = (c.destaque || '').length > 16;
  const tamanho = c.destaque
    ? muito || longo > 9 ? 'text-[clamp(2.4rem,4.6vw,4.4rem)]' : longo > 5 ? 'text-[clamp(3.1rem,6vw,5.6rem)]' : 'text-[clamp(4.5rem,10vw,9.5rem)]'
    : (c.numero || 0) >= 10000 ? 'text-[clamp(4rem,8.4vw,8.5rem)]' : 'text-[clamp(4.75rem,11vw,10.5rem)]';
  return (
    <div className={`grid gap-6 [@media(max-height:640px)]:gap-3 sm:gap-14 items-center ${v ? 'sm:grid-cols-2' : ''}`}>
      <div className="retro-entra min-w-0">
        <p className="text-base sm:text-xl font-medium text-[#b6c3dc]">{c.rotulo}</p>
        <p className={`font-extrabold tracking-[-0.045em] leading-[1] retro-brilho my-1 sm:my-3 [@media(max-height:640px)]:my-0.5 max-sm:[@media(max-height:640px)]:text-5xl break-words ${tamanho}`}><Rolo texto={c.destaque ? c.destaque[0].toUpperCase() + c.destaque.slice(1) : milhar(c.numero || 0)} /></p>
        {c.depois && <p className="text-2xl sm:text-4xl font-extrabold tracking-tight">{c.depois}</p>}
        {c.frase && <p className="mt-2 sm:mt-4 text-base sm:text-xl max-sm:[@media(max-height:640px)]:text-[15px] max-sm:[@media(max-height:640px)]:mt-1 font-medium leading-snug max-w-lg text-[#b6c3dc]"><Negrito t={c.frase} /></p>}
      </div>
      {v && <div className="min-w-0 pb-3">
        {v.tipo === 'ranking' && <Balao titulo={v.titulo}><Ranking {...v} /></Balao>}
        {v.tipo === 'meses' && <Balao titulo={r.serie === 'mensagens' ? 'Mensagens por mês' : 'Negócios encontrados por mês'}><Barras valores={r.meses} rotulos={MESES.map(m => m[0].toUpperCase())} nomes={MESES} topo={(r.mes_campeao || 1) - 1} /></Balao>}
        {v.tipo === 'horas' && <Balao titulo="Mensagens recebidas por hora"><Barras valores={r.horas} rotulos={HORAS.map(h => (h % 6 ? '' : `${h}h`))} nomes={HORAS.map(h => `${h}h`)} topo={r.melhor_hora ?? 0} /></Balao>}
        {v.tipo === 'pontos' && <Balao titulo={`${v.legenda}${v.total > 40 ? ` (40 de ${milhar(v.total)})` : ''}`}><Pinos total={v.total} /></Balao>}
        {v.tipo === 'numeros' && <Balao><Numeros itens={v.itens} /></Balao>}
      </div>}
    </div>
  );
};

const Final: React.FC<{ r: Dados; nome: string; empresa: boolean; deNovo: () => void }> = ({ r, nome, empresa, deNovo }) => {
  const [cor, setCor] = useState<Tema>('noite');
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
  const botao = 'w-full min-h-12 rounded-xl font-bold text-[15px] flex items-center justify-center gap-2 disabled:opacity-60 transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white';
  return (
    <div className="grid gap-4 lg:gap-12 items-center lg:grid-cols-[1fr_auto_minmax(14rem,18rem)]">
      <div className="retro-entra max-lg:text-center">
        <p className="text-base lg:text-xl font-medium text-[#b6c3dc]">Em {r.ano}, você foi</p>
        <p className="text-3xl lg:text-5xl xl:text-6xl font-extrabold tracking-tight leading-[1.05] mt-1 lg:mt-3 retro-brilho">{r.titulo.nome}</p>
        <p className="mt-1 lg:mt-4 text-base lg:text-xl font-medium text-[#b6c3dc]">{r.titulo.motivo}.</p>
      </div>
      <div className="mx-auto h-[42dvh] lg:h-[64vh] aspect-[9/16] rounded-2xl overflow-hidden border border-white/20 bg-[#0c1528] grid place-items-center">
        {card ? <img src={card.url} alt={`Card da retrospectiva ${r.ano} para compartilhar`} className="w-full h-full object-cover" /> : <Loader2 className="w-7 h-7 animate-spin" />}
      </div>
      <div className="w-full max-w-sm mx-auto">
        <div className="flex items-center gap-1 max-lg:justify-center mb-2 lg:mb-5" role="group" aria-label="Cor do card">
          <span className="text-[15px] font-bold mr-1">Cor do card</span>
          {(Object.keys(TEMAS) as Tema[]).map(k => (
            <button key={k} type="button" onClick={() => setCor(k)} aria-label={TEMAS[k].nome} aria-pressed={cor === k} className="w-11 h-11 grid place-items-center rounded-full focus-visible:outline-3 focus-visible:outline-white">
              <span className={`w-7 h-7 rounded-full border border-white/40 ${cor === k ? 'ring-2 ring-white ring-offset-3 ring-offset-[#0c1528]' : ''}`} style={{ background: TEMAS[k].chao }} />
            </button>
          ))}
        </div>
        <div className="space-y-2 lg:space-y-3">
          <button type="button" onClick={compartilhar} disabled={!card} className={`${botao} bg-white text-slate-900 hover:bg-slate-200`}><Share2 className="w-4 h-4" />Compartilhar</button>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 lg:gap-3">
            <button type="button" onClick={baixar} disabled={!card} className={`${botao} border border-white/20 bg-[#0c1528]/80 hover:bg-[#1a2a4c]`}><Download className="w-4 h-4" />Baixar</button>
            <button type="button" onClick={deNovo} className={`${botao} border border-white/20 bg-[#0c1528]/80 hover:bg-[#1a2a4c]`}><RotateCcw className="w-4 h-4" />Ver de novo</button>
          </div>
        </div>
        <p role="status" className="text-sm mt-2 min-h-5 text-[#b6c3dc] max-lg:text-center">{aviso || 'O card não mostra dados de clientes.'}</p>
      </div>
    </div>
  );
};

/** Escolher a música: a do LeadSage, um arquivo do aparelho ou nenhuma. */
const MenuDaMusica: React.FC<{ musica: Musica; arquivo: File | null; escolher: (m: Musica) => void; trocar: (f: File) => void; aviso: string }> = ({ musica, arquivo, escolher, trocar, aviso }) => {
  const entrada = useRef<HTMLInputElement>(null);
  const item = 'w-full min-h-12 px-3 rounded-xl flex items-center gap-3 text-left text-[15px] font-medium hover:bg-white/10 focus-visible:outline-3 focus-visible:outline-white';
  const opcao = (m: Musica, nome: string, Icone: typeof Music) => (
    <button type="button" className={item} aria-pressed={musica === m} onClick={() => escolher(m)}><Icone className="w-4 h-4 shrink-0 text-blue-300" /><span className="flex-1 min-w-0 truncate">{nome}</span>{musica === m && <Check className="w-4 h-4 shrink-0 text-blue-300" />}</button>
  );
  return (
    <div data-testid="menu-musica" className="absolute right-0 top-13 z-10 w-72 max-w-[calc(100vw-2.5rem)] p-2 rounded-2xl border border-white/15 bg-[#0c1528] shadow-[0_18px_50px_rgba(0,0,0,.5)]">
      {opcao('leadsage', FAIXA.nome, Music)}
      {arquivo && opcao('minha', arquivo.name || 'Minha música', Music)}
      <button type="button" className={item} onClick={() => entrada.current?.click()}><FolderOpen className="w-4 h-4 shrink-0 text-blue-300" />{arquivo ? 'Trocar a minha música' : 'Usar uma música minha'}</button>
      {opcao('nenhuma', 'Sem música', VolumeX)}
      <input ref={entrada} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) trocar(f); }} />
      <p role="status" className="px-3 pt-1 pb-2 text-[13px] text-[#b6c3dc]">{aviso || 'A sua música fica só neste aparelho.'}</p>
      <p className="px-3 pt-2 pb-2 border-t border-white/10 text-[13px] text-[#b6c3dc]">“<a href={FAIXA.pagina} target="_blank" rel="noreferrer" className="underline">{FAIXA.nome}</a>”, de {FAIXA.artista}. Licença <a href={FAIXA.licenca} target="_blank" rel="noreferrer" className="underline">CC BY 4.0</a>.</p>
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
  const [musica, setMusica] = useState<Musica>(() => { try { const v = localStorage.getItem(CHAVE_SOM); return v === '0' ? 'nenhuma' : v === 'minha' ? 'minha' : 'leadsage'; } catch { return 'leadsage'; } });
  const [arquivo, setArquivo] = useState<File | null | undefined>(undefined);        // undefined: ainda lendo do aparelho
  const [menu, setMenu] = useState(false);
  const [avisoMusica, setAvisoMusica] = useState('');
  const caixa = useRef<HTMLDivElement>(null);
  const trilha = useRef<Som | null>(null);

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

  const escolher = useCallback((m: Musica) => { setMusica(m); setAvisoMusica(''); try { localStorage.setItem(CHAVE_SOM, m === 'nenhuma' ? '0' : m === 'minha' ? 'minha' : '1'); } catch { /* sem armazenamento */ } }, []);
  const trocar = async (f: File) => { setArquivo(f); escolher('minha'); if (!(await guardarMusica(f))) setAvisoMusica('Tocando agora, mas não consegui guardar para a próxima vez.'); };
  useEffect(() => { lerMusica().then(f => setArquivo(a => a || f)); }, []);

  // uma trilha por escolha; a do LeadSage também cobre quem escolheu um arquivo que não existe mais neste aparelho
  const minha = musica === 'minha' && arquivo ? arquivo : null;
  const espera = musica === 'minha' && arquivo === undefined;
  useEffect(() => {
    if (!pronta || musica === 'nenhuma' || espera) return;
    try { trilha.current = minha ? tocarArquivo(minha, () => { escolher('leadsage'); setAvisoMusica('Não consegui tocar esse arquivo. Tente um MP3.'); }) : tocarFaixa(); } catch { trilha.current = null; }
    return () => { trilha.current?.fechar(); trilha.current = null; };
  }, [pronta, musica, minha, espera, escolher]);
  // só toca com a retrospectiva na frente: para na pausa, em outra aba e ao sair
  useEffect(() => {
    const conferir = () => { if (!pausado && !document.hidden) trilha.current?.tocar(); else trilha.current?.pausar(); };
    conferir();
    document.addEventListener('visibilitychange', conferir);
    return () => document.removeEventListener('visibilitychange', conferir);
  }, [pausado, pronta, musica, minha, espera]);

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null, rolagem = document.body.style.overflow, el = caixa.current;
    document.body.style.overflow = 'hidden';
    el?.focus();
    return () => { document.body.style.overflow = rolagem; antes?.focus?.(); };
  }, []);
  // o botão que tinha o foco pode sumir de uma tela para a outra: sem isto as setas e o Esc param de responder
  useEffect(() => { if (document.activeElement === document.body) caixa.current?.focus(); }, [i, menu]);

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { if (menu) setMenu(false); else fechar(); }
    else if (e.key === 'ArrowRight') ir(1);
    else if (e.key === 'ArrowLeft') ir(-1);
    else if (e.key === 'Tab') {
      const f = [...(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled])') || [])].filter(b => b.offsetParent !== null);
      const alvo = e.shiftKey ? f[0] : f[f.length - 1];
      if (f.length && (document.activeElement === alvo || document.activeElement === caixa.current)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    }
  };

  const de = (i / (total - 1)) * 100, ate = (Math.min(i + 1, total - 1) / (total - 1)) * 100;

  return createPortal(
    <div ref={caixa} role="dialog" aria-modal="true" aria-label={`Retrospectiva ${ano}`} tabIndex={-1} onKeyDown={teclas} data-testid="retrospectiva"
      className={`fixed inset-0 z-[300] overflow-hidden outline-none ${pausado ? 'retro-parada' : ''}`} style={{ fontFamily: SANS, color: TEMAS.noite.texto, background: TEMAS.noite.chao }}>
      <Mapa cena={pronta ? i : 0} parado={pausado} />

      {/* tocar nos lados passa a tela, como nos stories */}
      {pronta && !ultima && <div className="absolute inset-0 flex" aria-hidden="true"><div className="w-1/3" onClick={() => ir(-1)} /><div className="flex-1" onClick={() => ir(1)} /></div>}

      <div className="relative h-full max-w-6xl mx-auto px-5 sm:px-10 flex flex-col pointer-events-none" style={{ paddingTop: 'calc(.75rem + env(safe-area-inset-top))', paddingBottom: 'calc(.75rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between gap-3 pointer-events-auto">
          <p className="min-w-0 flex items-center gap-2.5 font-extrabold text-lg leading-tight">
            <LogoMark size={36} fundo="escuro" className="shrink-0" />
            <span className="min-w-0 max-[359px]:hidden"><span className="block">LeadSage</span>{nome && i > 0 && <span className="block truncate text-sm font-medium text-[#b6c3dc]">{nome}</span>}</span>
          </p>
          <div className="relative flex gap-2 shrink-0">
            {pronta && <>
              <button type="button" className={REDONDO} onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-label="Música">{musica === 'nenhuma' ? <VolumeX className="w-5 h-5" /> : <Music className="w-5 h-5" />}</button>
              {!ultima && <button type="button" className={REDONDO} onClick={() => setPausado(p => !p)} aria-label={pausado ? 'Continuar' : 'Pausar'}>{pausado ? <Play className="w-5 h-5 fill-current" /> : <Pause className="w-5 h-5 fill-current" />}</button>}
              {menu && <MenuDaMusica musica={musica === 'minha' && arquivo === null ? 'leadsage' : musica} arquivo={arquivo || null} escolher={escolher} trocar={trocar} aviso={avisoMusica} />}
            </>}
            <button type="button" className={REDONDO} onClick={fechar} aria-label="Sair da retrospectiva"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div aria-live="polite" className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden retro-sem-barra flex flex-col py-3 -mx-5 px-5 sm:-mx-10 sm:px-10 ${ultima || !pronta ? 'pointer-events-auto' : ''}`}>
          <div className="my-auto w-full">
            {!r && !erro && <p className="flex items-center gap-3 text-2xl font-medium"><Loader2 className="w-6 h-6 animate-spin" />Juntando o seu ano…</p>}
            {erro && <><p className="text-3xl font-extrabold mb-6 max-w-xl">{erro}</p><button type="button" onClick={() => setTentativa(t => t + 1)} className="min-h-12 px-7 rounded-full bg-white text-slate-900 font-bold">Tentar de novo</button></>}
            {r?.vazia && (
              <div className="retro-entra max-w-2xl">
                <p className="text-5xl sm:text-7xl font-extrabold tracking-tight leading-none">Sua história aqui está só começando</p>
                <p className="text-xl font-medium my-6">Ainda não há buscas nem conversas suas em {ano}. Faça a primeira e ela já entra na próxima retrospectiva.</p>
                <button type="button" onClick={() => { fechar(); setViewState('hero'); }} className="min-h-12 px-7 rounded-full bg-white text-slate-900 font-bold">Fazer uma busca</button>
              </div>
            )}
            {pronta && i === 0 && (
              <div key="abre" className="grid gap-4 sm:gap-12 items-center sm:grid-cols-[1fr_auto]">
                <div className="retro-entra min-w-0 max-sm:order-2">
                  <p className="text-xl sm:text-3xl font-medium break-words text-[#b6c3dc]">{nome ? `Oi, ${nome}` : 'Oi!'}</p>
                  <p className="text-[clamp(6rem,17vw,14rem)] font-extrabold tracking-[-0.06em] leading-[0.95] retro-brilho -ml-1"><Rolo texto={String(ano)} /></p>
                  <p className="mt-2 sm:mt-4 text-xl sm:text-3xl font-medium max-w-lg leading-snug">Seu ano no LeadSage, em números.</p>
                </div>
                <div className="retro-finca max-sm:order-1 w-20 sm:w-[min(34vh,17rem)]" aria-hidden="true"><LogoMark size={48} fundo="escuro" className="w-full h-auto retro-flutua" /></div>
              </div>
            )}
            {pronta && i > 0 && !ultima && <TelaDaCena key={cenas[i - 1].id} c={cenas[i - 1]} r={r!} />}
            {ultima && <Final r={r!} nome={nome} empresa={empresa} deNovo={() => setI(0)} />}
          </div>
        </div>

        {/* o caminho do ano: o pino anda até a próxima parada */}
        {pronta && (
          <div className="flex items-center gap-3 sm:gap-5 pt-5 [@media(max-height:640px)]:pt-2 pointer-events-auto">
            <button type="button" className={REDONDO} onClick={() => ir(-1)} disabled={i === 0} aria-label="Tela anterior"><ChevronLeft className="w-5 h-5" /></button>
            <div className="relative flex-1 h-11 mx-2" aria-hidden="true">
              <span className="absolute inset-x-0 top-1/2 border-t opacity-30 -translate-y-1/2" style={{ borderColor: 'currentColor' }} />
              {Array.from({ length: total }, (_, n) => <span key={n} className="absolute top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" style={{ left: `${(n / (total - 1)) * 100}%`, opacity: n <= i ? 1 : 0.45 }} />)}
              <span key={i} className={`absolute left-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-current ${ultima ? '' : 'retro-barra'}`}
                style={{ '--de': `${de}%`, '--ate': `${ate}%`, width: `${de}%`, animationDuration: `${TEMPO_MS}ms`, animationPlayState: pausado ? 'paused' : 'running' } as React.CSSProperties}>
                <span className="absolute right-0 bottom-0 translate-x-1/2"><LogoMark size={32} fundo="escuro" /></span>
              </span>
            </div>
            <button type="button" className={REDONDO} onClick={() => ir(1)} disabled={ultima} aria-label="Próxima tela"><ChevronRight className="w-5 h-5" /></button>
          </div>
        )}
      </div>
    </div>, document.body);
};

export default Retrospectiva;
