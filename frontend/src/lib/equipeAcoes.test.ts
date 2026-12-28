import { propostaDaOpcao, siteComTextos } from './equipeAcoes';

let falhas = 0;
const ok = (nome: string, cond: boolean) => { console.log(`  ${cond ? 'PASS' : 'FALHA'}  ${nome}`); if (!cond) falhas++; };
const textos = { capas: ['x'], sobre: 'Padaria de família no centro.', botao: 'Fazer pedido', servicos: ['Pães', 'Bolos', 'Salgados'].map(t => ({ titulo: t, descricao: `${t} feitos no dia` })) };
const lead = { id: 'l1', company: 'Padaria Sol', niche: 'Padaria', city: 'Bauru', phone: '5514999990000' };

const novo = siteComTextos(lead, null, textos, 'Bauru acorda com pão quente');
const d = JSON.parse(novo.builder_data);
ok('lead sem site: abre um novo, com o lead junto', novo.id === '' && novo.lead.id === 'l1' && !!novo.template);
ok('a frase escolhida vai como está, mesmo com a cidade', d.slogan === 'Bauru acorda com pão quente');
ok('sobre, serviços e botão entram', d.sobre === textos.sobre && d.servicos[0].titulo === 'Pães' && d.ctaPrincipal === 'Fazer pedido');

const antigo = { id: 's1', template: 'Prêmio Chanfrado', builder_data: JSON.stringify({ ...d, corPrimaria: '#123456', capa: 'https://x.com/a.jpg', slogan: 'velho', telefone: '+5514' }) };
const ed = siteComTextos(lead, antigo, textos, 'Nova frase');
const e = JSON.parse(ed.builder_data);
ok('site que já existe: mesmo id e modelo', ed.id === 's1' && ed.template === 'Prêmio Chanfrado');
ok('cores, foto e contato do dono ficam', e.corPrimaria === '#123456' && e.capa === 'https://x.com/a.jpg' && e.telefone === '+5514' && e.slogan === 'Nova frase');
const semCampos = siteComTextos(lead, { id: 's2', builder_data: '{quebrado' }, textos, 'Nova');
ok('site sem os campos do construtor é remontado no mesmo id', semCampos.id === 's2' && JSON.parse(semCampos.builder_data).empresa === 'Padaria Sol');
ok('poucos serviços não apagam os do site', JSON.parse(siteComTextos(lead, antigo, { ...textos, servicos: textos.servicos.slice(0, 1) }, 'N').builder_data).servicos.length === d.servicos.length);

const p = propostaDaOpcao('l1', { nome: 'Recomendada', inclui: ['Site', 'Google'], para_quem: 'Quem quer crescer', valor: '' });
ok('proposta leva lead e escopo, sem inventar valor', p.lead_id === 'l1' && p.escopo.includes('- Google') && p.valor === '');

if (falhas) { console.log(`\n=========== ${falhas} FALHARAM ===========`); process.exit(1); }
console.log('\n=========== TUDO PASSOU ===========');
