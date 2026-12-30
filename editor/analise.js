// Estimativa de tríades a partir de áudio já decodificado. Lógica pura: sem DOM, sem rede, sem gravar.
// Método: espectro por janela → picos → chroma (12 notas) → comparação com tríades maiores e menores.
// É estimativa: erra com bateria, voz por cima, acordes com sétima ou inversões. Nada aqui afirma certeza.
export const TAXA = 22050;
const N = 8192, PASSO = 4096;  // janela de 0,37 s, um quadro a cada 0,19 s
export const NOMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const TRIADES = NOMES.flatMap((nome, t) => [
  { acorde: nome, notas: [t, (t + 4) % 12, (t + 7) % 12] },
  { acorde: `${nome}m`, notas: [t, (t + 3) % 12, (t + 7) % 12] },
]);
export const LIMIAR = { silencio: 0.003, acorde: 0.72, provavel: 0.86, presenca: 0.3, minimo: 0.6 };

const janela = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / N));
const sen = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / N));

/** FFT radix-2 no próprio lugar. */
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let tam = 2; tam <= N; tam <<= 1) {
    const meio = tam >> 1, salto = N / tam;
    for (let i = 0; i < N; i += tam)
      for (let k = 0; k < meio; k++) {
        const a = i + k, b = a + meio, w = k * salto;
        const r = re[b] * cos[w] - im[b] * sen[w], m = re[b] * sen[w] + im[b] * cos[w];
        re[b] = re[a] - r; im[b] = im[a] - m;
        re[a] += r; im[a] += m;
      }
  }
}

/** Picos do espectro entre C2 e C7, como [nota MIDI fracionária, força]. */
function picos(re, im) {
  const mag = new Float64Array(N / 2);
  let maior = 0;
  for (let k = 0; k < N / 2; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > maior) maior = mag[k]; }
  const de = Math.floor((64 * N) / TAXA), ate = Math.ceil((2100 * N) / TAXA), saida = [];
  for (let k = de; k <= ate; k++) {
    if (mag[k] < maior * 0.04 || mag[k] <= mag[k - 1] || mag[k] < mag[k + 1]) continue;
    const [a, b, c] = [mag[k - 1], mag[k], mag[k + 1]].map(x => Math.log(x + 1e-12));
    const desvio = (a - c) / (2 * (a - 2 * b + c) || 1);
    saida.push([69 + 12 * Math.log2(((k + desvio) * TAXA) / N / 440), mag[k]]);
  }
  return saida;
}

/** Melhor tríade para um chroma; `valor` 0 quando as três notas não estão presentes. */
function comparar(chroma, baixo) {
  const norma = Math.hypot(...chroma), maior = Math.max(...chroma);
  let melhor = { acorde: '', valor: 0 };
  if (!norma) return melhor;
  for (const t of TRIADES) {
    if (t.notas.some(n => chroma[n] < maior * LIMIAR.presenca)) continue;
    const valor = t.notas.reduce((s, n) => s + chroma[n], 0) / (norma * Math.sqrt(3));
    const peso = valor + (t.notas[0] === baixo ? 0.02 : 0);  // desempata pela nota mais grave
    if (peso > (melhor.peso ?? 0)) melhor = { acorde: t.acorde, valor, peso };
  }
  return melhor;
}

/**
 * Recebe mono a TAXA Hz. Devolve trechos `{inicio, fim, acorde, confianca, classe}`, com classe
 * 'provavel', 'incerto', 'silencio' ou 'indefinido' (há som, mas não dá para dizer o acorde).
 */
export function analisar(amostras, aoProgredir = () => {}) {
  const total = Math.max(1, Math.ceil((amostras.length - N) / PASSO) + 1);
  const re = new Float64Array(N), im = new Float64Array(N);
  const quadros = [];
  for (let q = 0; q < total; q++) {
    let soma = 0;
    const ini = q * PASSO, real = Math.min(N, amostras.length - ini);
    for (let i = 0; i < N; i++) {
      const v = i < real ? amostras[ini + i] : 0;
      soma += v * v;
      re[i] = v * janela[i];
      im[i] = 0;
    }
    const volume = Math.sqrt(soma / Math.max(1, real));
    let p = [];
    if (volume >= LIMIAR.silencio) { fft(re, im); p = picos(re, im); }
    quadros.push({ volume, picos: p });
    if (q % 32 === 0) aoProgredir(q / total);
  }

  // Afinação: média circular do quanto os picos se afastam da escala de A = 440 Hz.
  let x = 0, y = 0;
  for (const { picos: p } of quadros) for (const [nota, f] of p) { x += f * Math.cos(2 * Math.PI * nota); y += f * Math.sin(2 * Math.PI * nota); }
  const afinacao = x || y ? Math.atan2(y, x) / (2 * Math.PI) : 0;  // em semitons, de -0,5 a 0,5

  const forte = [...quadros.map(q => q.volume)].sort((a, b) => a - b)[Math.floor(quadros.length * 0.95)] ?? 0;
  const lidos = quadros.map(({ volume, picos: p }) => {
    if (volume < Math.max(LIMIAR.silencio, forte * 0.05)) return { rotulo: '-', valor: 0 };
    const chroma = new Array(12).fill(0);
    let grave = Infinity;
    const teto = Math.max(...p.map(([, f]) => f), 0);
    for (const [nota, f] of p) {
      const n = Math.round(nota - afinacao);
      chroma[((n % 12) + 12) % 12] += f * (n > 83 ? 0.5 : 1);
      if (f > teto * 0.25 && n < grave) grave = n;
    }
    const m = comparar(chroma, ((grave % 12) + 12) % 12);
    return m.valor >= LIMIAR.acorde ? { rotulo: m.acorde, valor: m.valor } : { rotulo: '?', valor: m.valor };
  });

  // Alisa: cada quadro fica com o rótulo mais frequente entre os cinco ao redor.
  const alisado = lidos.map((atual, i) => {
    const votos = new Map();
    for (const v of lidos.slice(Math.max(0, i - 2), i + 3)) votos.set(v.rotulo, (votos.get(v.rotulo) ?? 0) + 1);
    const maximo = Math.max(...votos.values());
    return votos.get(atual.rotulo) === maximo ? atual.rotulo : [...votos].find(([, n]) => n === maximo)[0];
  });

  const trechos = [];
  alisado.forEach((rotulo, i) => {
    const ultimo = trechos.at(-1);
    if (ultimo?.rotulo === rotulo) ultimo.ate = i + 1;
    else trechos.push({ rotulo, de: i, ate: i + 1 });
  });
  // Trecho curto demais é passagem entre acordes: vai para o vizinho anterior (ou o seguinte, no começo).
  const curto = Math.ceil((LIMIAR.minimo * TAXA) / PASSO);
  for (let i = 0; i < trechos.length && trechos.length > 1;) {
    if (trechos[i].ate - trechos[i].de >= curto) { i++; continue; }
    if (i) trechos[i - 1].ate = trechos[i].ate; else trechos[1].de = trechos[0].de;
    trechos.splice(i, 1);
    if (i && trechos[i] && trechos[i - 1].rotulo === trechos[i].rotulo) { trechos[i - 1].ate = trechos[i].ate; trechos.splice(i, 1); }
  }

  const duracao = amostras.length / TAXA;
  const instante = q => (q <= 0 ? 0 : q >= total ? duracao : Math.min(duracao, (q * PASSO + (N - PASSO) / 2) / TAXA));
  const segmentos = trechos.map(t => {
    const iguais = lidos.slice(t.de, t.ate).filter(v => v.rotulo === t.rotulo);
    const confianca = iguais.length ? iguais.reduce((s, v) => s + v.valor, 0) / iguais.length : 0;
    const classe = t.rotulo === '-' ? 'silencio' : t.rotulo === '?' || !iguais.length ? 'indefinido'
      : confianca >= LIMIAR.provavel && iguais.length >= (t.ate - t.de) * 0.7 ? 'provavel' : 'incerto';
    return {
      inicio: Number(instante(t.de).toFixed(2)), fim: Number(instante(t.ate).toFixed(2)),
      acorde: classe === 'provavel' || classe === 'incerto' ? t.rotulo : '', confianca: Number(confianca.toFixed(2)), classe,
    };
  });
  aoProgredir(1);
  return { segmentos, duracao, afinacao: Math.round(afinacao * 100) };
}
