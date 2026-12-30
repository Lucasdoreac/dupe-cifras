// WebCrypto do Node, a mesma interface do navegador. Frases inventadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarCofre, selar, abrirCofre, decifrar, lerEnvelope, ITERACOES } from './cofre.js';

const SENHA = 'uma senha inventada bem longa';
const SEGREDO = 'verso reservado inventado, com acentuação';

test('ida e volta, sem nada legível no que é guardado', async () => {
  const cofre = await criarCofre(SENHA);
  const guardado = await selar(cofre, SEGREDO);
  for (const trecho of [SENHA, SEGREDO, 'verso', Buffer.from(SEGREDO).toString('base64').slice(0, 16)]) assert.ok(!guardado.includes(trecho), trecho);
  assert.deepEqual(Object.keys(JSON.parse(guardado)), ['formato', 'versao', 'iteracoes', 'sal', 'iv', 'dados']);
  assert.equal((await abrirCofre(SENHA, guardado)).claro, SEGREDO);
  assert.equal(lerEnvelope(guardado).iteracoes, ITERACOES);
  assert.equal(cofre.chave.extractable, false);
});

test('IV novo a cada gravação e sal novo a cada cofre', async () => {
  const a = await criarCofre(SENHA), b = await criarCofre(SENHA);
  const usos = await Promise.all(Array.from({ length: 20 }, () => selar(a, SEGREDO)));
  assert.equal(new Set(usos.map(u => lerEnvelope(u).iv)).size, 20);
  assert.notEqual(a.sal, b.sal);
  await assert.rejects(decifrar(b, usos[0]), /Senha errada/);
});

test('senha errada, conteúdo alterado e cabeçalho rebaixado são recusados', async () => {
  const cofre = await criarCofre(SENHA);
  const guardado = await selar(cofre, SEGREDO);
  await assert.rejects(abrirCofre('outra senha inventada', guardado), /Senha errada/);
  const e = JSON.parse(guardado);
  const trocado = e.dados[5] === 'A' ? 'B' : 'A';
  await assert.rejects(abrirCofre(SENHA, JSON.stringify({ ...e, dados: e.dados.slice(0, 5) + trocado + e.dados.slice(6) })), /Senha errada/);
  await assert.rejects(abrirCofre(SENHA, JSON.stringify({ ...e, iteracoes: ITERACOES + 1 })), /Senha errada/);
  for (const ruim of [JSON.stringify({ ...e, iteracoes: 1000 }), JSON.stringify({ ...e, iteracoes: 1e9 }), '{quebrado', JSON.stringify({ musicas: [] })])
    await assert.rejects(abrirCofre(SENHA, ruim), /não é um catálogo protegido/);
});

test('senha curta não cria cofre', async () => {
  await assert.rejects(criarCofre('curta'), /pelo menos 10/);
});
