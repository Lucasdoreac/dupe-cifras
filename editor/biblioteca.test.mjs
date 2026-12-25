import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { disponivel, daBiblioteca, itens, obter } from './biblioteca.js';
import { adicionar, listar, remover } from './biblioteca-cli.mjs';
import { chaveDoLink } from './core.js';

const PAGINA = 'http://127.0.0.1:8798/editor/';

test('só vale neste computador e só dentro da pasta da biblioteca', () => {
  assert.ok(disponivel(PAGINA) && disponivel('http://localhost:1/editor/') && disponivel('http://[::1]:1/editor/'));
  for (const fora of ['https://conta.github.io/dupe-cifras/editor/', 'https://cifras.conta.workers.dev/', 'file:///tmp/editor/', 'http://127.0.0.1.exemplo.invalid/editor/'])
    assert.equal(disponivel(fora), false, fora);
  assert.ok(daBiblioteca(`${PAGINA}biblioteca/a.mp3`, PAGINA));
  for (const link of ['https://youtu.be/abc', `${PAGINA}app.js`, `${PAGINA}biblioteca/../app.js`, `${PAGINA}biblioteca/%2e%2e/app.js`,
    'http://localhost:8798/editor/biblioteca/a.mp3', 'http://127.0.0.1:9999/editor/biblioteca/a.mp3', '', 'biblioteca:abc'])
    assert.equal(daBiblioteca(link, PAGINA), false, link);
});

test('o manifesto só aceita nomes derivados do conteúdo', () => {
  const sha256 = 'ab'.repeat(32), id = sha256.slice(0, 16), bom = { id, sha256, arquivo: `${id}.mp3`, bytes: 10 };
  const ruins = [{ ...bom, arquivo: '../../segredo' }, { ...bom, arquivo: `${id}.exe` }, { ...bom, arquivo: 'https://exemplo.invalid/a.mp3' },
    { ...bom, id: '0'.repeat(16), arquivo: `${'0'.repeat(16)}.mp3` }, { ...bom, bytes: 0 }, { ...bom, bytes: 1e9 }, null];
  assert.deepEqual(itens({ versao: 1, itens: [bom, ...ruins] }), [bom]);
  assert.throws(() => itens({ itens: [] }), /formato desconhecido/);
});

test('o mesmo arquivo é o mesmo link em qualquer porta deste computador', () => {
  const nome = `biblioteca/${'a1'.repeat(8)}.mp3`;
  assert.equal(chaveDoLink(`${PAGINA}${nome}`), chaveDoLink(`http://localhost:9000/editor/${nome}`));
  assert.notEqual(chaveDoLink(`${PAGINA}${nome}`), chaveDoLink(`https://exemplo.invalid/editor/${nome}`));
});

test('adicionar, buscar e remover sem tocar no original', async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'cifras-bib-')), pasta = join(tmp, 'biblioteca');
  const original = join(tmp, 'ensaio.wav'), conteudo = Buffer.from('bytes sintéticos');
  await writeFile(original, conteudo);
  const pedidos = [];
  let adulterado = false, parado = false;
  const servidor = http.createServer(async (req, res) => {
    const nome = new URL(req.url, 'http://x').pathname.replace('/editor/biblioteca/', '');
    const origem = nome === 'manifesto.json' ? join(pasta, nome) : original;
    pedidos.push(nome);
    if (parado && nome !== 'manifesto.json') return res.writeHead(200).write('b');
    try {
      const corpo = adulterado && nome !== 'manifesto.json' ? Buffer.alloc(conteudo.length) : await readFile(origem);
      res.writeHead(200).end(corpo);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => servidor.listen(0, '127.0.0.1', r));
  t.after(async () => { servidor.closeAllConnections(); servidor.close(); await rm(tmp, { recursive: true, force: true }); });
  const pagina = `http://127.0.0.1:${servidor.address().port}/editor/`;
  const pedir = (link, extra) => obter(link, pagina, { sinal: new AbortController().signal, progresso() {}, ...extra });

  await assert.rejects(pedir(`${pagina}biblioteca/x.mp3`), /não tem a biblioteca/);
  const item = await adicionar(pasta, original, 'Ensaio');
  await adicionar(pasta, original, 'Ensaio');
  assert.equal((await listar(pasta)).length, 1);
  assert.deepEqual(await readdir(pasta), ['manifesto.json'], 'nada é copiado nem atalhado');
  const link = `${pagina}biblioteca/${item.arquivo}`;

  pedidos.length = 0;
  const { arquivo } = await pedir(link);
  assert.deepEqual(Buffer.from(await arquivo.arrayBuffer()), conteudo);
  assert.equal(arquivo.type, 'audio/wav');
  assert.deepEqual(pedidos, ['manifesto.json', item.arquivo]);

  pedidos.length = 0;
  await assert.rejects(pedir(`${pagina}biblioteca/${'0'.repeat(16)}.wav`), /não está na lista/);
  await assert.rejects(pedir(`${link}?outra=1`), /não está na lista/);
  await assert.rejects(pedir('https://exemplo.invalid/a.mp3'), /não é da sua biblioteca/);
  assert.deepEqual(pedidos, ['manifesto.json', 'manifesto.json']);

  adulterado = true;
  await assert.rejects(pedir(link), /mudou/);
  adulterado = false;
  parado = true;
  await assert.rejects(pedir(link, { prazo: 200 }), { name: 'TimeoutError' });
  const controle = new AbortController();
  setTimeout(() => controle.abort(), 100);
  await assert.rejects(pedir(link, { sinal: controle.signal }), { name: 'AbortError' });
  parado = false;

  await assert.rejects(adicionar(pasta, join(tmp, 'nota.txt')), /não encontrado/);
  await writeFile(join(tmp, 'nota.txt'), 'x');
  await assert.rejects(adicionar(pasta, join(tmp, 'nota.txt')), /Formato não aceito/);
  await remover(pasta, item.id);
  assert.deepEqual(await listar(pasta), []);
  assert.deepEqual(await readdir(pasta), ['manifesto.json']);
  assert.deepEqual(await readFile(original), conteudo);
});
