// Monta uma cópia estática para publicar em endereço exclusivo. Só copia arquivos; não publica nada.
// Uso: node editor/pacote.mjs https://cifras.SUA-CONTA.workers.dev PASTA_NOVA
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { podeGravarEm } from './core.js';

const [origem, destino] = process.argv.slice(2);
let valida = false;
try { valida = new URL(origem).origin === origem && podeGravarEm(origem, origem) && origem.startsWith('https:'); } catch {}
if (!valida || !destino) {
  console.error('Informe a origem exclusiva (https://nome.dominio, sem caminho, nunca github.io) e uma pasta nova.');
  process.exit(1);
}
await mkdir(destino, { recursive: true });
if ((await readdir(destino)).length) { console.error('A pasta de destino precisa estar vazia.'); process.exit(1); }

const raiz = fileURLToPath(new URL('.', import.meta.url));
const publico = join(destino, 'public');
await mkdir(publico);
for (const nome of ['index.html', 'app.js', 'core.js', 'armazem.js', 'cofre.js', 'cifrador.js', 'biblioteca.js', 'analise.js', 'analise.worker.js', 'editor.css']) {
  let texto = await readFile(join(raiz, nome), 'utf8');
  if (nome === 'index.html') {
    const marcado = texto.replace('name="origem-dedicada" content=""', `name="origem-dedicada" content="${origem}"`);
    if (marcado === texto) throw new Error('index.html sem a marca de origem dedicada');
    // O pacote tem só o cifrador: sem o catálogo do site, os links para ele saem.
    texto = marcado.replace(/ *<p><a id="voltar"[^\n]*\n/, '').replace(/ <a href="\.\.\/index\.html">Ver no catálogo<\/a>/, '');
  }
  await writeFile(join(publico, nome), texto);
}
await writeFile(join(publico, '_headers'), `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
`);
await writeFile(join(destino, 'wrangler.jsonc'), `${JSON.stringify({
  name: new URL(origem).hostname.split('.')[0],
  compatibility_date: '2026-12-21',
  preview_urls: false,
  assets: { directory: './public' },
}, null, 2)}\n`);
console.log(`Pacote pronto em ${destino} para ${origem}. Nada foi publicado.`);
