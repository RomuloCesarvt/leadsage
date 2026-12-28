import assert from 'node:assert/strict';
import { aparelhoDe, dentroDeOutroApp, passosParaInstalar } from './instalar';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
assert.equal(aparelhoDe(IPHONE, 5), 'iphone');
assert.equal(aparelhoDe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', 5), 'iphone');   // iPad se apresenta como Mac
assert.equal(aparelhoDe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', 0), 'computador');
assert.equal(aparelhoDe(ANDROID, 5), 'android');
assert.equal(aparelhoDe(PC), 'computador');
assert.ok(dentroDeOutroApp(IPHONE + ' Instagram 350.0') && !dentroDeOutroApp(IPHONE) && !dentroDeOutroApp(ANDROID));
assert.match(passosParaInstalar('iphone', false).join(), /Tela de Início/);
assert.match(passosParaInstalar('iphone', true)[0], /Safari/);
assert.match(passosParaInstalar('android', false).join(), /Instalar aplicativo/);
console.log('instalar: ok');
