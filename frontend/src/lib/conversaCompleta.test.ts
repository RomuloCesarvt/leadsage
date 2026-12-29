import assert from 'node:assert/strict';
import { aindaEsperando, chaveDoTelefone, juntarFalas } from './conversaCompleta';
import type { MensagemWhats } from './conectorLocal';

const T = Math.floor(Date.parse('2026-12-29T12:00:00Z') / 1000);
const em = (s: number) => new Date((T + s) * 1000).toISOString();
const w = (id: string, texto: string, minha: boolean, s: number): MensagemWhats => ({ id, texto, minha, quando: T + s, tipo: 'text', midia: false, status: 2 });

// o caso do cliente: o WhatsApp só trouxe o nosso lado; a resposta dele estava guardada no LeadSage
const so = juntarFalas([w('1', 'Posso te mostrar uma ideia?', true, 0)], [
  { de: 'robo', texto: 'Posso te mostrar uma ideia?', em: em(3) }, { de: 'contato', texto: 'Pode sim', em: em(60) }]);
assert.deepEqual(so.map(m => [m.texto, m.minha, m.autor]), [['Posso te mostrar uma ideia?', true, 'robo'], ['Pode sim', false, undefined]]);

// as duas fontes iguais não duplicam, por id ou por texto; a mesma palavra dita horas depois é outra fala
const dup = juntarFalas([w('a', 'Ok', false, 0), w('b', 'Ok', false, 9000)], [
  { de: 'contato', texto: 'ok ', em: em(5), meta_id: 'a' } as any, { de: 'contato', texto: 'Ok', em: em(9002) }]);
assert.equal(dup.length, 2);

// resposta do robô mandada em pedaços não aparece de novo inteira
const pedacos = juntarFalas([w('1', 'O site completo fica em R$ 1.500.', true, 0), w('2', 'Quer ver uma prévia primeiro?', true, 5)],
  [{ de: 'robo', texto: 'O site completo fica em R$ 1.500.\n\nQuer ver uma prévia primeiro?', em: em(6) }]);
assert.equal(pedacos.length, 2);

// ordem pelo horário e aviso de falha
const f = juntarFalas([w('2', 'depois', false, 50)], [{ de: 'voce', texto: 'antes', em: em(0), entrega: 'falhou', erro: 'sem conexão' }]);
assert.deepEqual(f.map(m => m.texto), ['antes', 'depois']);
assert.equal(f[0].falhou, 'sem conexão');

for (const n of ['5511964623668', '551164623668', '(11) 96462-3668', '1164623668', '551164623668@c.us', '5511964623668:12@s.whatsapp.net']) assert.equal(chaveDoTelefone(n), '1164623668', n);
assert.notEqual(chaveDoTelefone('5511964623668'), chaveDoTelefone('5521964623668'));
assert.equal(chaveDoTelefone('128625865191513@lid'), '128625865191513');

const p = [{ ...w('p1', 'Oi', true, 100) }];
assert.equal(aindaEsperando(p, [w('x', 'Oi', true, 102)], T + 110).length, 0);
assert.equal(aindaEsperando(p, [w('x', 'Oi', true, -500)], T + 110).length, 0, 'relógio errado não duplica');
assert.equal(aindaEsperando([{ ...p[0], iguaisAntes: 1 }], [w('x', 'Oi', true, -500)], T + 110).length, 1, 'o "Oi" de antes não confirma o de agora');
assert.equal(aindaEsperando(p, [], T + 400).length, 0);
console.log('conversaCompleta: ok');
