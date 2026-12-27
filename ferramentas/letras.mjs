// Põe nas páginas antigas a letra que já está liberada no Cifrador, verso a verso, com os mesmos acordes de antes.
// Só lê texto já existente: não baixa nada nem completa trecho que falta. Rodar de novo dá o mesmo resultado.
// Uso: node ferramentas/letras.mjs PASTA_DO_CIFRADOR
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
export const html = s => s.replace(/[&<>"']/g, x => ENT[x]);
export const limpo = s => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const sha = s => createHash('sha256').update(s).digest('hex');
export const palavras = s => s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const grafemas = s => [...new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
const nota = a => a.acorde + (a.incerta ? '?' : ''), corda = a => `<b${a.incerta ? ' class=d' : ''}>${html(nota(a))}</b>`;

/** Acorde sobre a sílaba. A palavra não quebra no meio; verso sem texto mostra só os acordes. */
export function verso({ texto, acordes }) {
  if (!texto.trim()) return acordes.length ? `<p class="so">${acordes.map(corda).join('')}</p>` : '';
  const sobra = grafemas(/^\s*/.exec(texto)[0]).length;
  const g = grafemas(texto).slice(sobra), noTexto = pos => { let i = pos; while (i < g.length && /\s/.test(g[i])) i++; return i < g.length ? i : pos; };
  const marcados = acordes.map(a => ({ ...a, pos: noTexto(Math.max(0, a.pos - sobra)) }));
  const cortes = [...new Set([0, ...marcados.map(a => a.pos), ...g.flatMap((x, i) => (i && /\s/.test(g[i - 1]) && !/\s/.test(x) ? [i] : []))])].sort((a, b) => a - b);
  let saida = '', palavra = '';
  cortes.forEach((de, k) => {
    const trecho = g.slice(de, cortes[k + 1] ?? g.length).join(''), aqui = marcados.filter(a => a.pos === de);
    palavra += `<span class="w">${aqui.length > 1 ? `<span class="juntos">${aqui.map(corda).join('')}</span>` : aqui.length ? corda(aqui[0]) : '<b></b>'}${html(trecho) || ' '}</span>`;
    if (/\s$/.test(trecho) || k === cortes.length - 1) { saida += `<span class="palavra">${palavra}</span>`; palavra = ''; }
  });
  return `<p>${saida}</p>`;
}

/** O que a página mostra, lido do próprio HTML: é o que os testes conferem. */
export function lerPagina(pagina) {
  const cifra = /<section class="cifra">(.*?)<\/section>/s.exec(pagina)?.[1] ?? '';
  const acordesDe = s => [...s.matchAll(/<b[^>]*>(.*?)<\/b>/g)].map(m => limpo(m[1])).filter(Boolean).join(' ');
  const versos = [...cifra.matchAll(/<p(?: class="so")?>(.*?)<\/p>/gs)].map(m => m[1]);
  const quadro = /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/([\w-]{11})(?:\?start=(\d+))?"/.exec(pagina);
  return {
    texto: versos.map(v => limpo(v.replace(/<b[^>]*>.*?<\/b>/g, '').replace(/<[^>]+>/g, '')).trim()).filter(Boolean),
    acordes: (versos.length ? versos : [...cifra.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1])).map(acordesDe).filter(Boolean),
    video: quadro ? quadro[1] + (quadro[2] ? `?start=${quadro[2]}` : '') : '',
  };
}
export const itensDe = indice => [...indice.matchAll(/<a href="m\/([\w-]+)\.html"><span class="num">(\d+)<\/span><span><strong>(.*?)<\/strong><small>(.*?)<\/small>/g)].map(([, slug, n, titulo, lancamento]) => ({ slug, n, titulo: limpo(titulo), lancamento: limpo(lancamento) }));
export function videoDe(ficha) {
  const link = [ficha.link, ...(ficha.fontes ?? [])].find(l => /youtube\.com\/watch|youtu\.be\//.test(l ?? ''));
  if (!link) return '';
  const u = new URL(link), id = u.searchParams.get('v') ?? u.pathname.slice(1), t = parseInt(u.searchParams.get('t') ?? '0', 10);
  if (!/^[\w-]{11}$/.test(id)) throw new Error('vídeo inválido: ' + link);
  return id + (t ? `?start=${t}` : '');
}
export const textoDe = ficha => ficha.linhas.map(l => limpo(l.texto).trim()).filter(Boolean);
export const acordesDe = ficha => ficha.linhas.filter(l => l.acordes.length).map(l => [...l.acordes].map(nota).join(' '));

async function gerar(cifrador) {
  const indice = await readFile(join(RAIZ, 'index.html'), 'utf8'), registro = {}, videos = [];
  for (const { slug, titulo, lancamento } of itensDe(indice)) {
    const arquivo = join(RAIZ, 'm', `${slug}.html`), antes = await readFile(arquivo, 'utf8'), velha = lerPagina(antes);
    const ficha = JSON.parse(await readFile(join(cifrador, 'cifras', `dupe-${slug}`.slice(0, 80).replace(/-+$/, '') + '.json'), 'utf8'));
    const texto = textoDe(ficha), acordes = acordesDe(ficha), video = videoDe(ficha);
    if (ficha.titulo !== titulo || [ficha.ano, ficha.disco].filter(Boolean).join(' - ') !== lancamento) throw new Error(`ficha de outra música: ${slug}`);
    if (velha.acordes.join('\n') !== acordes.join('\n')) throw new Error(`acordes diferentes: ${slug}`);
    if (texto.length && !(ficha.publicar && ficha.letraPublica)) throw new Error(`letra não liberada: ${slug}`);
    let p = antes;
    if (texto.length) {
      const linhas = ficha.linhas.map(l => ({ ...l, texto: limpo(l.texto) }));
      p = p.replace(/<section class="cifra">.*?<\/section>/s, () => `<section class="cifra"><p class="nota">Letra e acordes tirados por programa: podem ter erros.</p>${linhas.map(verso).join('\n')}</section>`)
        .replace(/(cifra de DUPÊ: |content=")(?:vídeo original e acordes para tocar junto\.)/gi, (x, a) => a + (a.startsWith('content') ? 'Letra' : 'letra') + ', vídeo original e acordes para tocar junto.');
    } else p = p.replace(/<p class="aviso">.*?<\/p>/, '<p class="aviso">É uma fala, sem acordes e sem letra publicada.</p>');
    if (video !== velha.video) {
      videos.push(slug);
      const quadro = `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${video}" title="Gravação original de ${html(titulo)}" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
      p = /<div class="video">/.test(p) ? p.replace(/<div class="video">.*?<\/div>/s, () => quadro) : p.replace(/<main>(?:<p class="aviso">.*?<\/p>)?/s, () => '<main>' + quadro);
      p = p.replace(/(property="og:image" content="https:\/\/i\.ytimg\.com\/vi\/)[\w-]+/, (x, a) => a + video.slice(0, 11));
    }
    const [id, inicio] = video.split('?start='), elo = `<p class="fonte"><a href="https://www.youtube.com/watch?v=${id}${inicio ? `&amp;t=${inicio}s` : ''}">Abrir no YouTube</a></p>`;
    p = p.replace(/<p class="fonte">.*?<\/p>/, '').replace(/(<div class="video">.*?<\/div>)/s, (x) => x + elo);
    if (p !== antes) await writeFile(arquivo, p);
    registro[slug] = { linhas: texto.length, palavras: palavras(texto.join(' ')).length, letra: texto.length ? sha(texto.join('\n')) : null, acordes: sha(acordes.join('\n')), video };
  }
  const com = Object.values(registro).filter(r => r.letra).length, n = Object.keys(registro).length;
  await writeFile(join(RAIZ, 'letras.json'), JSON.stringify(registro, null, 1) + '\n');
  await writeFile(join(RAIZ, 'index.html'), indice
    .replace(/<p>150 gravações.*?<\/p>/, `<p>${n} gravações, ${com} com letra e acordes. Foram tirados por programa e ainda não foram conferidos de ouvido.</p>`)
    .replace(/Cifras de DUPÊ: vídeo original e acordes/g, 'Cifras de DUPÊ: letra, vídeo original e acordes').replace(/content="Vídeo original e acordes/g, 'content="Letra, vídeo original e acordes'));
  console.log(`${n} páginas, ${com} com letra; vídeos trocados: ${videos.length}`, videos.join(' '));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await gerar(process.argv[2]);
