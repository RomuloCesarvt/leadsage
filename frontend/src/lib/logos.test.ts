import assert from 'node:assert/strict';
import { FONTES, contraste, ideiasDoRamo, iniciais, legivel, lerSimbolo, linhasDoNome, montarLogos } from './logos';

assert.equal(iniciais('Clínica do Sorriso'), 'CS');
assert.equal(iniciais('Dr. João & Filhos'), 'JF');
assert.equal(iniciais('Aurora'), 'A');
assert.equal(iniciais('123'), '1');
assert.deepEqual(linhasDoNome('Studio Aurora'), ['Studio Aurora']);
assert.deepEqual(linhasDoNome('Clínica Odontológica Bem Sorrir'), ['Clínica Odontológica', 'Bem Sorrir']);
assert.deepEqual(linhasDoNome('Otorrinolaringologista'), ['Otorrinolaringologista']);
assert.ok(contraste(legivel('#ffee00'), '#ffffff') >= 3.2);
assert.equal(legivel('#0f4c81'), '#0f4c81');

// só entra caminho de desenho: nada de script ou atributo estranho vindo de fora
assert.deepEqual(lerSimbolo('<svg><path d="M1,2L3 4Z" opacity="0.2"/><path d="M5 5h2z"/></svg>'), [{ d: 'M1,2L3 4Z', claro: true }, { d: 'M5 5h2z', claro: false }]);
assert.deepEqual(lerSimbolo('<path d="M0 0" onload="x"/><path d="javascript:1"/><script>1</script>').map(t => t.d), ['M0 0']);

assert.equal(ideiasDoRamo('Dentista', '', '')[0].icone, 'tooth');
assert.equal(ideiasDoRamo('', 'Pizzaria do Zé', '')[0].icone, 'pizza');
assert.equal(ideiasDoRamo('Advocacia', '', '')[0].icone, 'scales');
assert.ok(ideiasDoRamo('Xis', 'Ypsilon', '').length >= 6);

const i = ideiasDoRamo('Pet shop', '', 'divertido'), a = montarLogos(i, ' Amigo Bicho ', ''), b = montarLogos(i, 'Amigo Bicho', '', 1);
assert.equal(a.length, 6);
assert.equal(new Set([...a, ...b].map(l => JSON.stringify(l))).size, 12);
assert.ok([...a, ...b].every(l => l.nome === 'Amigo Bicho' && FONTES[l.fonte] && contraste(l.cor, '#ffffff') >= 3.2));
assert.ok(montarLogos(i, 'Nome comprido demais para caber num selo', '').every(l => l.arranjo !== 'selo'));
assert.deepEqual(montarLogos([], 'x', ''), []);
console.log('logos: ok');
