/**
 * Base dos templates de site.
 *
 * Antes o "template" era apenas uma palavra injetada no prompt da IA, e a
 * miniatura na tela era um quadrado cinza com um ícone. Não havia layout
 * nenhum: cada geração saía diferente e não dava para editar.
 *
 * Agora cada template é um layout de verdade: HTML autocontido, com o CSS
 * embutido e sem nenhuma dependência externa — o site publicado precisa
 * abrir sozinho, sem CDN, sem fonte remota, sem JavaScript de terceiros.
 */

export type Servico = {
  titulo: string;
  descricao: string;
  /** foto deste serviço (endereço https), quando há uma que mostra exatamente ele */
  foto?: string;
};

export type Depoimento = {
  texto: string;
  autor: string;
};

export type SiteData = {
  empresa: string;
  categoria: string;
  slogan: string;
  sobre: string;
  servicos: Servico[];
  telefone: string;
  whatsapp: string;
  email: string;
  endereco: string;
  horario: string;
  instagram: string;
  /** logo enviada pelo usuário, como data URI */
  logo?: string;
  /** foto principal do topo, como data URI */
  capa?: string;
  /** foto da seção "sobre" */
  fotoSobre?: string;
  /** galeria: até 4 imagens */
  galeria?: string[];
  depoimentos?: Depoimento[];
  corPrimaria: string;
  corDestaque: string;
  /** textos da página editados pelo usuário, por chave (ver textos-editaveis.ts) */
  textos?: Record<string, string>;
  /** par tipografico escolhido (FONTES em premium-base); vazio = o do layout */
  fonte?: string;
  /** segmento da direção de arte (direcao-de-arte.ts): com ele, cada modelo usa a fonte que combina com o ramo */
  segmento?: string;
  /** nota e número de avaliações no Google, quando o site nasce de um lead */
  nota?: number | null;
  avaliacoes?: number | null;
  /**
   * Identidade tipográfica e forma dos cantos.
   *
   * Duas padarias na mesma cidade pegavam o mesmo layout, e como o
   * layout é o mesmo arquivo, os dois sites saíam gêmeos. Estes dois
   * campos são escolhidos por negócio (nome + ramo + cidade) no
   * servidor: mudam a voz visual da página sem trocar o layout, e sem
   * baixar fonte nenhuma da internet.
   *
   * Vazio = comportamento antigo, sem nenhuma sobreposição.
   */
  tipografia?: Tipografia;
  cantos?: Cantos;
  /**
   * Assinatura discreta do LeadSage no fim da pagina. Sai nos planos
   * que incluem marca propria; nos demais o site sai assinado, como
   * fazem os construtores de plano gratuito.
   */
  selo?: boolean;
  /** cidade do negócio: entra no título da página, no SEO e nos textos do ramo */
  cidade?: string;
  /** "Por que escolher": 3 a 6 itens curtos */
  diferenciais?: { titulo: string; texto: string }[];
  /** "Como funciona": 3 passos */
  passos?: { titulo: string; texto: string }[];
  /** perguntas frequentes: tratam as objeções antes do contato */
  faq?: { pergunta: string; resposta: string }[];
  /** seções extras: false esconde; o padrão é aparecer quando há conteúdo */
  secoes?: Partial<Record<'diferenciais' | 'passos' | 'faq' | 'ctaFinal', boolean>>;
  /** texto do botão principal em toda a página (vazio = o do layout) */
  ctaPrincipal?: string;
  /** tipo do schema.org para o Google (Dentist, Restaurant, ...); vazio = LocalBusiness */
  schema?: string;
};

export type Tipografia = 'editorial' | 'moderna' | 'classica' | 'tecnica' | 'acolhedora';
export type Cantos = 'reto' | 'suave' | 'redondo';

/**
 * Pares tipográficos montados só com fontes que já existem no aparelho.
 * O site publicado precisa abrir sem internet — inclusive no celular do
 * cliente do usuário, dentro da loja, com sinal ruim.
 */
export const TIPOGRAFIAS: Record<Tipografia, {
  nome: string; titulos: string; corpo: string; espacamento: string; caixa: string;
}> = {
  editorial: {
    nome: 'Editorial',
    titulos: 'Georgia,"Times New Roman",serif',
    corpo: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif',
    espacamento: '-0.5px',
    caixa: 'none',
  },
  moderna: {
    nome: 'Moderna',
    titulos: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
    corpo: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
    espacamento: '-1.2px',
    caixa: 'none',
  },
  classica: {
    nome: 'Clássica',
    titulos: '"Palatino Linotype","Book Antiqua",Palatino,Georgia,serif',
    corpo: '"Segoe UI",Tahoma,Geneva,Verdana,sans-serif',
    espacamento: '0px',
    caixa: 'none',
  },
  tecnica: {
    nome: 'Técnica',
    titulos: '"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
    corpo: '"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
    espacamento: '1.5px',
    caixa: 'uppercase',
  },
  acolhedora: {
    nome: 'Acolhedora',
    titulos: '"Trebuchet MS","Lucida Grande",Verdana,sans-serif',
    corpo: '"Trebuchet MS","Lucida Grande",Verdana,sans-serif',
    espacamento: '-0.3px',
    caixa: 'none',
  },
};

export const CANTOS: Record<Cantos, { nome: string; caixa: string; botao: string }> = {
  reto: { nome: 'Reto', caixa: '2px', botao: '4px' },
  suave: { nome: 'Suave', caixa: '14px', botao: '10px' },
  redondo: { nome: 'Redondo', caixa: '22px', botao: '999px' },
};

export type SiteTemplate = {
  id: string;
  nome: string;
  descricao: string;
  /** nichos em que este layout costuma cair bem */
  nichos: string[];
  /** miniatura em SVG, desenhada no próprio código (sem arquivo de imagem) */
  miniatura: (d: Pick<SiteData, 'corPrimaria' | 'corDestaque'>) => string;
  render: (d: SiteData) => string;
};

/** Escapa texto do usuário antes de entrar no HTML gerado. */
export const esc = (texto: string): string =>
  String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Telefone brasileiro para leitura: "5514998003784" → "(14) 99800-3784".
 * Número que não for reconhecido volta como veio, sem inventar formato.
 */
export const telefoneLegivel = (valor: string): string => {
  const bruto = String(valor ?? '').trim();
  let n = bruto.replace(/\D/g, '');
  if (n.startsWith('55') && (n.length === 12 || n.length === 13)) n = n.slice(2);
  // "+55 14 ..." digitado com mascara ja pronta: nao mexe
  if (/[()]/.test(bruto) && n.length >= 10) return bruto;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return bruto;
};

/** Só dígitos, para montar links de telefone e WhatsApp. */
export const digitos = (valor: string): string => String(valor ?? '').replace(/\D/g, '');

export const linkWhatsapp = (numero: string, empresa: string): string => {
  const n = digitos(numero);
  if (!n) return '';
  const texto = encodeURIComponent(`Olá! Vim pelo site da ${empresa}.`);
  return `https://wa.me/${n}?text=${texto}`;
};

export const linkInstagram = (valor: string): string => {
  if (!valor) return '';
  if (valor.startsWith('http')) return valor;
  return `https://instagram.com/${valor.replace(/^@/, '')}`;
};

/** Clareia ou escurece uma cor hex — usado nos gradientes e nas bordas. */
export const ajustarCor = (hex: string, quantidade: number): string => {
  const limpo = (hex || '#2563eb').replace('#', '');
  const cheio = limpo.length === 3 ? limpo.split('').map(c => c + c).join('') : limpo;
  const num = parseInt(cheio, 16);
  if (Number.isNaN(num)) return hex;

  const ajusta = (canal: number) => Math.max(0, Math.min(255, Math.round(canal + quantidade)));
  const r = ajusta((num >> 16) & 0xff);
  const g = ajusta((num >> 8) & 0xff);
  const b = ajusta(num & 0xff);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
};

/** Preto ou branco, conforme o que tiver mais contraste sobre a cor dada. */
export const corDoTexto = (hex: string): string => {
  const limpo = (hex || '#2563eb').replace('#', '');
  const cheio = limpo.length === 3 ? limpo.split('').map(c => c + c).join('') : limpo;
  const num = parseInt(cheio, 16);
  if (Number.isNaN(num)) return '#ffffff';
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  // contraste WCAG: a letra com mais contraste sobre a cor, nao uma luminancia
  // aproximada (que deixava laranja-avermelhado com letra branca a 4,07:1)
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const comBranco = 1.05 / (L + 0.05);
  const comGrafite = (L + 0.05) / (0.0108 + 0.05);
  return comBranco >= comGrafite ? '#ffffff' : '#111827';
};

/** Marca da empresa: a logo enviada, ou as iniciais num círculo. */
export const marca = (d: SiteData, tamanho = 44): string => {
  if (d.logo) {
    return `<img class="marca-img" src="${d.logo}" alt="${esc(d.empresa)}" style="height:${tamanho}px">`;
  }
  const iniciais = esc(
    d.empresa
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(p => p[0])
      .join('')
      .toUpperCase() || '?'
  );
  return `<span class="marca-iniciais" style="width:${tamanho}px;height:${tamanho}px;font-size:${Math.round(
    tamanho * 0.4
  )}px">${iniciais}</span>`;
};

/**
 * CSS comum a todos os layouts: reset, tipografia do sistema (sem fonte
 * remota) e as variáveis de cor que o usuário controla.
 */
export const cssBase = (d: SiteData): string => `
:root{
  --primaria:${d.corPrimaria};
  --primaria-escura:${ajustarCor(d.corPrimaria, -35)};
  --primaria-clara:${ajustarCor(d.corPrimaria, 180)};
  --destaque:${d.corDestaque};
  --sobre-primaria:${corDoTexto(d.corPrimaria)};
  --sobre-destaque:${corDoTexto(d.corDestaque)};
  --tinta:#111827;
  --tinta-suave:#4b5563;
  --linha:#e5e7eb;
  --fundo-suave:#f9fafb;
}
*,*::before,*::after{box-sizing:border-box}
/* O fundo precisa ser declarado. Sem isto a pagina herda o padrao do
   navegador, e em ambiente com tema escuro forcado as secoes sem cor
   propria saem pretas — com texto escuro por cima, ilegivel. Apareceu
   na previa: a capa (que tem fundo proprio) abria certo e o resto da
   pagina sumia. */
body{margin:0;background:#ffffff;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  color:var(--tinta);line-height:1.6;-webkit-font-smoothing:antialiased;
  color-scheme:light}
img{max-width:100%;display:block}
a{color:inherit}
h1,h2,h3{line-height:1.2;margin:0 0 .5em}
p{margin:0 0 1em}
.container{width:min(1120px,92vw);margin:0 auto}
.marca{display:flex;align-items:center;gap:12px;font-weight:800;text-decoration:none}
.marca-img{width:auto;object-fit:contain}
.marca-iniciais{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;
  background:var(--primaria);color:var(--sobre-primaria);font-weight:800;letter-spacing:.5px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:14px 26px;
  border-radius:999px;font-weight:700;text-decoration:none;border:0;cursor:pointer;
  transition:transform .15s ease,box-shadow .15s ease;font-size:15px}
.btn:hover{transform:translateY(-1px)}
.btn-principal{background:var(--primaria);color:var(--sobre-primaria);box-shadow:0 8px 20px -8px var(--primaria)}
.btn-destaque{background:var(--destaque);color:var(--sobre-destaque);box-shadow:0 8px 20px -8px var(--destaque)}
.btn-vazado{background:transparent;color:var(--primaria);border:2px solid var(--primaria)}
.secao{padding:88px 0}
.secao-suave{background:var(--fundo-suave)}
.titulo-secao{font-size:clamp(26px,4vw,38px);text-align:center;margin-bottom:12px}
.sub-secao{text-align:center;color:var(--tinta-suave);max-width:620px;margin:0 auto 48px}
.rodape{background:#0f172a;color:#cbd5e1;padding:56px 0 32px;font-size:14px}
.rodape a{color:#e2e8f0;text-decoration:none}
.rodape a:hover{text-decoration:underline}
.rodape-linha{border-top:1px solid #1e293b;margin-top:32px;padding-top:20px;color:#64748b;font-size:13px}
.zap{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;
  background:#25D366;display:flex;align-items:center;justify-content:center;
  box-shadow:0 10px 25px -8px rgba(0,0,0,.4);z-index:50}
@media(max-width:720px){
  .secao{padding:56px 0}
  .btn{width:100%}
}
`;

/** Botão flutuante de WhatsApp, comum a todos os layouts. */
export const botaoZap = (d: SiteData): string => {
  const url = linkWhatsapp(d.whatsapp || d.telefone, d.empresa);
  if (!url) return '';
  return `<a class="zap" href="${url}" target="_blank" rel="noopener" aria-label="Falar no WhatsApp">
  <svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884a9.82 9.82 0 016.988 2.9 9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
</a>`;
};

/** Envelope HTML final. */
/** Fica fora do rodape do cliente, numa faixa propria no fim da pagina. */
export const selo = (d: SiteData): string =>
  d.selo
    ? '<div class="selo-leadsage">Site criado com ' +
      '<a href="https://leadsageofc.vercel.app" target="_blank" rel="noopener">LeadSage</a></div>'
    : '';

export const cssSelo = `
.selo-leadsage{background:#0f172a;color:#94a3b8;text-align:center;
  padding:10px 16px;font-size:12.5px;letter-spacing:.2px}
.selo-leadsage a{color:#e2e8f0;font-weight:700;text-decoration:none}
.selo-leadsage a:hover{text-decoration:underline}
`;

/**
 * A camada de identidade. Vai DEPOIS do CSS do layout, de propósito:
 * precisa vencer as regras dele para trocar a voz visual da página.
 *
 * Sem os campos preenchidos não emite nada — site antigo continua
 * saindo exatamente igual ao que já estava publicado.
 */
export const cssIdentidade = (d: SiteData): string => {
  if (!d.tipografia && !d.cantos) return '';
  const t = TIPOGRAFIAS[d.tipografia || 'moderna'];
  const c = CANTOS[d.cantos || 'suave'];
  return `
body{font-family:${t.corpo}}
h1,h2,h3,.marca,.marca-iniciais,.btn{font-family:${t.titulos}}
h1,h2{letter-spacing:${t.espacamento}}
h3,.titulo-secao,.etiqueta{text-transform:${t.caixa}}
.btn{border-radius:${c.botao}}
figure,blockquote,.galeria figure,[class*="cart"],[class*="card"],[class*="caixa"],
[class*="bloco"],[class*="item"],[class*="servico"]{border-radius:${c.caixa}}
`;
};

export const documento = (d: SiteData, css: string, corpo: string): string =>
  `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(d.empresa)}${d.categoria ? ` — ${esc(d.categoria)}` : ''}</title>
<meta name="description" content="${esc(d.slogan || d.sobre).slice(0, 155)}">
<style>${cssBase(d)}${css}${cssIdentidade(d)}${d.selo ? cssSelo : ''}</style>
</head>
<body>
${corpo}
${selo(d)}
${botaoZap(d)}
</body>
</html>`;

/** Rodapé compartilhado. */
export const rodape = (d: SiteData): string => {
  const ig = linkInstagram(d.instagram);
  const tel = digitos(d.telefone);
  return `<footer class="rodape">
  <div class="container">
    <div style="display:flex;flex-wrap:wrap;gap:32px;justify-content:space-between">
      <div style="max-width:320px">
        <div class="marca" style="color:#fff;margin-bottom:12px">${marca(d, 36)}<span>${esc(d.empresa)}</span></div>
        ${d.sobre ? `<p style="color:#94a3b8">${esc(d.sobre).slice(0, 160)}</p>` : ''}
      </div>
      <div>
        <h3 style="color:#fff;font-size:15px;margin-bottom:12px">Contato</h3>
        ${tel ? `<p style="margin:0 0 6px"><a href="tel:+${tel}">${esc(d.telefone)}</a></p>` : ''}
        ${d.email ? `<p style="margin:0 0 6px"><a href="mailto:${esc(d.email)}">${esc(d.email)}</a></p>` : ''}
        ${ig ? `<p style="margin:0"><a href="${ig}" target="_blank" rel="noopener">Instagram</a></p>` : ''}
      </div>
      <div>
        ${d.endereco ? `<h3 style="color:#fff;font-size:15px;margin-bottom:12px">Onde estamos</h3><p style="color:#94a3b8;margin:0 0 6px">${esc(d.endereco)}</p>` : ''}
        ${d.horario ? `<p style="color:#94a3b8;margin:0">${esc(d.horario)}</p>` : ''}
      </div>
    </div>
    <div class="rodape-linha">© ${new Date().getFullYear()} ${esc(d.empresa)}. Todos os direitos reservados.</div>
  </div>
</footer>`;
};


/* ------------------------------------------------------------ imagens */

/**
 * Sem foto, um site fica com cara de rascunho — e era o principal motivo
 * de os nossos parecerem todos iguais. Quando o usuário não envia
 * imagem, o lugar dela recebe uma textura gerada em CSS a partir da cor
 * da marca: continua discreto, mas não fica um retângulo vazio.
 */
export const fundoDeCapa = (d: SiteData): string =>
  d.capa
    ? `background-image:linear-gradient(180deg,rgba(0,0,0,.25),rgba(0,0,0,.65)),url('${d.capa}');` +
      'background-size:cover;background-position:center'
    : `background-image:` +
      `radial-gradient(circle at 15% 20%,${ajustarCor(d.corPrimaria, 40)} 0%,transparent 45%),` +
      `radial-gradient(circle at 85% 75%,${d.corDestaque}55 0%,transparent 40%),` +
      `linear-gradient(140deg,${d.corPrimaria},${ajustarCor(d.corPrimaria, -55)})`;

export const temGaleria = (d: SiteData): boolean =>
  Boolean(d.galeria && d.galeria.filter(Boolean).length);

export const galeria = (d: SiteData, classe = 'galeria'): string => {
  const fotos = (d.galeria || []).filter(Boolean).slice(0, 4);
  if (!fotos.length) return '';
  return `<div class="${classe}">${fotos
    .map((src, i) => `<figure><img src="${src}" alt="${esc(d.empresa)} ${i + 1}" loading="lazy"></figure>`)
    .join('')}</div>`;
};

export const depoimentos = (d: SiteData): string => {
  const lista = (d.depoimentos || []).filter(x => x.texto.trim());
  if (!lista.length) return '';
  return `<div class="depoimentos">${lista
    .slice(0, 3)
    .map(
      x => `<blockquote>
      <p>${esc(x.texto)}</p>
      <cite>${esc(x.autor)}</cite>
    </blockquote>`
    )
    .join('')}</div>`;
};

/** Estilos comuns às peças visuais novas. */
export const cssMidia = `
figure{margin:0;overflow:hidden;border-radius:16px;background:#e5e7eb}
figure img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s ease}
figure:hover img{transform:scale(1.04)}
.galeria{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.galeria figure{aspect-ratio:4/3}
.depoimentos{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.depoimentos blockquote{margin:0;background:#fff;border:1px solid var(--linha);border-radius:18px;
  padding:26px;position:relative;box-shadow:0 1px 2px rgba(16,24,40,.04)}
.depoimentos blockquote::before{content:'"';position:absolute;top:6px;left:18px;
  font-size:58px;line-height:1;color:var(--destaque);opacity:.35;font-family:Georgia,serif}
.depoimentos p{margin:0 0 14px;position:relative;color:var(--tinta-suave);font-style:italic}
.depoimentos cite{font-style:normal;font-weight:700;font-size:14px}
`;
