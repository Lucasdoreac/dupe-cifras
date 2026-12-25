// O dono autoriza os próprios arquivos para o cifrador buscar por link, só neste computador.
//   node editor/biblioteca-cli.mjs adicionar /caminho/musica.mp3 ["Título"]
//   node editor/biblioteca-cli.mjs listar
//   node editor/biblioteca-cli.mjs remover ID
// Cria um atalho para o original: não copia, não altera e nunca apaga o arquivo de origem.
import { readFile, writeFile, mkdir, rename, symlink, lstat, unlink } from 'node:fs/promises';
import { resolve, join, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPOS, itens, resumo } from './biblioteca.js';
import { LIMITE } from './cifrador.js';

const PADRAO = fileURLToPath(new URL('./biblioteca/', import.meta.url));

export async function listar(pasta) {
  try { return itens(JSON.parse(await readFile(join(pasta, 'manifesto.json'), 'utf8'))); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

async function gravar(pasta, lista) {
  const temporario = join(pasta, 'manifesto.json.novo');
  await writeFile(temporario, JSON.stringify({ versao: 1, itens: lista }, null, 2) + '\n');
  await rename(temporario, join(pasta, 'manifesto.json'));
}

const atalho = caminho => lstat(caminho).then(s => s.isSymbolicLink(), () => null);

export async function adicionar(pasta, origem, titulo) {
  const caminho = resolve(origem), extensao = extname(caminho).slice(1).toLowerCase();
  if (!Object.hasOwn(TIPOS, extensao)) throw new Error(`Formato não aceito. Use ${Object.keys(TIPOS).join(', ')}.`);
  const bytes = await readFile(caminho);
  if (!bytes.length || bytes.length > LIMITE.bytes) throw new Error('O arquivo está vazio ou passa de 300 MB.');
  const sha256 = await resumo(bytes), id = sha256.slice(0, 16), arquivo = `${id}.${extensao}`;
  await mkdir(pasta, { recursive: true });
  const destino = join(pasta, arquivo), ja = await atalho(destino);
  if (ja === false) throw new Error(`Já existe um arquivo comum em ${destino}. Nada foi alterado.`);
  if (ja) await unlink(destino);
  await symlink(caminho, destino);
  const item = { id, titulo: titulo || basename(caminho, extname(caminho)), arquivo, bytes: bytes.length, sha256 };
  await gravar(pasta, [...(await listar(pasta)).filter(i => i.id !== id), item]);
  return item;
}

/** Tira da lista e apaga só o atalho. */
export async function remover(pasta, id) {
  const lista = await listar(pasta), item = lista.find(i => i.id === id);
  if (!item) throw new Error('Não há entrada com esse ID.');
  await gravar(pasta, lista.filter(i => i !== item));
  if (await atalho(join(pasta, item.arquivo))) await unlink(join(pasta, item.arquivo));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [comando, alvo, titulo] = process.argv.slice(2);
  const pasta = process.env.BIBLIOTECA ?? PADRAO;
  const endereco = i => new URL(`editor/biblioteca/${i.arquivo}`, process.env.ENDERECO ?? 'http://127.0.0.1:8798/').href;
  try {
    if (comando === 'adicionar' && alvo) console.log(endereco(await adicionar(pasta, alvo, titulo)));
    else if (comando === 'listar') for (const i of await listar(pasta)) console.log(`${i.id}  ${i.titulo}\n  ${endereco(i)}`);
    else if (comando === 'remover' && alvo) { await remover(pasta, alvo); console.log('Removido da biblioteca. O original continua onde estava.'); }
    else { console.error('Uso: adicionar <arquivo> ["Título"] | listar | remover <ID>'); process.exitCode = 1; }
  } catch (erro) { console.error(erro.message); process.exitCode = 1; }
}
