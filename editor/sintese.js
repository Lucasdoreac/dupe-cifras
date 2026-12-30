// Sinais inventados para os testes: notas somadas com alguns harmônicos. Nenhuma gravação de terceiros.
// Não vai no pacote publicado.
export const TRIADE = { C: [60, 64, 67], G: [55, 59, 62], Am: [57, 60, 64], F: [53, 57, 60], D: [62, 66, 69], Em: [52, 55, 59] };

export function trecho(notas, segundos, taxa, { volume = 0.5, desafinacao = 0 } = {}) {
  const s = new Float32Array(Math.round(segundos * taxa));
  for (const nota of notas) {
    const f = 440 * 2 ** ((nota - 69 + desafinacao / 100) / 12);
    for (let h = 1; h <= 4; h++) {
      const passo = (2 * Math.PI * f * h) / taxa;
      for (let i = 0; i < s.length; i++) s[i] += (volume / notas.length / (h * h)) * Math.sin(passo * i);
    }
  }
  const borda = Math.min(Math.round(taxa * 0.02), s.length >> 1);
  for (let i = 0; i < borda; i++) { s[i] *= i / borda; s[s.length - 1 - i] *= i / borda; }
  return s;
}

export function juntar(...partes) {
  const s = new Float32Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { s.set(p, i); i += p.length; }
  return s;
}

/** Ruído repetível (sem Math.random). */
export function ruido(segundos, taxa, volume = 0.3) {
  let x = 12345;
  return Float32Array.from({ length: Math.round(segundos * taxa) }, () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return (x / 1073741824 - 1) * volume;
  });
}

/** WAV PCM 16 bits mono, como Uint8Array. */
export function wav(amostras, taxa) {
  const b = new DataView(new ArrayBuffer(44 + amostras.length * 2));
  const texto = (pos, t) => [...t].forEach((c, i) => b.setUint8(pos + i, c.charCodeAt(0)));
  texto(0, 'RIFF'); b.setUint32(4, 36 + amostras.length * 2, true); texto(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, taxa, true); b.setUint32(28, taxa * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  texto(36, 'data'); b.setUint32(40, amostras.length * 2, true);
  amostras.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Uint8Array(b.buffer);
}
