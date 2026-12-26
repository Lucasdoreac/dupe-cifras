// Gera as mídias dos testes numa pasta temporária, a partir dos sinais de sintese.js. Precisa de ffmpeg.
// Nenhum arquivo de áudio ou vídeo fica no repositório; quem chama apaga a pasta no fim.
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TAXA } from './analise.js';
import { TRIADE, trecho, juntar, wav } from './sintese.js';

export async function gerarMidias(pasta) {
  const caminho = nome => join(pasta, nome);
  await writeFile(caminho('acordes.wav'), wav(juntar(...['C', 'G', 'Am', 'F'].map(n => trecho(TRIADE[n], 2, TAXA))), TAXA));
  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 60_000 });
  const preto = segundos => ['-f', 'lavfi', '-i', `color=black:s=64x64:r=5:d=${segundos}`];
  const video = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
  ffmpeg('-i', caminho('acordes.wav'), '-c:a', 'libmp3lame', '-b:a', '48k', caminho('acordes.mp3'));
  ffmpeg(...preto(8), '-i', caminho('acordes.wav'), ...video, '-c:a', 'aac', '-b:a', '64k', '-shortest', caminho('acordes.mp4'));
  ffmpeg(...preto(3), ...video, caminho('sem-som.mp4'));
}
