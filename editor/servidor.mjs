// Servidor local do cifrador: só este computador, só os arquivos das páginas e só a mídia que o dono autorizou.
//   node editor/servidor.mjs            (PORTA=8798 e BIBLIOTECA=~/.dupe-cifrador por padrão)
import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPOS, resumo } from './biblioteca.js';
import { PADRAO, listar, lerArquivo } from './biblioteca-cli.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const TIPO = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const EDITOR = ['index.html', 'app.js', 'core.js', 'armazem.js', 'cofre.js', 'cifrador.js', 'biblioteca.js', 'analise.js', 'analise.worker.js', 'catalogo.js', 'editor.css'];
const SEGURANCA = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "frame-ancestors 'none'",
};

/** Lista fechada do que se serve: o catálogo, as páginas que ele aponta e o editor. Não há listagem de pasta. */
async function rotas(raiz) {
  const mapa = new Map([['/', 'index.html'], ['/editor/', 'editor/index.html']]);
  for (const nome of ['index.html', 'estilo.css', 'desenhos.js', 'tocar.js', ...EDITOR.map(n => `editor/${n}`)]) mapa.set(`/${nome}`, nome);
  const catalogo = await readFile(join(raiz, 'index.html'), 'utf8');
  for (const [, pagina] of catalogo.matchAll(/href="(m\/[\w-]+\.html)"/g)) mapa.set(`/${pagina}`, pagina);
  return mapa;
}

/** Só o próprio endereço local. Barra DNS rebinding (Host de fora) e pedidos de outros sites. */
function confiavel(req, porta) {
  const hosts = req.headersDistinct.host ?? [];
  if (hosts.length !== 1 || ![`127.0.0.1:${porta}`, `localhost:${porta}`].includes(hosts[0])) return false;
  const { origin, 'sec-fetch-site': site } = req.headers;
  if (origin !== undefined && origin !== `http://${hosts[0]}`) return false;
  return site === undefined || site === 'same-origin' || site === 'none';
}

/** Os bytes autorizados, ou `null`. Confere antes de entregar, e entrega exatamente o que conferiu. */
async function conferido(item) {
  try {
    if (await realpath(item.caminho) !== item.caminho) return null;  // alguma pasta do caminho virou atalho
    const bytes = await lerArquivo(item.caminho, item.bytes);
    return bytes.length === item.bytes && await resumo(bytes) === item.sha256 ? bytes : null;
  } catch { return null; }
}

export async function iniciar({ raiz = RAIZ, pasta = PADRAO, porta = 8798 } = {}) {
  const base = await realpath(raiz), paginas = await rotas(base);
  const servidor = http.createServer(async (req, res) => {
    const responder = (status, corpo = '', tipo = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { ...SEGURANCA, ...(status === 204 ? {} : { 'content-type': tipo, 'content-length': Buffer.byteLength(corpo) }) });
      res.end(req.method === 'HEAD' ? undefined : corpo);
    };
    try {
      if (!confiavel(req, servidor.address().port)) return responder(403, 'Recusado.');
      if (req.method !== 'GET' && req.method !== 'HEAD') return responder(405, 'Só leitura.');
      const caminho = req.url.split('?')[0];  // sem decodificar nem normalizar: ou está na lista, ou não existe
      if (caminho === '/favicon.ico') return responder(204);
      const pagina = paginas.get(caminho);
      if (pagina) {
        const arquivo = join(base, pagina);
        if (await realpath(arquivo) !== arquivo) return responder(404);
        return responder(200, await lerArquivo(arquivo, 5_000_000), TIPO[extname(arquivo)]);
      }
      const pedido = /^\/editor\/biblioteca\/([\w.]+)$/.exec(caminho)?.[1];
      if (!pedido) return responder(404);
      const lista = await listar(pasta);
      if (pedido === 'manifesto.json') {
        // O caminho do original no disco não sai daqui.
        const itens = lista.map(({ id, titulo, arquivo, bytes, sha256 }) => ({ id, titulo, arquivo, bytes, sha256 }));
        return responder(200, JSON.stringify({ versao: 1, itens }), 'application/json; charset=utf-8');
      }
      const item = lista.find(i => i.arquivo === pedido);
      if (!item) return responder(404);
      const bytes = await conferido(item);
      return bytes ? responder(200, bytes, TIPOS[extname(pedido).slice(1)]) : responder(409, 'O arquivo mudou.');
    } catch {
      responder(404);  // sem detalhes: nada de caminho local na resposta
    }
  });
  await new Promise((ok, falha) => { servidor.once('error', falha); servidor.listen(porta, '127.0.0.1', ok); });
  return servidor;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const servidor = await iniciar({ porta: Number(process.env.PORTA ?? 8798), pasta: process.env.BIBLIOTECA });
    const { port } = servidor.address();
    console.log(`Catálogo  http://127.0.0.1:${port}/\nCifrador  http://127.0.0.1:${port}/editor/\nCtrl+C para parar.`);
  } catch (erro) {
    console.error(erro.code === 'EADDRINUSE' ? 'A porta já está em uso. Escolha outra com PORTA=.' : erro.message);
    process.exitCode = 1;
  }
}
