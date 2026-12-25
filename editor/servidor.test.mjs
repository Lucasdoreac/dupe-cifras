// Só material sintético, em pasta temporária. Pedidos crus, para o caminho e os cabeçalhos chegarem como escritos.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, rename, symlink, truncate, realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciar } from './servidor.mjs';
import { adicionar, listar, remover } from './biblioteca-cli.mjs';

const SEGREDO = 'segredo-que-nao-pode-sair';

function pedir(porta, caminho, { headers = {}, method = 'GET' } = {}) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method, headers, timeout: 3000 }, res => {
      const partes = [];
      res.on('data', p => partes.push(p));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }));
    });
    req.on('timeout', () => req.destroy(new Error(`sem resposta: ${caminho}`)));
    req.on('error', falha);
    req.end();
  });
}

async function montar(t) {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'cifras-srv-')));
  const raiz = join(tmp, 'site'), pasta = join(tmp, 'biblioteca'), midias = join(tmp, 'midias');
  for (const p of ['m', 'editor', '.git']) await mkdir(join(raiz, p), { recursive: true });
  await mkdir(midias);
  await writeFile(join(raiz, 'index.html'), '<a href="m/a.html">a</a> <a href="m/atalho.html">b</a> <a href="m/../.git/config">c</a>');
  await writeFile(join(raiz, 'm/a.html'), 'página pública');
  for (const fora of ['m/nao-listada.html', '.git/config', '.env', 'editor/privado.txt', 'editor/servidor.mjs']) await writeFile(join(raiz, fora), SEGREDO);
  await writeFile(join(raiz, 'editor/app.js'), '// app');
  await writeFile(join(tmp, 'segredo.txt'), SEGREDO);
  await symlink(join(tmp, 'segredo.txt'), join(raiz, 'm/atalho.html'));
  const original = join(midias, 'ensaio.wav');
  await writeFile(original, 'bytes sintéticos');
  const servidor = await iniciar({ raiz, pasta, porta: 0 });
  t.after(async () => { servidor.closeAllConnections(); servidor.close(); await rm(tmp, { recursive: true, force: true }); });
  return { tmp, raiz, pasta, midias, original, servidor, porta: servidor.address().port };
}

test('só loopback, só o próprio endereço, sem CORS e sem guardar em cache', async t => {
  const { servidor, porta } = await montar(t);
  assert.equal(servidor.address().address, '127.0.0.1');
  for (const headers of [{}, { host: `localhost:${porta}` }, { origin: `http://127.0.0.1:${porta}` }, { 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }]) {
    const r = await pedir(porta, '/m/a.html', { headers });
    assert.equal(r.status, 200, JSON.stringify(headers));
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin');
    assert.equal(r.headers['access-control-allow-origin'], undefined);
  }
  for (const headers of [{ host: `exemplo.invalid:${porta}` }, { host: `127.0.0.1.exemplo.invalid:${porta}` }, { host: '127.0.0.1' }, { host: `127.0.0.1:${porta + 1}` },
    { origin: 'https://exemplo.invalid' }, { origin: 'null' }, { origin: `http://localhost:${porta}` }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) {
    for (const caminho of ['/m/a.html', '/editor/biblioteca/manifesto.json']) assert.equal((await pedir(porta, caminho, { headers })).status, 403, JSON.stringify(headers));
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await pedir(porta, '/m/a.html', { method })).status, 405, method);
});

test('só a lista fechada: sem pastas, sem .git, sem arquivos fora dela e sem travessia', async t => {
  const { porta } = await montar(t);
  assert.equal((await pedir(porta, '/editor/app.js')).status, 200);
  for (const caminho of ['/.git/config', '/.git/', '/.env', '/m/', '/m', '/editor', '/editor/privado.txt', '/editor/servidor.mjs', '/editor/biblioteca/', '/editor/biblioteca',
    '/m/nao-listada.html', '/m/atalho.html', '/m/../.git/config', '/m/%2e%2e/.git/config', '/editor/..%2f.env', '/editor/../.env', '//.env', '/%00', '/%ZZ',
    '/editor/biblioteca/../app.js', '/editor/biblioteca/..', 'http://exemplo.invalid/m/a.html']) {
    const r = await pedir(porta, caminho);
    assert.equal(r.status, 404, caminho);
    assert.ok(!r.corpo.includes(SEGREDO), caminho);
  }
});

test('mídia: só a autorizada, conferida antes de sair', async t => {
  const { tmp, pasta, midias, original, porta } = await montar(t);
  const rota = arquivo => `/editor/biblioteca/${arquivo}`;
  assert.deepEqual(JSON.parse((await pedir(porta, rota('manifesto.json'))).corpo), { versao: 1, itens: [] });
  const item = await adicionar(pasta, original, 'Ensaio');
  const conteudo = await readFile(original);

  const bom = await pedir(porta, rota(item.arquivo));
  assert.equal(bom.status, 200);
  assert.deepEqual(bom.corpo, conteudo);
  assert.equal(bom.headers['content-type'], 'audio/wav');
  assert.equal(bom.headers['cache-control'], 'no-store');
  const lista = (await pedir(porta, rota('manifesto.json'))).corpo.toString();
  assert.ok(!lista.includes(tmp) && !lista.includes('caminho'), 'o caminho no disco não sai');
  assert.equal((await pedir(porta, rota(`${'0'.repeat(16)}.wav`))).status, 404);

  const recusado = async caso => {
    const r = await pedir(porta, rota(item.arquivo));
    assert.equal(r.status, 409, caso);
    assert.ok(!r.corpo.includes(SEGREDO) && !r.corpo.includes(tmp), caso);
  };
  await writeFile(original, Buffer.alloc(conteudo.length, 1));
  await recusado('mesmo tamanho, outro conteúdo');
  await writeFile(original, Buffer.concat([conteudo, Buffer.from(SEGREDO)]));
  await recusado('cresceu');
  await rm(original);
  await recusado('sumiu');
  await symlink(join(tmp, 'segredo.txt'), original);
  await recusado('trocado por atalho');
  await rm(original);
  execFileSync('mkfifo', [original]);
  await recusado('trocado por FIFO');
  await rm(original);
  await mkdir(original);
  await recusado('trocado por pasta');
  await rm(original, { recursive: true });
  await writeFile(original, conteudo);
  await rename(midias, `${midias}-mudou`);
  await symlink(`${midias}-mudou`, midias);
  await recusado('pasta do caminho virou atalho');
  await rm(midias);
  await rename(`${midias}-mudou`, midias);
  assert.equal((await pedir(porta, rota(item.arquivo))).status, 200, 'de volta ao que era');

  await remover(pasta, item.id);
  assert.equal((await pedir(porta, rota(item.arquivo))).status, 404);
  assert.deepEqual(await readFile(original), conteudo, 'o original não é tocado');
  assert.deepEqual(await readdir(pasta), ['manifesto.json'], 'sem temporário sobrando');
});

test('manifesto ruim e arquivo acima do limite são recusados', async t => {
  const { tmp, pasta, midias, original, porta } = await montar(t);
  const item = await adicionar(pasta, original);
  const manifesto = join(pasta, 'manifesto.json'), bom = await readFile(manifesto, 'utf8');
  const status = async () => (await pedir(porta, `/editor/biblioteca/${item.arquivo}`)).status;
  for (const [caso, texto] of [['quebrado', '{'], ['outro formato', '{"itens":[]}'], ['acima do limite', bom.replace(`"bytes": ${item.bytes}`, '"bytes": 300000001')],
    ['caminho relativo', bom.replace(item.caminho, '../segredo.txt')]]) {
    await writeFile(manifesto, texto);
    assert.equal(await status(), 404, caso);
  }
  await writeFile(manifesto, bom.replace(item.caminho, join(tmp, 'segredo.txt')));
  assert.equal(await status(), 409, 'caminho trocado para outro arquivo');
  await rm(manifesto);
  await writeFile(join(tmp, 'falso.json'), bom);
  await symlink(join(tmp, 'falso.json'), manifesto);
  assert.equal(await status(), 404, 'manifesto trocado por atalho');
  await rm(manifesto);

  const grande = join(midias, 'grande.wav');
  await writeFile(grande, '');
  await truncate(grande, 300_000_001);  // esparso: não ocupa disco
  await assert.rejects(adicionar(pasta, grande), /passa do limite/);
  execFileSync('mkfifo', [join(midias, 'cano.wav')]);
  await assert.rejects(adicionar(pasta, join(midias, 'cano.wav')), /arquivo comum/);
  await symlink(join(tmp, 'segredo.txt'), join(midias, 'disfarce.wav'));
  await assert.rejects(adicionar(pasta, join(midias, 'disfarce.wav')), /Formato não aceito/);
  assert.deepEqual(await listar(pasta), []);
});

test('o site de verdade: catálogo, as páginas dele e o editor', async t => {
  const servidor = await iniciar({ porta: 0, pasta: join(tmpdir(), 'cifras-sem-biblioteca') });
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const { port } = servidor.address();
  const catalogo = await readFile(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
  const paginas = [...catalogo.matchAll(/href="(m\/[^"#]+)"/g)].map(m => `/${m[1]}`);
  assert.ok(paginas.length > 100);
  for (const caminho of ['/', '/estilo.css', '/desenhos.js', '/tocar.js', '/editor/', '/editor/catalogo.js', '/editor/analise.worker.js', ...paginas])
    assert.equal((await pedir(port, caminho)).status, 200, caminho);
  for (const caminho of ['/README.md', '/.github/workflows/editor.yml', '/editor/e2e.mjs', '/editor/README.md'])
    assert.equal((await pedir(port, caminho)).status, 404, caminho);
});
