// Biblioteca da própria pessoa: só o que o dono pôs no manifesto, só no computador dele. Nada é gravado.
// O que se digita nunca vira endereço de busca: a busca usa o nome que está no manifesto.
import { LIMITE } from './cifrador.js';

export const TIPOS = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm',
};

const pasta = pagina => new URL('biblioteca/', pagina);

/** Só neste computador: num endereço publicado, o que estivesse na pasta seria público. */
export function disponivel(pagina) {
  const u = new URL(pagina);
  return ['http:', 'https:'].includes(u.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

/** O link aponta para dentro desta biblioteca? Não consulta nada. */
export function daBiblioteca(link, pagina) {
  if (!disponivel(pagina)) return false;
  try { return new URL(link).href.startsWith(pasta(pagina).href); } catch { return false; }
}

/** As entradas bem formadas do manifesto. O resto é ignorado. */
export function itens(manifesto) {
  if (manifesto?.versao !== 1 || !Array.isArray(manifesto.itens)) throw new Error('A lista da biblioteca está num formato desconhecido.');
  return manifesto.itens.filter(i => /^[0-9a-f]{16}$/.test(i?.id) && /^[0-9a-f]{64}$/.test(i.sha256) && i.sha256.startsWith(i.id)
    && Object.keys(TIPOS).some(e => i.arquivo === `${i.id}.${e}`)
    && Number.isSafeInteger(i.bytes) && i.bytes > 0 && i.bytes <= LIMITE.bytes);
}

export const resumo = async bytes =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');

/**
 * Baixa para a memória o arquivo de um link desta biblioteca e confere que é o mesmo que o dono adicionou.
 * Lança `AbortError` ou `TimeoutError` quando interrompido.
 */
export async function obter(link, pagina, { sinal, progresso, prazo = LIMITE.ms }) {
  if (!daBiblioteca(link, pagina)) throw new Error('Este link não é da sua biblioteca.');
  const interno = new AbortController();
  const repassar = () => interno.abort(sinal.reason);
  sinal.addEventListener('abort', repassar, { once: true });
  const relogio = setTimeout(() => interno.abort(new DOMException('tempo esgotado', 'TimeoutError')), prazo);
  const buscar = url => fetch(url, { signal: interno.signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  const mudou = () => new Error('O arquivo mudou desde que entrou na biblioteca. Adicione de novo.');
  try {
    if (sinal.aborted) repassar();
    progresso('Buscando na sua biblioteca', null);
    const lista = await buscar(new URL('manifesto.json', pasta(pagina)));
    if (!lista.ok) throw new Error('Este servidor não tem a biblioteca. Abra a página com node editor/servidor.mjs.');
    const item = itens(await lista.json()).find(i => new URL(i.arquivo, pasta(pagina)).href === new URL(link).href);
    if (!item) throw new Error('Este link não está na lista da sua biblioteca. Nada foi buscado.');
    const resposta = await buscar(new URL(item.arquivo, pasta(pagina)));
    if (!resposta.ok) throw new Error('O arquivo desta entrada mudou ou não está mais lá. Adicione de novo à biblioteca.');
    const partes = [];
    let lidos = 0;
    for (const leitor = resposta.body.getReader(); ;) {
      const { done, value } = await leitor.read();
      if (done) break;
      lidos += value.length;
      if (lidos > item.bytes) { await leitor.cancel(); throw mudou(); }
      partes.push(value);
      progresso('Buscando na sua biblioteca', lidos / item.bytes);
    }
    const arquivo = new File(partes, item.arquivo, { type: TIPOS[item.arquivo.split('.')[1]] });
    partes.length = 0;
    if (lidos !== item.bytes || await resumo(await arquivo.arrayBuffer()) !== item.sha256) throw mudou();
    interno.signal.throwIfAborted();
    return { arquivo, item };
  } catch (erro) {
    if (interno.signal.aborted) throw interno.signal.reason;
    if (erro instanceof TypeError) throw new Error('Não deu para buscar na biblioteca. O servidor local está ligado?');
    if (erro instanceof SyntaxError) throw new Error('A lista da biblioteca está num formato desconhecido.');
    throw erro;
  } finally {
    clearTimeout(relogio);
    sinal.removeEventListener('abort', repassar);
  }
}
