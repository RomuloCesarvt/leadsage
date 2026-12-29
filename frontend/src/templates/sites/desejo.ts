/**
 * Família Desejo: três modelos guiados por fotografia, para o negócio em que a pessoa VAI ATÉ LÁ (comer, cortar o cabelo, levar o
 * cachorro, consertar o carro). A foto é a protagonista e o resto sai da frente:
 *
 * - **Cartaz**: a foto ocupa a tela toda, com a promessa por cima.
 * - **Revista**: metade cor da marca, metade foto; os serviços em linhas grandes que alternam foto e texto.
 * - **Convite**: título grande e claro, foto larga embaixo e as informações da visita logo na sequência.
 *
 * Regras da família: nenhum ícone enfeitando serviço (ou há foto daquele serviço, ou só o nome dele, bem escrito); sem cartão de
 * vidro, sem contador, sem faixa correndo; uma ação principal; a página inteira cabe em poucas telas. O que só enche some.
 */
import type { SiteData, SiteTemplate, Servico } from './base';
import { ajustarCor, esc } from './base';
import { documentoPremium } from './documento';
import { achar } from './conteudo-nichos';
import { ehFotoDeBanco } from './acervo';
import { fim } from './premium';
import {
  FONTES, ctaPrincipal, cssRodape, depoimentosValidos, fotos, linkInsta, linkMapa, linkTel, linkZap, logo, partirSobre,
  rodapePremium, seloGoogle, servicosValidos, urlImagem,
} from './premium-base';
import { garantirContraste, letraSobre, luminancia, marcaLegivel } from './profissional';
import { hashDe } from './variedade';

type Modelo = 'cartaz' | 'revista' | 'convite';

/* ------------------------------------------------------------------ cor */
const canais = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const misturar = (a: string, b: string, t: number): string => {
  const x = canais(a), y = canais(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const hex = (c: string, padrao: string) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : padrao);

/** Ramos em que o escuro ajuda a foto. Nos demais a página é clara. */
const ESCUROS = new Set(['barbearia', 'fitness', 'veiculos']);

const paleta = (d: SiteData) => {
  const p = hex(d.corPrimaria, '#1f4fd8'), a = hex(d.corDestaque, '#f59e0b');
  const seg = d.segmento || '';
  const escuro = ESCUROS.has(seg) || (seg === 'comida' && hashDe(`${d.empresa}|fundo`) % 2 === 0);
  // a cor da marca escurecida até a letra branca passar com folga
  let bloco = p;
  for (let i = 0; i < 40 && luminancia(bloco) > 0.1; i++) bloco = ajustarCor(bloco, -6);
  const botao = escuro ? marcaLegivel(a) : marcaLegivel(p);
  return escuro
    ? { escuro, bloco: misturar(bloco, '#121110', 0.35), bg: misturar('#121110', p, 0.05), alt: misturar('#1c1a19', p, 0.07), tx: '#f6f2ec', sub: '#bdb6ad', li: '#37322e', forte: a, botao }
    : { escuro, bloco, bg: misturar('#fffdfa', a, 0.03), alt: misturar('#f7f3ed', p, 0.05), tx: '#1d1a17', sub: '#5b554d', li: '#e2dbd1', forte: garantirContraste(p), botao };
};

/* ---------------------------------------------------------------- textos */
const TITULOS: Record<string, [string, string]> = {
  doces: ['Para levar ou comer aqui', 'Deu vontade?'], comida: ['O que servimos', 'Deu fome?'],
  barbearia: ['Escolha o seu serviço', 'Reserve o seu horário'], estetica: ['Escolha o seu cuidado', 'Reserve o seu horário'],
  odonto: ['Tratamentos', 'Agende a sua avaliação'], saude: ['Como podemos ajudar', 'Agende o seu atendimento'], mente: ['Formas de atendimento', 'Vamos conversar?'],
  juridico: ['Em que podemos ajudar', 'Conte o seu caso'], imoveis: ['Compra, venda e locação', 'Fale com um corretor'],
  arquitetura: ['O que fazemos', 'Conte o seu projeto'], oficina: ['Serviços', 'Peça o seu orçamento'], pet: ['Cuidados', 'Agende para o seu companheiro'],
  fitness: ['Escolha como começar', 'Venha conhecer'], educacao: ['O que você encontra aqui', 'Venha conhecer'], turismo: ['A sua estadia', 'Consulte a sua data'],
  eventos: ['O que preparamos', 'Conte a sua data'], limpeza: ['Serviços', 'Peça o seu orçamento'], mercado: ['O que você encontra aqui', 'Faça o seu pedido'],
  moda: ['O que você encontra aqui', 'Venha conhecer'], natureza: ['O que você encontra aqui', 'Faça o seu pedido'], veiculos: ['Como podemos ajudar', 'Fale com a gente'],
};
const titulos = (d: SiteData) => TITULOS[d.segmento || ''] || ['O que fazemos', 'Vamos conversar?'];

const linkDoServico = (d: SiteData, s: Servico): string => {
  const zap = linkZap(d);
  return zap && s.titulo.trim() ? `${zap.split('?')[0]}?text=${encodeURIComponent(`Olá! Vim pelo site da ${d.empresa} e quero saber sobre: ${s.titulo.trim()}.`)}` : '';
};
const nomeDoServico = (d: SiteData, s: Servico): string => {
  const href = linkDoServico(d, s);
  return href ? `<h3><a href="${href}" target="_blank" rel="noopener">${esc(s.titulo)}</a></h3>` : `<h3>${esc(s.titulo)}</h3>`;
};

/** Foto com a versão leve para o celular quando o endereço é do Pexels. */
const img = (src: string, alt: string, classe = '', tamanhos = '100vw', cedo = false): string => {
  const px = /^https:\/\/images\.pexels\.com\/photos\/\d+\/[a-z0-9.-]+\?w=\d+$/i.test(src);
  const base = src.split('?')[0];
  const v = px ? ` srcset="${[640, 1000, 1600, 2000].map(w => `${base}?w=${w} ${w}w`).join(', ')}" sizes="${tamanhos}"` : '';
  return `<img${classe ? ` class="${classe}"` : ''} src="${src}"${v} alt="${esc(alt)}"${cedo ? ' fetchpriority="high"' : ' loading="lazy"'}>`;
};

/* ---------------------------------------------------------------- pedaços */
const topo = (d: SiteData): string => `<header class="topo"><div class="wrap"><a class="topo-marca" href="#">${logo(d)}<span>${esc(d.empresa)}</span></a>
  <nav aria-label="Seções"><a href="#servicos">Serviços</a><a href="#sobre">Sobre</a><a href="#contato">Contato</a></nav>${ctaPrincipal(d, 'Falar agora')}</div></header>`;

const visita = (d: SiteData): string => {
  const mapa = linkMapa(d), tel = linkTel(d), ig = linkInsta(d);
  const c = [
    d.endereco ? `<div><p class="rotulo">Onde</p><p>${esc(d.endereco)}</p><a href="${mapa}" target="_blank" rel="noopener">Abrir no mapa</a></div>` : '',
    d.horario ? `<div><p class="rotulo">Quando</p><p>${esc(d.horario)}</p></div>` : '',
    tel ? `<div><p class="rotulo">Fale com a gente</p><p>${esc(d.telefone)}</p>${ig ? `<a href="${ig}" target="_blank" rel="noopener">Ver no Instagram</a>` : `<a href="${tel}">Ligar</a>`}</div>` : '',
  ].filter(Boolean);
  return c.length ? `<section class="visita v-${c.length}" aria-label="Informações para a visita"><div class="wrap">${c.join('')}</div></section>` : '';
};

const separar = (d: SiteData, maximo: number): { com: Servico[]; sem: Servico[] } => {
  const s = servicosValidos(d);
  let com = s.filter(x => urlImagem(x.foto)).slice(0, maximo);
  if (com.length < 2) com = [];
  return { com, sem: s.filter(x => !com.includes(x)) };
};

const listaDeServicos = (d: SiteData, l: Servico[]): string =>
  l.length ? `<ul class="sv-lista${l.length % 2 ? ' impar' : ''}">${l.map(s => `<li>${nomeDoServico(d, s)}<p>${esc(s.descricao)}</p></li>`).join('')}</ul>` : '';

const cabecaServicos = (d: SiteData): string => `<div class="cab"><h2>${titulos(d)[0]}</h2></div>`;

const servicosEmFotos = (d: SiteData): string => {
  const { com, sem } = separar(d, 4);
  if (!com.length && !sem.length) return '';
  return `<section class="sec servicos" id="servicos"><div class="wrap" id="pedido">${cabecaServicos(d)}
  ${com.length ? `<div class="sv-fotos n${com.length}">${com.map(s => `<article>${`<div class="qd">${img(urlImagem(s.foto), s.titulo, '', '(max-width:760px) 90vw, 30vw')}</div>`}${nomeDoServico(d, s)}<p>${esc(s.descricao)}</p></article>`).join('')}</div>` : ''}
  ${listaDeServicos(d, sem)}</div></section>`;
};

const servicosEmLinhas = (d: SiteData): string => {
  const { com, sem } = separar(d, 3);
  if (!com.length && !sem.length) return '';
  return `<section class="sec servicos" id="servicos"><div class="wrap" id="pedido">${cabecaServicos(d)}
  ${com.map(s => `<article class="linha"><div class="qd">${img(urlImagem(s.foto), s.titulo, '', '(max-width:760px) 90vw, 50vw')}</div><div class="linha-tx">${nomeDoServico(d, s)}<p>${esc(s.descricao)}</p>${linkDoServico(d, s) ? `<a class="ir" href="${linkDoServico(d, s)}" target="_blank" rel="noopener">Perguntar no WhatsApp</a>` : ''}</div></article>`).join('')}
  ${listaDeServicos(d, sem)}</div></section>`;
};

const sobre = (d: SiteData, texto: string, foto: string): string => {
  const dif = d.secoes?.diferenciais === false ? [] : (d.diferenciais || []).filter(x => x.titulo?.trim() && x.texto?.trim()).slice(0, 4);
  return `<section class="sec sobre${foto ? '' : ' sem-foto'}" id="sobre"><div class="wrap">
  ${foto ? `<div class="qd alto">${img(foto, d.empresa, '', '(max-width:760px) 90vw, 45vw')}</div>` : ''}
  <div><h2>${esc(d.empresa)}</h2><p class="lead">${texto}</p>
  ${dif.length ? `<dl class="dif n${dif.length}" id="diferenciais">${dif.map(x => `<div><dt>${esc(x.titulo)}</dt><dd>${esc(x.texto)}</dd></div>`).join('')}</dl>` : '<span id="diferenciais"></span>'}</div>
</div></section>`;
};

const mural = (d: SiteData, l: string[]): string => {
  if (!l.length) return '';
  return `<section class="mural m${l.length}" aria-label="Fotos"><div class="wrap">${l.map((s, i) => `<div class="qd">${img(s, `${d.empresa}, foto ${i + 1}`, '', '(max-width:760px) 50vw, 40vw')}</div>`).join('')}</div></section>`;
};

const vozes = (d: SiteData): string => {
  const l = depoimentosValidos(d);
  return l.length ? `<section class="sec vozes"><div class="wrap n${l.length}">${l.map(x => `<figure><blockquote>“${esc(x.texto)}”</blockquote>${x.autor ? `<figcaption>${esc(x.autor)}</figcaption>` : ''}</figure>`).join('')}</div></section>` : '';
};

const contato = (d: SiteData): string => {
  const passos = d.secoes?.passos === false ? [] : (d.passos || []).filter(x => x.titulo?.trim() && x.texto?.trim()).slice(0, 3);
  const mapa = linkMapa(d);
  return `<section class="contato" id="contato"><div class="wrap" id="chamada"><div><h2>${titulos(d)[1]}</h2>
  <div class="btns">${ctaPrincipal(d, 'Chamar no WhatsApp')}${mapa ? `<a class="btn btn-2" href="${mapa}" target="_blank" rel="noopener">Como chegar</a>` : ''}</div></div>
  ${passos.length ? `<ol id="passos">${passos.map(x => `<li><b>${esc(x.titulo)}</b><p>${esc(x.texto)}</p></li>`).join('')}</ol>` : '<span id="passos"></span>'}</div></section>`;
};

/* ------------------------------------------------------------------- css */
const SERIFADAS = new Set(['elegante', 'artesanal', 'luxo', 'editorial', 'sobria']);

const css = (d: SiteData, m: Modelo): string => {
  const c = paleta(d);
  const serifa = SERIFADAS.has(d.fonte || '');
  const longo = (d.slogan || '').length > 34;
  const larga = d.fonte === 'forte' || d.fonte === 'sobria';
  const max = (longo ? 4.4 : 5.2) * (larga ? 0.84 : d.fonte === 'luxo' ? 1.16 : 1);
  return `
body{background:${c.bg};color:${c.tx}}
.wrap{width:min(1240px,calc(100vw - clamp(40px,8vw,128px)))}
h1,h2,h3{font-weight:${serifa ? 500 : 700};color:inherit}
h1{font-size:clamp(2.35rem,${(max * 1.32).toFixed(2)}vw,${max.toFixed(2)}rem);line-height:1.02;letter-spacing:${serifa ? '-.02em' : '-.035em'};margin:0;max-width:13ch}
h2{font-size:clamp(1.9rem,3.6vw,3.1rem);line-height:1.06;letter-spacing:-.02em;margin:0}
h3{font-size:clamp(1.25rem,1.7vw,1.5rem);line-height:1.2;margin:0 0 8px}
h3 a{background:linear-gradient(currentColor,currentColor) 0 100%/0 1px no-repeat;transition:background-size .3s}h3 a:hover{background-size:100% 1px}
.qd{overflow:hidden;background:${c.alt}}.qd img{width:100%;height:100%;object-fit:cover;transition:transform .7s cubic-bezier(.2,.7,.2,1)}.qd:hover img{transform:scale(1.025)}
.btn{border-radius:6px;min-height:54px;padding:0 26px;font-size:16px;font-weight:600}
.btn-1{background:${c.botao};color:${letraSobre(c.botao)}}.btn-1:hover{background:${ajustarCor(c.botao, c.escuro ? 14 : -14)}}
.btn-2{background:transparent;color:inherit;box-shadow:inset 0 0 0 1.5px currentColor}
.btns{display:flex;flex-wrap:wrap;gap:12px}
.topo .wrap{display:flex;align-items:center;gap:32px;min-height:84px}
.topo-marca{display:flex;align-items:center;gap:12px;font-family:var(--fonte-t);font-size:20px;font-weight:${serifa ? 600 : 700};letter-spacing:-.01em;margin-right:auto;min-width:0}
.topo-marca .logo-iniciais{display:none}.topo-marca .logo-img{height:46px;width:auto;max-width:150px;object-fit:contain}
.topo nav{display:flex;gap:28px;font-size:15.5px}.topo nav a:hover{text-decoration:underline;text-underline-offset:6px}
.topo .btn{min-height:46px;padding:0 20px;font-size:15px}
.capa p{font-size:clamp(1.05rem,1.35vw,1.25rem);line-height:1.5;max-width:44ch;margin:0}
.capa .ramo{font-size:1rem;font-weight:600;margin:0}
.nota{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:15px}.nota .estrelas{color:#f2b01e;letter-spacing:1px}
.sec{padding:clamp(64px,9vw,128px) 0}
.cab{margin-bottom:clamp(28px,4vw,56px)}
.visita{border-bottom:1px solid ${c.li}}.visita .wrap{display:grid;gap:clamp(24px,4vw,64px);padding:clamp(28px,3.4vw,48px) 0}
.v-3 .wrap{grid-template-columns:1.2fr 1.2fr 1fr}.v-2 .wrap{grid-template-columns:1fr 1fr}
.visita p{font-size:clamp(1.05rem,1.3vw,1.2rem);line-height:1.4;margin:0 0 6px}.visita .rotulo{font-size:15px;font-weight:600;color:${c.sub};margin-bottom:4px}
.visita a{color:${c.forte};font-weight:600;text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:1px;display:inline-block;padding:6px 0}
.servicos p,.dif dd{color:${c.sub};margin:0;line-height:1.55;max-width:46ch}
.sv-lista{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;column-gap:clamp(28px,5vw,80px)}
.sv-lista li{border-top:1px solid ${c.li};padding:26px 0 30px}.sv-lista.impar li:last-child{grid-column:1/-1}
.sobre{background:${c.alt}}.sobre .wrap{display:grid;grid-template-columns:5fr 6fr;gap:clamp(32px,6vw,96px);align-items:center}.sobre.sem-foto .wrap{grid-template-columns:1fr}
.qd.alto{aspect-ratio:4/5}.lead{font-size:clamp(1.15rem,1.6vw,1.4rem);line-height:1.5;margin:22px 0 0;max-width:40ch}
.dif{margin:clamp(28px,3.4vw,48px) 0 0;display:grid;grid-template-columns:1fr 1fr;gap:24px 36px}.dif dt{font-weight:700;margin-bottom:4px}.dif dd{font-size:16px}.dif.n3 div:last-child{grid-column:1/-1}
.mural{padding:clamp(56px,7vw,104px) 0}.mural .wrap{display:grid;gap:clamp(12px,1.6vw,24px)}
.m1 .qd{aspect-ratio:21/9}.m2 .wrap{grid-template-columns:3fr 2fr}.m2 .qd{height:clamp(260px,36vw,520px)}
.m3 .wrap{grid-template-columns:5fr 4fr 3fr;align-items:start}.m3 .qd:nth-child(1){aspect-ratio:4/5}.m3 .qd:nth-child(2){aspect-ratio:1}.m3 .qd:nth-child(3){aspect-ratio:4/3}
.m4 .wrap,.m5 .wrap,.m6 .wrap{grid-template-columns:repeat(12,1fr)}.m4 .qd,.m5 .qd,.m6 .qd{height:clamp(200px,25vw,370px);grid-column:span 5}.m4 .qd:nth-child(1),.m4 .qd:nth-child(4){grid-column:span 7}
.m5 .qd:nth-child(1){grid-column:span 7}.m5 .qd:nth-child(n+3),.m6 .qd{grid-column:span 4}
.vozes .wrap{display:grid;gap:clamp(28px,4vw,64px)}.vozes .n2{grid-template-columns:1fr 1fr}.vozes .n3{grid-template-columns:1fr 1fr 1fr}
.vozes figure{margin:0}.vozes blockquote{margin:0 0 16px;font-family:var(--fonte-t);font-size:clamp(1.15rem,1.6vw,1.45rem);line-height:1.4}.vozes .n1 blockquote{font-size:clamp(1.5rem,3vw,2.5rem);line-height:1.25;max-width:26ch}.vozes figcaption{color:${c.sub};font-size:15px}
.contato{background:${c.bloco};color:#fff;padding:clamp(64px,8vw,120px) 0}.contato .wrap{display:grid;grid-template-columns:1fr 1fr;gap:clamp(36px,6vw,96px);align-items:start}
.contato h2{font-size:clamp(2.2rem,5vw,4.2rem);max-width:11ch;margin-bottom:32px}.contato .btn-1{background:#fff;color:#17150f}.contato .btn-1:hover{background:#ece7df}
.contato ol{list-style:none;margin:0;padding:0;display:grid}.contato li{border-top:1px solid rgba(255,255,255,.28);padding:18px 0 20px}.contato li:last-child{border-bottom:1px solid rgba(255,255,255,.28)}.contato li b{font-size:1.15rem}.contato li p{margin:4px 0 0;color:rgba(255,255,255,.86)}
${cssRodape('rp', '#141210', '#c9c2b8')}
.rp-logo-iniciais{display:none!important}.rp h4{text-transform:none;letter-spacing:0;font-family:var(--fonte-c)}.credito{background:#141210;color:#8f887e;font-size:13px;padding:0 0 22px;margin:0 auto}
${CAPAS[m](c)}
@media(max-width:900px){.topo nav{display:none}.sobre .wrap,.contato .wrap,.vozes .wrap{grid-template-columns:1fr!important}.qd.alto{aspect-ratio:4/4.4}}
@media(max-width:760px){.wrap{width:calc(100vw - 40px)}.topo .wrap{min-height:68px}.topo-marca{font-size:18px}.visita .wrap{grid-template-columns:1fr!important;gap:20px}.sv-lista{grid-template-columns:1fr}.sv-lista li{padding:20px 0 22px}
  .dif{grid-template-columns:1fr;gap:18px}.mural .wrap{grid-template-columns:1fr 1fr!important}.mural .qd{grid-column:auto!important;height:auto!important;aspect-ratio:1!important}.mural:not(.m2):not(.m4):not(.m6) .qd:first-child{grid-column:1/-1!important;aspect-ratio:4/3!important}
  .btns .btn{width:100%}.nota{font-size:14.5px}}
`;
};

type Cores = ReturnType<typeof paleta>;
const GRADE_DE_FOTOS = `
.sv-fotos{display:grid;gap:clamp(16px,2vw,28px);margin-bottom:clamp(32px,4.5vw,64px)}.sv-fotos .qd{aspect-ratio:4/5;margin-bottom:18px}
.sv-fotos.n2{grid-template-columns:1fr 1fr}.sv-fotos.n2 .qd{aspect-ratio:5/4}.sv-fotos.n3{grid-template-columns:repeat(3,1fr)}.sv-fotos.n4{grid-template-columns:repeat(4,1fr)}
@media(max-width:1000px){.sv-fotos.n4{grid-template-columns:1fr 1fr}}
@media(max-width:760px){.sv-fotos{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:-20px;padding-inline:20px;scrollbar-width:none}.sv-fotos::-webkit-scrollbar{display:none}.sv-fotos article{flex:0 0 76%;scroll-snap-align:center}.sv-fotos .qd,.sv-fotos.n2 .qd{aspect-ratio:4/5}}`;

const CAPAS: Record<Modelo, (c: Cores) => string> = {
  cartaz: c => `
.topo{position:absolute;inset:0 0 auto;z-index:5;color:#fff}
.capa{position:relative;isolation:isolate;display:flex;align-items:flex-end;min-height:min(100svh,900px);color:#fff;background:${c.bloco}}
.capa>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}
.capa::after{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(12,10,8,.55),rgba(12,10,8,0) 24%),linear-gradient(75deg,rgba(12,10,8,.82),rgba(12,10,8,.42) 48%,rgba(12,10,8,.08) 78%)}
.capa.lisa::after{background:radial-gradient(circle at 85% 15%,rgba(255,255,255,.14),transparent 55%)}
.capa .wrap{display:grid;gap:22px;padding:140px 0 clamp(48px,6vw,84px)}.capa .btns{margin-top:10px}
${GRADE_DE_FOTOS}
@media(max-width:760px){.capa{min-height:calc(100svh - 70px)}.capa::after{background:linear-gradient(180deg,rgba(12,10,8,.55),rgba(12,10,8,.05) 26%,rgba(12,10,8,.35) 48%,rgba(12,10,8,.9) 82%)}.capa .wrap{gap:16px;padding-bottom:36px}}`,
  revista: c => `
.topo{background:${c.bloco};color:#fff}
.capa{background:${c.bloco};color:#fff}.capa .par{display:grid;grid-template-columns:1fr 1fr;min-height:min(calc(100svh - 84px),780px)}
.capa .par>div:first-child{display:grid;align-content:center;gap:24px;padding:48px clamp(28px,5vw,80px) 64px max(calc((100vw - 1240px)/2),clamp(20px,4vw,64px))}
.capa .qd{position:relative;min-height:420px}.capa .qd img{position:absolute;inset:0}
.capa.lisa .par{grid-template-columns:1fr;min-height:520px;background:radial-gradient(circle at 85% 15%,rgba(255,255,255,.14),transparent 55%)}
.capa .btn-1{background:#fff;color:#17150f}.capa .btn-1:hover{background:#ece7df}
.linha{display:grid;grid-template-columns:7fr 5fr;gap:clamp(28px,5vw,80px);align-items:center;margin-bottom:clamp(36px,5vw,80px)}.linha .qd{aspect-ratio:16/10}.linha:nth-of-type(even){grid-template-columns:5fr 7fr}.linha:nth-of-type(even) .qd{order:2}
.linha h3{font-size:clamp(1.6rem,2.8vw,2.4rem);letter-spacing:-.015em;margin-bottom:12px}.linha p{font-size:1.1rem}.ir{display:inline-block;margin-top:14px;padding:6px 0;font-weight:600;color:${c.forte};text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:1px}
@media(max-width:900px){.capa .par{grid-template-columns:1fr;min-height:0}.capa .qd{order:-1;min-height:0;aspect-ratio:1/1;max-height:52svh;width:100%}.capa .par>div:first-child{gap:16px;padding:28px 20px 36px}
  .linha,.linha:nth-of-type(even){grid-template-columns:1fr;gap:18px}.linha:nth-of-type(even) .qd{order:0}.linha h3{margin-bottom:6px}}`,
  convite: c => `
.topo{border-bottom:1px solid ${c.li}}
.capa{padding-top:clamp(36px,5vw,72px)}.capa .cima{display:grid;grid-template-columns:7fr 4fr;gap:clamp(28px,5vw,80px);align-items:end;margin-bottom:clamp(28px,4vw,56px)}
.capa .lado{display:grid;gap:20px}.capa .lado p{color:${c.sub}}.capa .ramo{color:${c.forte}!important}.capa h1{margin-top:12px}
.capa .larga{height:clamp(300px,min(46vw,62svh),640px)}
.capa.lisa{background:radial-gradient(circle at 90% 0,${c.alt},transparent 60%);padding-bottom:64px}
${GRADE_DE_FOTOS}
@media(max-width:900px){.capa .cima{grid-template-columns:1fr;gap:18px}.capa .larga{height:auto;aspect-ratio:4/4.2;max-height:56svh;width:100%}}`,
};

/* --------------------------------------------------------------- montagem */
const renderizar = (m: Modelo) => (dBruto: SiteData): string => {
  const cta = achar(dBruto.categoria).cta.principal;
  const d: SiteData = { ...dBruto, ctaPrincipal: dBruto.ctaPrincipal?.trim() || cta };
  const capa = urlImagem(d.capa), segunda = urlImagem(d.fotoSobre);
  const subtitulo = achar(d.categoria).subtitulo;
  const partes = partirSobre(d, subtitulo, 'Fale com a gente e conte o que você precisa.');
  // "Pet é da família." sozinho na capa não diz nada: frase curta fica na seção Sobre e a capa conta o que se faz ali
  const [capaTx, sobreTx] = partes[0].length < 60 && subtitulo ? [esc(subtitulo), esc((d.sobre || '').trim()) || partes[1]] : partes;
  const h1 = `<h1>${esc(d.slogan || d.empresa)}</h1>`;
  const ramo = d.categoria ? `<p class="ramo">${esc(d.categoria)}</p>` : '';
  const nota = seloGoogle(d, 'nota');
  const btns = `<div class="btns">${ctaPrincipal(d)}<a class="btn btn-2" href="#servicos">Ver serviços</a></div>`;
  const lisa = capa ? '' : ' lisa';
  const abre = m === 'cartaz'
    ? `<section class="capa${lisa}">${capa ? img(capa, d.empresa, '', '100vw', true) : ''}<div class="wrap">${ramo}${h1}<p>${capaTx}</p>${btns}${nota}</div></section>`
    : m === 'revista'
      ? `<section class="capa${lisa}"><div class="par"><div>${ramo}${h1}<p>${capaTx}</p>${btns}${nota}</div>${capa ? `<div class="qd">${img(capa, d.empresa, '', '(max-width:900px) 100vw, 50vw', true)}</div>` : ''}</div></section>`
      : `<section class="capa${lisa}"><div class="wrap"><div class="cima"><div>${ramo}${h1}</div><div class="lado"><p>${capaTx}</p>${btns}${nota}</div></div>${capa ? `<div class="qd larga">${img(capa, d.empresa, '', '(max-width:760px) 90vw, 1240px', true)}</div>` : ''}</div></section>`;
  const usadas = new Set([capa, segunda, ...separar(d, m === 'revista' ? 3 : 4).com.map(s => urlImagem(s.foto))]);
  const resto = fotos(d).filter(f => !usadas.has(f)).slice(0, m === 'cartaz' ? 3 : 4);
  const serv = m === 'revista' ? servicosEmLinhas(d) : servicosEmFotos(d);
  const deBanco = [d.capa, d.fotoSobre, ...(d.galeria || []), ...(d.servicos || []).map(s => s.foto)].some(ehFotoDeBanco);
  const corpo = `${topo(d)}
${abre}
${visita(d)}
${serv}
${sobre(d, sobreTx, segunda && segunda !== capa ? segunda : '')}
${mural(d, resto)}
${vozes(d)}
${contato(d)}
${fim(d, rodapePremium(d).replace('</footer>', `${deBanco ? '<p class="credito wrap">Fotos ilustrativas: Pexels</p>' : ''}</footer>`))}`;
  return documentoPremium(d, FONTES[d.fonte || ''] || FONTES.moderna, css(d, m), corpo, { escuro: paleta(d).escuro });
};


const mini = (dentro: (p: string, a: string) => string) => ({ corPrimaria: p, corDestaque: a }: Pick<SiteData, 'corPrimaria' | 'corDestaque'>) =>
  `<svg viewBox="0 0 160 110" xmlns="http://www.w3.org/2000/svg">${dentro(p, a)}</svg>`;

export const LAYOUTS_DESEJO: SiteTemplate[] = [
  { id: 'cartaz', nome: 'Cartaz', descricao: 'A foto ocupa a tela toda e a promessa vem por cima. Serviços em fotos grandes.',
    nichos: ['Restaurantes', 'Barbearias', 'Padarias', 'Pet shops', 'Oficinas', 'Academias'],
    miniatura: mini((p, a) => `<rect width="160" height="110" fill="#3b332c"/><circle cx="118" cy="36" r="26" fill="${p}" opacity=".7"/><rect x="10" y="42" width="78" height="9" fill="#fff"/><rect x="10" y="55" width="56" height="9" fill="#fff"/><rect x="10" y="70" width="30" height="8" rx="2" fill="${a}"/><rect y="86" width="160" height="24" fill="#fffdfa"/><rect x="10" y="92" width="42" height="18" fill="#d8cfc3"/><rect x="58" y="92" width="42" height="18" fill="#d8cfc3"/><rect x="106" y="92" width="42" height="18" fill="#d8cfc3"/>`), render: renderizar('cartaz') },
  { id: 'revista', nome: 'Revista', descricao: 'Metade cor da marca, metade foto. Serviços em linhas grandes que alternam foto e texto.',
    nichos: ['Confeitarias', 'Estética', 'Pet shops', 'Clínicas', 'Imobiliárias'],
    miniatura: mini((p, a) => `<rect width="160" height="110" fill="#fffdfa"/><rect width="80" height="66" fill="${p}"/><rect x="80" width="80" height="66" fill="#d8cfc3"/><circle cx="122" cy="32" r="18" fill="${a}" opacity=".6"/><rect x="10" y="22" width="56" height="7" fill="#fff"/><rect x="10" y="33" width="42" height="7" fill="#fff"/><rect x="10" y="47" width="24" height="7" rx="2" fill="#fff"/><rect x="10" y="76" width="82" height="34" fill="#d8cfc3"/><rect x="102" y="84" width="44" height="6" fill="#1d1a17"/>`), render: renderizar('revista') },
  { id: 'convite', nome: 'Convite', descricao: 'Título grande sobre fundo claro, foto larga logo abaixo e as informações da visita na sequência.',
    nichos: ['Clínicas', 'Salões', 'Hotéis', 'Lojas', 'Arquitetura', 'Escolas'],
    miniatura: mini((p, a) => `<rect width="160" height="110" fill="#fffdfa"/><rect x="10" y="16" width="80" height="8" fill="#1d1a17"/><rect x="10" y="28" width="60" height="8" fill="#1d1a17"/><rect x="108" y="28" width="30" height="8" rx="2" fill="${p}"/><rect x="10" y="46" width="140" height="44" fill="#d8cfc3"/><circle cx="104" cy="68" r="15" fill="${a}" opacity=".6"/><rect x="10" y="97" width="36" height="4" fill="#9a9187"/><rect x="60" y="97" width="36" height="4" fill="#9a9187"/><rect x="110" y="97" width="36" height="4" fill="#9a9187"/>`), render: renderizar('convite') },
];
