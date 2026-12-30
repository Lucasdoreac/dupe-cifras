import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const home = new URL('https://lucasdoreac.github.io/dupe-cifras/');
const app = 'https://lucasdoreac.github.io/cifrador/';
const index = readFileSync('index.html', 'utf8');
const page = readFileSync('cifrador/index.html', 'utf8');
const links = html => [...html.matchAll(/<a [^>]*?href="([^"]+)"/g)]
  .map(m => m[1]);

test('catálogo → Cifrador → catálogo, sem redirecionamento', () => {
  assert.doesNotMatch(index + page, /http-equiv=["']refresh/i);
  const nav = index.match(/<nav [^>]+>.*?<\/nav>/s)[0];
  assert.match(nav, /href="cifrador\/">Cifrador<\/a>/);
  const landing = new URL(links(nav)[0], home);
  assert.equal(landing.href, home.href + 'cifrador/');
  assert.ok(page.includes('<link rel="canonical" href="' + landing.href + '">'));
  assert.equal(new URL(links(page)[0], landing).href, home.href);
  assert.equal((index.match(/href="m\//g) ?? []).length, 150);
  assert.match(index, /type="search"/);
});

test('destinos e navegação nativa', () => {
  assert.deepEqual(links(page).slice(1), ['?artista=dupe', 'editor/', 'karaoke/'].map(p => app + p));
  assert.doesNotMatch(page, /tabindex|<script|<form/i);
  assert.match(page, /name="viewport"/);
  assert.match(page, /href="\.\.\/estilo.css"/);
});
