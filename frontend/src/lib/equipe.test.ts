import { linkDoWhats, oQueFalta, pedeLead, pedeTexto, type Especialista } from './equipe';

let falhas = 0;
const ok = (nome: string, cond: boolean) => { console.log(`  ${cond ? 'PASS' : 'FALHA'}  ${nome}`); if (!cond) falhas++; };
const e = (x: Partial<Especialista>): Especialista => ({ id: 'x', nome: 'X', grupo: 'G', descricao: '', precisa: [], ...x });
const nada = { lead: '', site: '', texto: '' };

ok('quem não precisa de nada pode consultar', oQueFalta(e({}), nada) === '');
ok('pede o lead obrigatório', oQueFalta(e({ precisa: ['lead'] }), nada) === 'Escolha um lead');
ok('lead opcional aparece mas não trava', pedeLead(e({ lead_opcional: true })) && oQueFalta(e({ lead_opcional: true }), nada) === '');
ok('pede o site', oQueFalta(e({ precisa: ['site'] }), nada) === 'Escolha um site');
ok('texto só com espaço não vale', oQueFalta(e({ precisa: ['texto'] }), { ...nada, texto: '     ' }) === 'Escreva o texto');
ok('texto opcional aparece', pedeTexto(e({ texto_opcional: 'Algo?' })));
ok('número sem 55 ganha o 55', linkDoWhats('14999990000', 'oi').startsWith('https://wa.me/5514999990000?text=oi'));
ok('número com 55 não ganha outro', linkDoWhats('5514999990000', 'oi').startsWith('https://wa.me/5514999990000?'));
ok('fixo com DDD 55 (RS) ganha o país', linkDoWhats('5532221100', 'oi').startsWith('https://wa.me/555532221100?'));
ok('número curto não vira link', linkDoWhats('190', 'oi') === '');

if (falhas) { console.log(`\n=========== ${falhas} FALHARAM ===========`); process.exit(1); }
console.log('\n=========== TUDO PASSOU ===========');
