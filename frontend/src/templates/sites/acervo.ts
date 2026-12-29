/**
 * Acervo de fotos aprovadas A OLHO, por ramo.
 *
 * A busca no banco de imagens traz "o que bate com a palavra": carro antigo para oficina, vitrine de escola inglesa para padaria.
 * Foto fraca é o que mais faz um site parecer amador. Aqui cada foto foi vista e escolhida: as de `capas` aguentam a tela inteira
 * com texto por cima, as de `apoio` completam a página e as de `servicos` mostram exatamente aquele serviço.
 * São fotos do Pexels (uso comercial livre). Ramo que não está aqui continua usando a busca.
 *
 * Para incluir uma foto: abra-a, confira que não tem marca, texto em outro idioma nem assunto de outro ramo, e só então some o número.
 */
import { hashDe } from './variedade';

type Grupo = {
  id: string;
  /** início de palavra do ramo (sem acento); espaço no fim = palavra inteira. A chave mais longa vence. */
  chaves: string[];
  /** se o ramo tiver uma destas palavras, não é este grupo */
  fora?: string[];
  capas: number[];
  apoio: number[];
  servicos?: [RegExp, number][];
};

const G: Grupo[] = [
  { id: 'barbearia', chaves: ['barbear', 'barbeiro', 'barber', 'salao masculino'],
    capas: [1813272, 2061820, 3998429, 1805600, 2076932], apoio: [1570807, 3998414, 1319460, 1319459, 2040189, 1453005, 897262, 1319461],
    servicos: [[/corte e barba|combo|completo/, 3998429], [/barba|navalha/, 1319461], [/sobrancelha|acabamento|pezinho|pigment/, 897262], [/hidrat|lavagem|tratamento/, 3993444], [/corte|degrade|cabelo|tesoura/, 1570807]] },
  { id: 'tatuagem', chaves: ['tatuag', 'tatuador', 'tattoo'], capas: [1304469, 2183132, 955938], apoio: [955938, 1304469, 2183132],
    servicos: [[/blackwork|geometr|preto/, 1304469], [/color/, 2183132], [/fineline|traco|autoral|personaliz|sob medida/, 955938]] },
  { id: 'padaria', chaves: ['padaria', 'panific', 'paes'],
    capas: [1070946, 1387070, 461060, 298217], apoio: [3218467, 205961, 745988, 1721934, 1775043, 1756062, 302899],
    servicos: [[/encomend|festa|casament/, 1070850], [/pao de queijo|frios|salgad/, 0], [/pao|paes|fornad|fermenta/, 1387070], [/bolo|torta|doce|confeit/, 1721934], [/cafe/, 302899]] },
  { id: 'cafe', chaves: ['cafeteria', 'cafe ', 'cafes ', 'coffee'], capas: [302899, 312418, 1307698, 2396220], apoio: [894695, 1833586, 1126728, 2144112, 1126359],
    servicos: [[/grao|torra/, 894695], [/doce|bolo|torta|sobremesa/, 2144112], [/cafe|espresso|cappuccino/, 312418]] },
  { id: 'doces', chaves: ['confeit', 'doceria', 'doceira', 'doces', 'bolo', 'chocolat', 'brigader', 'brigadeir'],
    capas: [291528, 1126359, 1070850, 2144112], apoio: [3026804, 1055272, 132694, 1721934, 205961],
    servicos: [[/casament|encomend|festa|decorad/, 1070850], [/cupcake|docinho|doces/, 1055272], [/brownie|chocolate/, 3026804], [/torta|cheesecake/, 1126359], [/bolo/, 291528]] },
  { id: 'pizza', chaves: ['pizz'], capas: [905847, 1566837, 2619967, 2147491], apoio: [315755, 825661, 262978, 941861],
    servicos: [[/doce|sobremesa/, 0], [/forno|lenha|artesan/, 905847], [/pizza|sabor|cardapio/, 2619967], [/reserva|salao|evento/, 941861]] },
  { id: 'hamburguer', chaves: ['hamburg', 'burger', 'lanchonete', 'lanches'], capas: [2983101, 1639562, 3616956, 2271107, 1556688, 3219547], apoio: [1639557, 1251198, 2282532, 70497, 1639565],
    servicos: [[/porc|batata|combo/, 2271107], [/burger|hamburg|lanche|artesan|cardapio/, 1639557]] },
  { id: 'japones', chaves: ['japones', 'sushi', 'temaker', 'oriental'], capas: [2098085, 2323398, 3147493], apoio: [357756, 858501, 1148086, 8951198, 884600],
    servicos: [[/combinad|rodizio|festa/, 2323398], [/lamen|quente/, 884600], [/sashimi|nigiri/, 2098085], [/sushi|cardapio|hot/, 3147493]] },
  { id: 'restaurante', chaves: ['restaurant', 'bistro', 'gastronom', 'cantina', 'self service'], capas: [262978, 941861, 1267320, 67468], apoio: [958545, 696218, 5490965, 1624487, 2144112],
    servicos: [[/evento|reserva|confratern|comemora/, 696218], [/bebida|drink|vinho/, 5490965], [/sobremesa/, 2144112], [/prato|almoco|cardapio|refeic/, 262978]] },
  { id: 'bar', chaves: ['bar ', 'bares ', 'pub ', 'pubs ', 'choperia', 'boteco'], capas: [5490965, 696218, 941861], apoio: [3171837, 2983101, 2271107] },
  { id: 'odonto', chaves: ['odonto', 'dentist', 'ortodont', 'implante dent', 'endodont', 'periodont'],
    capas: [3845810, 3845625, 4269693, 305568], apoio: [3779705, 305568, 6812500, 3845810, 4269693],
    servicos: [[/clareament/, 6529110], [/implante|protese/, 6502306], [/ortodont|aparelho|alinhador/, 6812500], [/restaura|carie|canal/, 5622270], [/limpeza|avalia|preven|consulta/, 4269693]] },
  { id: 'oficina', chaves: ['mecan', 'oficina', 'auto center', 'centro automot', 'auto eletric', 'troca de oleo', 'alinhament', 'borrachar'], fora: ['costura', 'industrial'],
    capas: [4489702, 4489749, 6870320, 3807277, 3806249], apoio: [2244746, 13065690, 5835359, 1409999, 3806288, 8985454, 4116193],
    servicos: [[/ar condicionado/, 0], [/oleo|filtro/, 13065690], [/freio|suspens/, 4489749], [/eletric|injec|diagnost|scanner/, 4116193], [/alinha|balanc|pneu|roda/, 3806249], [/mecanic|motor|revis/, 3807277]] },
  { id: 'pet', chaves: ['pet ', 'pets ', 'petshop', 'veterin', 'banho e tosa', 'canil', 'adestr'], capas: [2253275, 1108099, 1805164, 6816860], apoio: [5731865, 6131004, 7210754, 5731861, 1254140, 1571076],
    servicos: [[/banho|tosa|higiene/, 6816860], [/creche|passei|adestr|hosped/, 7210754], [/gato|felin/, 1571076]] },
  { id: 'estetica', chaves: ['estetic', 'harmoniza', 'spa ', 'spas ', 'massag', 'massoterap', 'depila', 'day spa', 'limpeza de pele', 'bem estar'], fora: ['automot', 'pet'],
    capas: [3985329, 3757942, 3764568, 5069432], apoio: [3985338, 3865792, 3997993, 3985360, 3997989, 6187645],
    servicos: [[/harmoniz|botox|toxina|injetav|preench/, 7581577], [/laser/, 3738355], [/massag|relax|drenag/, 3865792], [/peeling|mascara|hidrat/, 5069432], [/corpora/, 6187645], [/facia|pele/, 3985338]] },
  { id: 'salao', chaves: ['salao de bele', 'salao', 'salon', 'cabelei', 'beleza', 'escovaria', 'capilar'], fora: ['festa', 'evento'],
    capas: [3993324, 3065209, 3356170, 705255], apoio: [3993449, 3992874, 853427, 3738339, 939836],
    servicos: [[/noiva/, 2253870], [/unha|manicure|pedicure/, 3997391], [/tratamento|hidrat/, 3993449], [/escova|penteado|mecha|luzes/, 3065209], [/cabelo|corte|color/, 3356170]] },
  { id: 'unhas', chaves: ['manicure', 'unha', 'nail'], capas: [3997391, 939836, 973405], apoio: [7755506, 973405, 939836], servicos: [[/gel|along|fibra/, 939836], [/manicure|pedicure|unha/, 3997391]] },
  { id: 'academia', chaves: ['academia', 'fitness', 'crossfit', 'muscula', 'personal', 'studio de treino', 'treino', 'funcional'], fora: ['danca', 'natac', 'luta', 'jiu', 'musica'],
    capas: [1552242, 1954524, 1552106, 3490348, 2204196], apoio: [841130, 3253501, 4162491, 416778, 3838937, 4164761],
    servicos: [[/coletiv|cross|funcional/, 1552242], [/personal/, 2204196], [/cardio|esteira/, 1954524], [/abdom|along|mobil/, 416778], [/muscula|forca/, 3838937]] },
  { id: 'pilates', chaves: ['pilates', 'yoga', 'ioga'], capas: [6111616, 3820296], apoio: [416778, 5793991, 3820296] },
  { id: 'nutricao', chaves: ['nutri', 'dietist'], capas: [1640777, 1640774, 1132047], apoio: [3872373, 2255935, 1300972], servicos: [[/plano|cardapio/, 1640774], [/reeduc|habito|aliment/, 3872373]] },
  { id: 'fisio', chaves: ['fisioterap', 'quiropr', 'osteopat', 'reabilit'], capas: [5793991, 20860586, 6111616], apoio: [5473182, 4506109],
    servicos: [[/avalia/, 20860586], [/dor|coluna|postura/, 4506109], [/pilates|reabil|movimento|fortalec/, 6111616], [/manual|massag|liberac/, 5473182]] },
  { id: 'psicologia', chaves: ['psicolog', 'psican', 'terapeut', 'psicoterap', 'terapia'], fora: ['ocupacional', 'capilar'], capas: [4101143, 7176319, 7176026], apoio: [5699456, 4098232], servicos: [[/individual|adulto/, 4101143], [/avalia/, 5699456]] },
  { id: 'clinica', chaves: ['clinica medic', 'clinicas medic', 'medico', 'medica', 'consultorio', 'cardiolog', 'dermatolog', 'ginecolog', 'pediatr', 'gastro', 'endocrin', 'neurolog', 'urolog', 'ortoped', 'geriatr', 'clinico geral', 'centro medic', 'saude'], fora: ['veterin', 'pet', 'produto', 'plano', 'convenio'],
    capas: [7579831, 7089401, 8376277, 4173251], apoio: [5215024, 5407206, 7088530, 4225880, 8460157, 4386467],
    servicos: [[/exame|imagem|diagnost/, 7088530], [/check|preven/, 4386467], [/consulta|avalia/, 7089401], [/consulta|avalia/, 8376277], [/acompanh|retorno/, 7579831]] },
  { id: 'advocacia', chaves: ['advoga', 'advoca', 'juridic', 'direito'], capas: [5668882, 8112199, 5669602, 4427430], apoio: [5668858, 5668473, 8111868, 3760067], servicos: [[/contrat|empres|consult/, 3760067]] },
  { id: 'contabil', chaves: ['contab', 'contador'], capas: [3760067, 5668858, 8111868], apoio: [6801648, 3184292, 265087], servicos: [[/abertura|empresa/, 3760067], [/mensal|impost|relator|fiscal/, 6801648]] },
  { id: 'imoveis', chaves: ['imobili', 'imove', 'corretor de imove', 'corretores de imove'], capas: [1396122, 106399, 323780, 1571460, 5997996], apoio: [1643383, 276724, 2724749, 1457842, 1080721, 259588, 8293778],
    servicos: [[/venda|vender/, 1396122], [/compra/, 8293778], [/loca|alug/, 1643383], [/avalia|consult/, 7641824]] },
  { id: 'interiores', chaves: ['arquitet', 'interior', 'design de interior', 'movel planej', 'moveis planej', 'moveis', 'marcenar', 'decorador'], capas: [1571460, 2724749, 276724, 1643383], apoio: [1457842, 1080721, 834892, 3760529],
    servicos: [[/cozinha|planejad|sob medida/, 2724749], [/projeto|planta/, 834892], [/interior|sala|ambient/, 276724]] },
  { id: 'construcao', chaves: ['constru', 'reforma', 'pedreiro', 'empreit', 'engenh', 'pintor', 'pintura', 'gesso'], fora: ['material', 'materiais', 'automot', 'software', 'loja'], capas: [1216589, 8961065, 6474471, 7218525], apoio: [585419, 1249611, 5691622, 834892, 2219024],
    servicos: [[/eletric/, 257736], [/hidraul|encan/, 5691629], [/projeto|planej/, 834892], [/pintura|acabament|revest/, 7218525], [/reforma/, 6474471], [/obra|constru/, 8961065]] },
  { id: 'eletrica', chaves: ['eletricist', 'instalacoes eletric', 'servicos eletric', 'eletrica'], fora: ['auto', 'automot'], capas: [8005397, 257736], apoio: [442150, 1249611, 8853502], servicos: [[/quadro|disjunt|padrao/, 257736], [/instala|reparo|manuten/, 8005397]] },
  { id: 'solar', chaves: ['energia solar', 'solar', 'fotovolt'], capas: [9875441, 8853502, 356036], apoio: [9875414, 433308], servicos: [[/instala/, 8853502], [/residen/, 9875414]] },
  { id: 'limpeza', chaves: ['limpeza', 'diarist', 'higieniz', 'conservador'], fora: ['pele', 'piscina', 'produto', 'caixa', 'fossa'], capas: [6195125, 6196688, 3768910], apoio: [4239091, 4239031, 4108715, 4107278, 4239146],
    servicos: [[/vidro|janela/, 3768910], [/tapete|carpete|estofad|sofa/, 4107278], [/residen|casa|comerc|empres|pos obra/, 6196688]] },
  { id: 'hortifruti', chaves: ['hortifrut', 'quitanda', 'mercearia', 'emporio', 'supermercad', 'mercado', 'minimercad'], fora: ['livre', 'financeir', 'pesquisa'], capas: [2292919, 1300972, 2252584], apoio: [2255935, 1132047], servicos: [[/fruta/, 1132047], [/verdura|legume|horti/, 1300972]] },
  { id: 'acougue', chaves: ['acougue', 'casa de carne'], capas: [65175, 618775], apoio: [618775, 65175], servicos: [[/carne|corte|churras/, 65175]] },
  { id: 'flores', chaves: ['floricult', 'florar', 'flores', 'florista'], capas: [931177, 169190], apoio: [1616113, 1084188], servicos: [[/buque|flores|arranjo/, 931177], [/evento|casament|decora/, 169190], [/planta|vaso/, 1084188]] },
  { id: 'agro', chaves: ['agro', 'rural', 'fazenda', 'trator'], fora: ['pet', 'hotel'], capas: [2933243, 974314, 2132171], apoio: [974314, 2132171, 2933243] },
  { id: 'veiculos', chaves: ['concession', 'seminov', 'veicul', 'carros', 'automove', 'revenda'], fora: ['locad', 'pesad', 'gas'], capas: [3311574, 3802510, 116675, 7144176], apoio: [210019, 1007410, 170811, 7144211],
    servicos: [[/seminov|usado/, 1007410], [/novo/, 116675], [/avalia|financ|consor|troca/, 7144211]] },
  { id: 'lavajato', chaves: ['lava jato', 'lava rapido', 'lavajato', 'estetica automot', 'polimento', 'lavagem de carro'], capas: [6872577, 6873086, 4870705], apoio: [3802510, 4870705, 6873086], servicos: [[/roda|pneu/, 4870705], [/lavagem/, 6873086], [/polimento|vitrif|cristal/, 6872577]] },
  { id: 'moda', chaves: ['moda', 'roupa', 'boutique', 'vestuar', 'brecho'], capas: [3965545, 5698851, 1488463, 994523], apoio: [3735641, 934070, 2866119, 298863], servicos: [[/acessor|calcad|sapato/, 298863], [/colec|novidad|peca/, 5698851]] },
  { id: 'infantil', chaves: ['escola infantil', 'escolas infant', 'educacao infantil', 'creche', 'bercario', 'maternal'], fora: ['pet', 'cao', 'caes'], capas: [8613089, 8535230], apoio: [5212345, 8535230, 8613089] },
  { id: 'escola', chaves: ['escola', 'idioma', 'ingles', 'curso', 'colegio', 'reforco', 'faculdade'], fora: ['danca', 'musica', 'natac', 'futebol', 'autoescola', 'luta', 'culinar', 'transporte', 'beleza', 'direcao', 'material'], capas: [5212345, 3184328, 1181534], apoio: [5905709, 3401403, 4778621, 5088008],
    servicos: [[/online|distancia/, 5905709], [/turma/, 5212345], [/material/, 5088008], [/individual|acompanh|reforco/, 4778621]] },
  { id: 'eventos', chaves: ['evento', 'festa', 'buffet', 'cerimonial', 'casament'], fora: ['fotograf', 'artigo', 'fantasia', 'infantil', 'loja'], capas: [1616113, 169190, 2291462, 169198], apoio: [1395967, 587741, 3171837, 2253870],
    servicos: [[/casament/, 2291462], [/anivers|festa/, 587741], [/corporat|empresa/, 2608517], [/buffet|cardapio|gastron/, 1395967], [/decora/, 169190]] },
  { id: 'fotografia', chaves: ['fotograf'], capas: [2253870, 1024993, 1983037], apoio: [3014856, 265722, 3171837], servicos: [[/casament|casal/, 2253870], [/festa|evento|anivers/, 3171837]] },
  { id: 'hotel', chaves: ['hotel', 'hoteis', 'pousada', 'resort', 'hosped', 'hostel'], fora: ['pet', 'cao', 'caes', 'site', 'animai'], capas: [338504, 189296, 1134176, 258154], apoio: [271624, 164595, 237371, 2373201, 271618],
    servicos: [[/acomod|quarto|suite/, 237371], [/lazer|piscina/, 189296], [/lazer|piscina/, 2373201], [/cafe/, 302899]] },
  { id: 'digital', chaves: ['marketing', 'agencia', 'publicid', 'software', 'tecnolog', 'desenvolvimento', 'coworking'], fora: ['viage', 'viagen', 'turism', 'emprego', 'modelo'], capas: [3184291, 3182812, 3184418], apoio: [3183150, 3184292, 3861958, 7988079, 1181675],
    servicos: [[/diagnost|relator|analis/, 3184292], [/desenvolv|sistema|software|site/, 1181675], [/planej|estrateg|reuni/, 3183150]] },
];

const limpar = (t: unknown): string => ` ${String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

export const grupoDoAcervo = (ramo: unknown): Grupo | null => {
  const alvo = limpar(ramo);
  let melhor: Grupo | null = null, pontos = 0;
  for (const g of G) {
    if (g.fora?.some(p => alvo.includes(` ${p}`))) continue;
    for (const c of g.chaves) if (alvo.includes(` ${c}`) && c.trim().length > pontos) { melhor = g; pontos = c.trim().length; }
  }
  return melhor;
};

export const fotoPexels = (id: number, largura = 1600): string => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?w=${largura}`;

const girar = <T>(l: T[], h: number): T[] => { const r = h % Math.max(1, l.length); return [...l.slice(r), ...l.slice(0, r)]; };

/** As fotos desta empresa: a primeira é a da capa. Duas empresas do mesmo ramo começam em fotos diferentes; a mesma cai sempre na mesma. */
export const fotosDoAcervo = (ramo: unknown, empresa: string): string[] => {
  const g = grupoDoAcervo(ramo);
  if (!g) return [];
  const h = hashDe(`${empresa}|foto`);
  const capas = girar(g.capas, h);
  // as fotos que mostram um serviço ficam por último: assim sobram para o cartão daquele serviço
  const deServico = new Set((g.servicos || []).map(([, id]) => id));
  const apoio = girar(g.apoio, h >>> 4);
  const resto = [...apoio.filter(id => !deServico.has(id)), ...capas.slice(1).filter(id => !deServico.has(id)), ...apoio, ...capas.slice(1)];
  return [...new Set([capas[0], ...resto])].map(id => fotoPexels(id));
};

/** Põe em cada serviço a foto que mostra aquele serviço (só quando existe uma certa; nunca uma "parecida"), sem repetir foto. */
export const fotografarServicos = <T extends { titulo: string; foto?: string }>(ramo: unknown, servicos: T[], usadas: string[] = []): T[] => {
  const g = grupoDoAcervo(ramo);
  if (!g?.servicos) return servicos;
  const ja = new Set(usadas);
  return servicos.map(s => {
    if (s.foto) return s;
    const alvo = limpar(s.titulo);
    // a primeira regra que casa decide; número 0 = "não temos foto deste serviço". Só cai na regra seguinte se a foto já foi usada
    let url = '';
    for (const [re, id] of g.servicos!) {
      if (!re.test(alvo)) continue;
      if (!id) break;
      if (!ja.has(fotoPexels(id))) { url = fotoPexels(id); break; }
    }
    if (!url) return s;
    ja.add(url);
    return { ...s, foto: url };
  });
};

/** Endereço de banco de imagens (não é foto do próprio negócio): ao refazer um site antigo, estas dão lugar às do acervo. */
export const ehFotoDeBanco = (u: unknown): boolean => /^https:\/\/([a-z0-9-]+\.)*(pexels\.com|stocksnap\.io|openverse\.org|unsplash\.com|pixabay\.com)\//i.test(String(u ?? ''));

export const todosOsGrupos = (): Grupo[] => G;
