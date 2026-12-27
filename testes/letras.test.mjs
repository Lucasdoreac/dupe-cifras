// Confere cada uma das 150 páginas. Com CIFRADOR=PASTA, compara também com as fichas de lá, verso a verso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { RAIZ, acordesDe, itensDe, lerPagina, palavras, sha, textoDe, verso, videoDe } from '../ferramentas/letras.mjs';

// A única página sem letra: fala de um grupo na rua, sem texto do autor no material (ver README).
const SEM_LETRA = ['dupe-fazendo-intervencao-poetica-no-onibus-com-o-coletivo-capitaes-da-areia'];
const ler = (...p) => readFile(join(RAIZ, ...p), 'utf8');
const itens = itensDe(await ler('index.html')), registro = JSON.parse(await ler('letras.json'));

test('índice, páginas e registro têm as mesmas 150 gravações', async () => {
  const slugs = itens.map(i => i.slug).sort();
  assert.equal(new Set(slugs).size, 150);
  assert.deepEqual((await readdir(join(RAIZ, 'm'))).map(a => a.replace(/\.html$/, '')).sort(), slugs);
  assert.deepEqual(Object.keys(registro).sort(), slugs);
  assert.deepEqual(slugs.filter(s => !registro[s].letra), SEM_LETRA);
  assert.match(await ler('index.html'), /150 gravações, 149 com letra e acordes/);
});

for (const [i, { slug, titulo }] of itens.entries()) test(`${i + 1} ${slug}`, async () => {
  const pagina = await ler('m', `${slug}.html`), lida = lerPagina(pagina), r = registro[slug];
  assert.equal(lida.texto.length, r.linhas); assert.equal(palavras(lida.texto.join(' ')).length, r.palavras);
  if (r.letra) { assert.equal(sha(lida.texto.join('\n')), r.letra); assert.ok(r.palavras > 0); assert.doesNotMatch(pagina, /class="seq"/); }
  else { assert.equal(r.linhas, 0); assert.match(pagina, /sem letra publicada/); }
  assert.equal(sha(lida.acordes.join('\n')), r.acordes, 'acordes mudaram');
  assert.equal(lida.video, r.video); assert.match(lida.video, /^[\w-]{11}(\?start=\d+)?$/);
  assert.equal((pagina.match(/<iframe /g) ?? []).length, 1); assert.equal((pagina.match(/class="fonte"/g) ?? []).length, 1);
  assert.doesNotMatch(pagina, /&amp;(amp|lt|gt|quot|#)|\uFFFD|<audio|\.(mp3|wav|m4a|ogg)\b/i);
  assert.equal(pagina, pagina.normalize('NFC'));
  const nav = [...(/<nav>(.*?)<\/nav>/s.exec(pagina)[1]).matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(nav, [itens[i - 1], itens[i + 1]].filter(Boolean).map(x => `${x.slug}.html`));
  for (const [, alvo] of pagina.matchAll(/(?:href|src)="(?!https?:)([^"]+)"/g)) assert.ok(existsSync(join(RAIZ, 'm', alvo)), alvo);
  const pasta = process.env.CIFRADOR;
  if (!pasta) return;
  const ficha = JSON.parse(await readFile(join(pasta, 'cifras', `dupe-${slug}`.slice(0, 80).replace(/-+$/, '') + '.json'), 'utf8'));
  assert.equal(ficha.titulo, titulo);
  assert.deepEqual(lida.texto, textoDe(ficha)); assert.deepEqual(lida.acordes, acordesDe(ficha)); assert.equal(lida.video, videoDe(ficha));
});

test('o acorde cai na sílaba certa e o texto não ganha nem perde letra', () => {
  const v = verso({ texto: '  Pé & <chão>', acordes: [{ acorde: 'Am', pos: 2 }, { acorde: 'G', pos: 9, incerta: true }] });
  assert.match(v, /<b>Am<\/b>Pé /); assert.match(v, /<b class=d>G\?<\/b>hão&gt;/);
  assert.deepEqual(lerPagina(`<section class="cifra">${v}</section>`).texto, ['Pé & <chão>']);
  assert.equal(verso({ texto: '   ', acordes: [{ acorde: 'E', pos: 0 }] }), '<p class="so"><b>E</b></p>');
});
