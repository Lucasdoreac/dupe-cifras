// O dono autoriza os próprios arquivos para o cifrador buscar por link, só neste computador.
//   node editor/biblioteca-cli.mjs adicionar /caminho/musica.mp3 ["Título"]
//   node editor/biblioteca-cli.mjs listar
//   node editor/biblioteca-cli.mjs remover ID
// Só anota onde o original está, fora do repositório: não copia, não altera e nunca apaga o arquivo de origem.
import { writeFile, mkdir, rename, open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join, extname, basename, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPOS, itens, resumo } from './biblioteca.js';
import { LIMITE } from './cifrador.js';

export const PADRAO = join(homedir(), '.dupe-cifrador');

/** Lê um arquivo comum até `maximo` bytes: não segue atalho no último nome, não trava em FIFO, confere antes de ler. */
export async function lerArquivo(caminho, maximo) {
  const aberto = await open(caminho, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const antes = await aberto.stat();
    if (!antes.isFile()) throw new Error('Não é um arquivo comum.');
    if (!antes.size || antes.size > maximo) throw new Error('O arquivo está vazio ou passa do limite (300 MB para mídia).');
    const bytes = Buffer.alloc(antes.size);
    for (let lidos = 0; lidos < bytes.length;) {
      const { bytesRead } = await aberto.read(bytes, lidos, bytes.length - lidos, lidos);
      if (!bytesRead) throw new Error('O arquivo mudou durante a leitura.');
      lidos += bytesRead;
    }
    if ((await aberto.stat()).size !== antes.size) throw new Error('O arquivo mudou durante a leitura.');
    return bytes;
  } finally {
    await aberto.close();
  }
}

export async function listar(pasta = PADRAO) {
  let bytes;
  try { bytes = await lerArquivo(join(pasta, 'manifesto.json'), 1_000_000); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return itens(JSON.parse(bytes)).filter(i => typeof i.caminho === 'string' && isAbsolute(i.caminho));
}

async function gravar(pasta, lista) {
  const temporario = join(pasta, `manifesto.json.${process.pid}`);
  await writeFile(temporario, JSON.stringify({ versao: 1, itens: lista }, null, 2) + '\n', { mode: 0o600 });
  await rename(temporario, join(pasta, 'manifesto.json'));
}

const extensaoAceita = caminho => {
  const extensao = extname(caminho).slice(1).toLowerCase();
  if (!Object.hasOwn(TIPOS, extensao)) throw new Error(`Formato não aceito. Use ${Object.keys(TIPOS).join(', ')}.`);
  return extensao;
};

export async function adicionar(pasta, origem, titulo) {
  const caminho = await realpath(resolve(origem)).catch(() => { throw new Error('Arquivo não encontrado.'); });  // o de verdade, não um atalho
  const extensao = extensaoAceita(caminho);
  const bytes = await lerArquivo(caminho, LIMITE.bytes);
  const sha256 = await resumo(bytes), id = sha256.slice(0, 16);
  const item = { id, titulo: titulo || basename(caminho, extname(caminho)), arquivo: `${id}.${extensao}`, bytes: bytes.length, sha256, caminho };
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  await gravar(pasta, [...(await listar(pasta)).filter(i => i.id !== id), item]);
  return item;
}

/** Só tira da lista. */
export async function remover(pasta, id) {
  const lista = await listar(pasta), item = lista.find(i => i.id === id);
  if (!item) throw new Error('Não há entrada com esse ID.');
  await gravar(pasta, lista.filter(i => i !== item));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [comando, alvo, titulo] = process.argv.slice(2);
  const pasta = process.env.BIBLIOTECA ?? PADRAO;
  const endereco = i => `http://127.0.0.1:${process.env.PORTA ?? 8798}/editor/biblioteca/${i.arquivo}`;
  try {
    if (comando === 'adicionar' && alvo) console.log(endereco(await adicionar(pasta, alvo, titulo)));
    else if (comando === 'listar') for (const i of await listar(pasta)) console.log(`${i.id}  ${i.titulo}\n  ${endereco(i)}`);
    else if (comando === 'remover' && alvo) { await remover(pasta, alvo); console.log('Removido da biblioteca. O original continua onde estava.'); }
    else { console.error('Uso: adicionar <arquivo> ["Título"] | listar | remover <ID>'); process.exitCode = 1; }
  } catch (erro) { console.error(erro.message); process.exitCode = 1; }
}
