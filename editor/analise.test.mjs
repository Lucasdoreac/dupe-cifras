// Sinais sintéticos (ver sintese.js). Medem o método em condições limpas, não em música gravada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analisar, TAXA } from './analise.js';
import { TRIADE, trecho, juntar, ruido } from './sintese.js';

const acordes = r => r.segmentos.filter(s => s.acorde).map(s => s.acorde);

test('sequência de tríades sai na ordem, com tempos próximos do real', () => {
  const r = analisar(juntar(...['C', 'G', 'Am', 'F'].map(n => trecho(TRIADE[n], 2, TAXA))));
  assert.deepEqual(acordes(r), ['C', 'G', 'Am', 'F']);
  r.segmentos.forEach((s, i) => assert.ok(Math.abs(s.inicio - i * 2) < 0.4, `${s.acorde} começa em ${s.inicio}`));
  assert.ok(r.segmentos.every(s => s.classe === 'provavel'), JSON.stringify(r.segmentos));
  assert.equal(r.segmentos.at(-1).fim, 8);
});

test('gravação desafinada em um terço de semitom ainda cai nas mesmas notas', () => {
  const r = analisar(juntar(...['D', 'Em'].map(n => trecho(TRIADE[n], 2, TAXA, { desafinacao: -33 }))));
  assert.deepEqual(acordes(r), ['D', 'Em']);
  assert.ok(Math.abs(r.afinacao + 33) <= 8, String(r.afinacao));
});

test('silêncio é dito como silêncio, sem inventar acorde', () => {
  const r = analisar(new Float32Array(TAXA * 4));
  assert.deepEqual(r.segmentos.map(s => [s.classe, s.acorde]), [['silencio', '']]);
  const meio = analisar(juntar(trecho(TRIADE.C, 2, TAXA), new Float32Array(TAXA * 2), trecho(TRIADE.F, 2, TAXA)));
  assert.deepEqual(meio.segmentos.map(s => s.acorde || s.classe), ['C', 'silencio', 'F']);
});

test('ruído e nota solta não viram acorde provável', () => {
  for (const sinal of [ruido(4, TAXA), trecho([60], 4, TAXA)]) {
    const r = analisar(sinal);
    assert.ok(r.segmentos.every(s => s.classe !== 'provavel'), JSON.stringify(r.segmentos));
  }
});

test('arquivo mais curto que a janela e progresso de 0 a 1', () => {
  const passos = [];
  const r = analisar(trecho(TRIADE.G, 0.2, TAXA), p => passos.push(p));
  assert.equal(r.segmentos.length, 1);
  assert.equal(passos[0], 0);
  assert.equal(passos.at(-1), 1);
});
