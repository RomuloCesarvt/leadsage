import assert from 'node:assert/strict';
import { anoDaRetrospectiva, montarCenas, resumo, type Retrospectiva } from './retrospectiva';

const base: Retrospectiva = { ano: 2026, vazia: false, titulo: { nome: 'Só o começo', motivo: '' }, buscas: 0, leads: 0, cidades: 0, ramo_top: '', cidade_top: '', abordados: 0, mensagens_enviadas: 0,
  mensagens_recebidas: 0, respostas_do_robo: 0, responderam: 0, conversas: 0, reunioes: 0, vendas: 0, sites: 0, previas_abertas: 0, aberturas: 0, servicos: 0, dias_ativos: 0, melhor_dia: '',
  melhor_hora: null, serie: 'leads', meses: Array(12).fill(0), mes_campeao: null };
const ids = (r: Partial<Retrospectiva>, empresa = false) => montarCenas({ ...base, ...r }, empresa).map(c => c.id).join();

// aparece sozinha em dezembro e janeiro, todo ano
assert.equal(anoDaRetrospectiva(new Date(2026, 11, 1)), 2026);
assert.equal(anoDaRetrospectiva(new Date(2027, 0, 31)), 2026);
assert.equal(anoDaRetrospectiva(new Date(2027, 1, 1)), null);
assert.equal(anoDaRetrospectiva(new Date(2027, 10, 30)), null);
assert.equal(anoDaRetrospectiva(new Date(2027, 11, 5)), 2027);

// tela sem número não aparece
assert.equal(ids({ vazia: true }), '');
assert.equal(ids({ leads: 3, buscas: 1 }), 'leads');
assert.equal(ids({ leads: 3, vendas: 1, sites: 2, mes_campeao: 5 }), 'leads,sites,negocios,meses');
// modo empresa: serviço no lugar de site
assert.equal(ids({ sites: 2, servicos: 4 }, true), 'servicos');

// singular e plural
const [c] = montarCenas({ ...base, vendas: 1, reunioes: 1 });
assert.equal(`${c.antes} ${c.numero} ${c.depois}. ${c.detalhes[0]}`, 'Você fechou 1 negócio. 1 reunião marcada no caminho');
assert.deepEqual(resumo({ ...base, vendas: 1, leads: 1234 }), [{ valor: '1', rotulo: 'negócio fechado' }, { valor: '1.234', rotulo: 'clientes encontrados' }]);
const [cv] = montarCenas({ ...base, conversas: 20, melhor_dia: 'sábado', melhor_hora: 11 });
assert.equal(cv.detalhes[0], 'Seus clientes respondem mais no sábado e por volta das 11h');
console.log('retrospectiva: ok');
