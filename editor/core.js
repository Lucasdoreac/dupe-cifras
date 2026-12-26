// Lógica pura do editor: sem DOM, sem rede. Posições contam grafemas (o que a pessoa vê como uma letra).
const segmentador = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });
export const grafemas = s => [...segmentador.segment(s)].map(x => x.segment);

let contador = 0;
export const novoId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${++contador}`;

/* ---------- sílabas (sugestão por regra ortográfica, não é leitura do áudio) ---------- */
const base = g => g.normalize('NFD')[0]?.toLowerCase() ?? '';
const vogal = g => 'aeiouy'.includes(base(g)) && base(g) !== '';
const letra = g => /\p{L}/u.test(g);
const ditongo = (a, b) => {
  const [x, y] = [a.toLowerCase().normalize('NFC'), b.toLowerCase().normalize('NFC')];
  if (['í', 'ú'].includes(y)) return false;
  if (x === 'ã') return y === 'o' || y === 'e' || y === 'i';
  if (x === 'õ') return y === 'e';
  return (base(y) === 'i' || base(y) === 'u') && y.length === 1 && base(x) !== base(y);
};

/** Começos de sílaba (índices em grafemas) de uma palavra feita só de letras. */
function silabasDaPalavra(g, desloc) {
  const b = g.map(c => c.toLowerCase());
  const ehVogal = i => vogal(g[i]) && !(base(g[i]) === 'u' && i > 0 && ['q', 'g'].includes(b[i - 1]) && i + 1 < g.length && vogal(g[i + 1]));
  const nucleos = [];
  for (let i = 0; i < g.length; i++) {
    if (!ehVogal(i)) continue;
    let fim = i;
    while (fim + 1 < g.length && ehVogal(fim + 1) && ditongo(g[fim], g[fim + 1])) fim++;
    nucleos.push([i, fim]);
    i = fim;
  }
  const inicios = [desloc];
  for (let n = 1; n < nucleos.length; n++) {
    const de = nucleos[n - 1][1] + 1, ate = nucleos[n][0];  // consoantes entre os dois núcleos
    let corte = de;
    const q = ate - de;
    if (q >= 2) {
      const [c1, c2] = [b[ate - 2], b[ate - 1]];
      const junto = ['ch', 'lh', 'nh', 'qu', 'gu'].includes(c1 + c2) || ('pbtdcgfvk'.includes(c1) && 'rl'.includes(c2));
      corte = junto ? ate - 2 : ate - 1;
    }
    inicios.push(desloc + corte);
  }
  return inicios;
}

/** Posições sugeridas para ancorar acordes numa linha: começo de cada sílaba, de cada palavra e de cada sinal. */
export function iniciosDeSilaba(texto) {
  const g = grafemas(texto), saida = [];
  for (let i = 0; i < g.length;) {
    let j = i;
    if (letra(g[i])) {
      while (j < g.length && letra(g[j])) j++;
      saida.push(...silabasDaPalavra(g.slice(i, j), i));
    } else if (/\s/.test(g[i])) {
      while (j < g.length && /\s/.test(g[j])) j++;
      if (i === 0) saida.push(0);
    } else {
      saida.push(i);
      j = i + 1;
    }
    i = j;
  }
  if (!saida.length) saida.push(0);
  return saida;
}

/* ---------- acordes ---------- */
const SUSTENIDOS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BEMOIS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const ACORDE = /^([A-G][#b]?)((?:maj|min|m|dim|aug|sus|add|M|°|º|ø|\+|-|[0-9]|\(|\)|,|#|b)*)(?:\/([A-G][#b]?|[0-9]+))?$/;
const altura = n => (SUSTENIDOS.indexOf(n) >= 0 ? SUSTENIDOS.indexOf(n) : BEMOIS.indexOf(n));
export const ehAcorde = s => { const m = ACORDE.exec(s); return !!m && altura(m[1]) >= 0; };

/** Transpõe um acorde escrito pela pessoa; o que não for acorde volta igual. */
export function transpor(acorde, semitons) {
  const m = ACORDE.exec(acorde);
  if (!m || altura(m[1]) < 0) return acorde;
  const tabela = acorde.includes('b') && /[A-G]b/.test(acorde) ? BEMOIS : SUSTENIDOS;
  const gira = n => tabela[(altura(n) + semitons % 12 + 12) % 12];
  const baixo = m[3] === undefined ? '' : '/' + (altura(m[3]) >= 0 ? gira(m[3]) : m[3]);
  return gira(m[1]) + m[2] + baixo;
}

/* ---------- música ---------- */
export const novaLinha = (texto = '', acordes = []) => ({ id: novoId(), texto, acordes });
export const novaMusica = (dados = {}) => ({
  id: novoId(), titulo: '', artista: '', versao: '', link: '', notas: '', linhas: [], estimativas: [], atualizado: new Date().toISOString(), ...dados,
});

export const ordenar = acordes => acordes.sort((a, b) => a.pos - b.pos);  // sort estável: mesma posição mantém a ordem
export const limitar = (pos, texto) => Math.max(0, Math.min(pos, grafemas(texto).length));

/** Próxima posição ao mover um acorde por sílaba (passo = -1 ou 1). */
export function vizinha(texto, pos, passo) {
  const s = iniciosDeSilaba(texto);
  if (passo > 0) return s.find(x => x > pos) ?? grafemas(texto).length;
  return [...s].reverse().find(x => x < pos) ?? 0;
}

/** Reposiciona os acordes quando o texto de uma linha muda: o que fica antes ou depois do trecho editado não anda. */
export function remapear(antes, depois, acordes) {
  const a = grafemas(antes), d = grafemas(depois);
  let p = 0, s = 0;
  while (p < a.length && p < d.length && a[p] === d[p]) p++;
  while (s < a.length - p && s < d.length - p && a[a.length - 1 - s] === d[d.length - 1 - s]) s++;
  return ordenar(acordes.map(c => {
    if (c.pos < p) return { ...c };
    if (c.pos >= a.length - s) return { ...c, pos: c.pos + d.length - a.length };
    return { ...c, pos: Math.min(c.pos, d.length - s), conferida: false };
  }));
}

/** Aplica um texto novo (uma linha por linha) preservando ids e acordes das linhas reconhecíveis. */
export function aplicarTexto(linhas, textoNovo) {
  const novas = textoNovo.replace(/\r\n?/g, '\n').split('\n');
  // Casamento em ordem das linhas mais parecidas; iguais valem mais.
  const n = linhas.length, m = novas.length;
  const peso = (x, y) => {
    if (x === y) return 2;
    const a = grafemas(x), b = grafemas(y);
    let p = 0, s = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return 0.01 + (p + s) / Math.max(a.length, b.length, 1);
  };
  const t = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      t[i][j] = Math.max(t[i + 1][j], t[i][j + 1], t[i + 1][j + 1] + peso(linhas[i].texto, novas[j]));
  const de = new Map();
  for (let i = 0, j = 0; i < n && j < m;) {
    if (t[i][j] === t[i + 1][j + 1] + peso(linhas[i].texto, novas[j])) de.set(j++, i++);
    else if (t[i][j] === t[i + 1][j]) i++;
    else j++;
  }
  return novas.map((texto, j) => {
    if (!de.has(j)) return novaLinha(texto);
    const l = linhas[de.get(j)];
    return { id: l.id, texto, acordes: remapear(l.texto, texto, l.acordes) };
  });
}

/* ---------- texto e ChordPro ---------- */
/** Lê texto simples ou ChordPro. Só usa o que está escrito: nada é completado nem alinhado por conta própria. */
export function lerChordPro(fonte) {
  const musica = novaMusica();
  const DIRETIVA = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i;
  const campos = { title: 'titulo', t: 'titulo', artist: 'artista', subtitle: 'artista', st: 'artista', x_version: 'versao', x_link: 'link' };
  for (const bruta of fonte.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const d = DIRETIVA.exec(bruta);
    if (d) {
      const nome = d[1].toLowerCase();
      if (campos[nome]) musica[campos[nome]] = d[2] ?? '';
      else if (['comment', 'c'].includes(nome)) musica.linhas.push(novaLinha(d[2] ?? ''));
      continue;
    }
    let texto = '';
    const acordes = [];
    bruta.split(/\[([^\[\]]*)\]/).forEach((parte, i) => {
      if (i % 2 === 0) texto += parte;
      else if (parte.trim()) acordes.push({ id: novoId(), pos: grafemas(texto).length, acorde: parte.trim(), conferida: false });
    });
    musica.linhas.push(novaLinha(texto, acordes));
  }
  while (musica.linhas.length && !musica.linhas.at(-1).texto && !musica.linhas.at(-1).acordes.length) musica.linhas.pop();
  return musica;
}

export function escreverChordPro(m) {
  const limpo = s => s.replace(/\[/g, '(').replace(/\]/g, ')');
  const cabeca = [['title', m.titulo], ['artist', m.artista], ['x_version', m.versao], ['x_link', m.link]]
    .filter(([, v]) => v).map(([k, v]) => `{${k}: ${v.replace(/[{}\n]/g, ' ')}}`);
  const corpo = m.linhas.map(l => {
    const g = grafemas(limpo(l.texto));
    let saida = '', feito = 0;
    for (const c of l.acordes) {
      saida += g.slice(feito, c.pos).join('') + `[${c.acorde}]`;
      feito = c.pos;
    }
    return saida + g.slice(feito).join('');
  });
  return [...cabeca, ...corpo].join('\n') + '\n';
}

/* ---------- JSON ---------- */
const texto = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const segundo = v => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(Number(v), 86400)) : 0);
const CLASSES = ['provavel', 'incerto', 'silencio', 'indefinido'];
const validarEstimativa = e => ({
  t: segundo(e?.t), fim: segundo(e?.fim), acorde: texto(e?.acorde, 30), confianca: Math.max(0, Math.min(Number(e?.confianca) || 0, 1)),
  classe: CLASSES.includes(e?.classe) ? e.classe : 'indefinido', usada: e?.usada === true,
});
/** Valida e copia só os campos conhecidos; entrada estranha vira erro legível. */
export function validarMusica(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.linhas)) throw new Error('Arquivo sem a lista de linhas de uma música.');
  if (o.linhas.length > 2000) throw new Error('Música com linhas demais (limite de 2000).');
  return novaMusica({
    id: texto(o.id, 80) || novoId(), titulo: texto(o.titulo), artista: texto(o.artista), versao: texto(o.versao), link: texto(o.link),
    atualizado: texto(o.atualizado, 40) || new Date().toISOString(),
    notas: texto(o.notas, 5000),
    estimativas: (Array.isArray(o.estimativas) ? o.estimativas : []).slice(0, 2000).map(validarEstimativa),
    linhas: o.linhas.map(l => {
      const t = texto(l?.texto);
      return {
        id: texto(l?.id, 80) || novoId(), texto: t,
        acordes: ordenar((Array.isArray(l?.acordes) ? l.acordes : []).slice(0, 200).filter(c => texto(c?.acorde, 30))
          .map(c => ({ id: texto(c.id, 80) || novoId(), pos: limitar(Number(c.pos) | 0, t), acorde: texto(c.acorde, 30), conferida: c.conferida === true,
            ...(c.t === undefined ? {} : { t: segundo(c.t) }), ...(c.incerta === true ? { incerta: true } : {}) }))),
      };
    }),
  });
}

export const escreverJSON = (musicas, consultas = []) => JSON.stringify({ formato: 'cifras-local', versao: 1, musicas, consultas }, null, 2);

export function lerJSON(fonte) {
  let o;
  try { o = JSON.parse(fonte); } catch { throw new Error('O arquivo não é um JSON válido.'); }
  const lista = Array.isArray(o?.musicas) ? o.musicas : [o];
  return {
    musicas: lista.map(validarMusica),
    consultas: (Array.isArray(o?.consultas) ? o.consultas : []).filter(c => typeof c?.termo === 'string')
      .map(c => ({ termo: c.termo.slice(0, 200), quando: texto(c.quando, 40) })),
  };
}

/* ---------- acervo, busca e histórico ---------- */
export const normalizar = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}#+]+/gu, ' ').trim();
export const chave = m => [m.artista, m.titulo, m.versao].map(normalizar).join('|');
const conteudo = m => JSON.stringify([chave(m), m.link, m.notas, m.estimativas, m.linhas.map(l => [l.texto, l.acordes.map(c => [c.pos, c.acorde, c.conferida])])]);
export const mesmoConteudo = (a, b) => conteudo(a) === conteudo(b);

/** Identidade do link de origem: o mesmo vídeo do YouTube em formatos diferentes é o mesmo link. */
export function chaveDoLink(link) {
  const href = linkSeguro(link);
  if (!href) return '';
  const u = new URL(href), casa = u.hostname.replace(/^(www|m|music)\./, '');
  const video = casa === 'youtu.be' ? u.pathname.split('/')[1]
    : casa === 'youtube.com' ? (u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[2])
    : '';
  u.hash = '';
  // Arquivo da biblioteca própria: o mesmo em qualquer porta deste computador.
  const meu = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && /\/biblioteca\/([0-9a-f]{16})\.\w+$/.exec(u.pathname)?.[1];
  return video ? `youtube:${video}` : meu ? `biblioteca:${meu}` : u.href;
}

/** A entrada que já representa esta: mesmo ID, mesmo link de origem ou mesmo artista + título + versão. */
export function mesmaEntrada(acervo, m) {
  const porLink = chaveDoLink(m.link);
  return acervo.find(x => x.id === m.id) ?? (porLink ? acervo.find(x => chaveDoLink(x.link) === porLink) : undefined)
    ?? acervo.find(x => chave(x) === chave(m));
}

/**
 * Traz o catálogo salvo para junto do que está na tela sem perder nenhum dos dois: o que foi feito agora e
 * difere do salvo entra como outra versão.
 */
export function unirAoSalvo(salvo, naTela) {
  const saida = [...salvo];
  for (const m of naTela) {
    const igual = mesmaEntrada(saida, m);
    if (!igual) saida.push(m);
    else if (!igual.linhas.length && m.linhas.length) saida[saida.indexOf(igual)] = { ...m, id: igual.id };  // só catálogo: completa
    else if (!mesmoConteudo(igual, m)) {
      let versao = `${m.versao} (desta aba)`.trim();
      for (let n = 2; saida.some(x => chave(x) === chave({ ...m, versao })); n++) versao = `${m.versao} (desta aba ${n})`.trim();
      // Sem repetir ID nem link de origem: o link da segunda cópia passa para as anotações.
      const repetido = chaveDoLink(m.link) && saida.some(x => chaveDoLink(x.link) === chaveDoLink(m.link));
      saida.push({ ...m, id: saida.some(x => x.id === m.id) ? novoId() : m.id, versao,
        ...(repetido ? { link: '', notas: [m.notas, `Mesmo link de outra cifra do catálogo: ${m.link}`].filter(Boolean).join('\n') } : {}) });
    }
  }
  return saida;
}

/** Junta músicas importadas sem duplicar. Conflito (mesma identidade, conteúdo diferente) fica para a pessoa decidir. */
export function juntar(acervo, novas) {
  const saida = [...acervo], conflitos = [];
  let adicionadas = 0, repetidas = 0, restauradas = 0;
  for (const m of novas) {
    const igual = mesmaEntrada(saida, m);
    const k = saida.indexOf(igual);
    if (k >= 0 && !igual.linhas.length && m.linhas.length) {  // catálogo sem letra: a cópia completa o preenche
      saida[k] = { ...m, id: igual.id };
      restauradas++;
    } else if (k >= 0 && !m.linhas.length && igual.link === m.link) repetidas++;
    else if (!igual) {
      saida.push(m);
      adicionadas++;
    } else if (mesmoConteudo(igual, m)) repetidas++;
    else conflitos.push({ atual: igual, nova: m });
  }
  return { acervo: saida, adicionadas, repetidas, restauradas, conflitos };
}

export const estadoDeRevisao = m => (!m.linhas.some(l => l.acordes.length) ? 'sem cifra' : pendentes(m) ? 'a conferir' : 'conferida');

export const pendentes = m => m.linhas.reduce((n, l) => n + l.acordes.filter(c => !c.conferida).length, 0);

export function buscar(acervo, { termo = '', artista = '', estado = '' } = {}) {
  const palavras = normalizar(termo).split(' ').filter(Boolean);
  return acervo.filter(m => {
    if (artista && normalizar(m.artista) !== artista) return false;
    if (estado === 'pendente' && !pendentes(m)) return false;
    if (estado === 'conferida' && (pendentes(m) || !m.linhas.some(l => l.acordes.length))) return false;
    const alvo = normalizar([m.titulo, m.artista, m.versao, m.link, m.notas, ...m.linhas.map(l => l.texto), ...m.linhas.flatMap(l => l.acordes.map(c => c.acorde))].join(' '));
    return palavras.every(p => alvo.includes(p));
  }).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

export function registrarConsulta(consultas, termo, quando = new Date().toISOString()) {
  const t = termo.trim();
  if (!t) return consultas;
  return [{ termo: t, quando }, ...consultas.filter(c => normalizar(c.termo) !== normalizar(t))].slice(0, 100);
}

export const linkSeguro = s => { try { const u = new URL(s); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };

/* ---------- privacidade ---------- */
/**
 * Pode gravar no navegador? O armazenamento é separado por origem (protocolo, máquina e porta), nunca por pasta
 * nem pelo nome da chave. Só vale neste computador ou numa origem que quem publicou declarou ser só desta página.
 */
export function podeGravarEm(endereco, origemDedicada = '') {
  const u = new URL(endereco);
  if (['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return true;
  if (u.hostname === 'github.io' || u.hostname.endsWith('.github.io')) return false;  // dividido entre os projetos da conta
  return u.protocol === 'https:' && origemDedicada === u.origin;
}

/** Endereço dividido com outras páginas (GitHub Pages da conta): elas leem o que for salvo ali. */
export function origemDividida(endereco) {
  const u = new URL(endereco);
  return u.protocol === 'https:' && (u.hostname === 'github.io' || u.hostname.endsWith('.github.io'));
}

/** Catálogo: identificação da música, sem a letra e sem os acordes. */
export const soCatalogo = musicas => musicas.map(m => ({ ...m, linhas: [], notas: '', estimativas: [] }));

/* ---------- rascunho a partir da análise ---------- */
export const relogio = s => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** Cifra só de acordes (4 por linha) e a lista com tempos, para depois pousar cada um na sílaba. Nada é conferido. */
export function rascunho(segmentos) {
  const estimativas = segmentos.map(s => validarEstimativa({ t: s.inicio, fim: s.fim, acorde: s.acorde, confianca: s.confianca, classe: s.classe }));
  const comAcorde = estimativas.filter(e => e.acorde), linhas = [];
  for (let i = 0; i < comAcorde.length; i += 4) {
    const grupo = comAcorde.slice(i, i + 4);
    linhas.push(novaLinha(' '.repeat(grupo.length * 6), grupo.map((e, k) => ({
      id: novoId(), pos: k * 6, acorde: e.acorde, conferida: false, t: e.t, ...(e.classe === 'incerto' ? { incerta: true } : {}),
    }))));
  }
  return { linhas, estimativas };
}
