// Do arquivo da pessoa até os trechos de acordes. Tudo em memória: não baixa, não envia, não grava áudio.
import { TAXA } from './analise.js';

export const LIMITE = { bytes: 300_000_000, semDuracao: 50_000_000, segundos: 15 * 60, ms: 5 * 60_000 };

/** Espera a promessa ou o cancelamento, o que vier antes. O que chegar depois é descartado. */
function ateCancelar(promessa, sinal) {
  return new Promise((ok, falha) => {
    const parar = () => falha(sinal.reason);
    if (sinal.aborted) return parar();
    sinal.addEventListener('abort', parar, { once: true });
    promessa.then(ok, falha).finally(() => sinal.removeEventListener('abort', parar));
  });
}

/** Duração pelos metadados, sem carregar o arquivo inteiro. O endereço temporário é liberado sempre. */
async function duracaoDe(arquivo, sinal) {
  const url = URL.createObjectURL(arquivo);
  const midia = document.createElement('video');
  let espera;
  try {
    return await ateCancelar(new Promise(ok => {
      midia.preload = 'metadata';
      midia.onloadedmetadata = () => ok(midia.duration);
      midia.onerror = () => ok(NaN);
      espera = setTimeout(ok, 10_000, NaN);
      midia.src = url;
    }), sinal);
  } finally {
    clearTimeout(espera);
    midia.onloadedmetadata = midia.onerror = null;
    midia.removeAttribute('src');
    midia.load();
    URL.revokeObjectURL(url);
  }
}

async function paraMono(arquivo, sinal) {
  let bytes;
  try { bytes = await ateCancelar(arquivo.arrayBuffer(), sinal); }
  catch (e) { if (sinal.aborted) throw e; throw new Error('Não deu para ler o arquivo neste aparelho.'); }
  let audio;
  try { audio = await ateCancelar(new OfflineAudioContext(1, 1, TAXA).decodeAudioData(bytes), sinal); }
  catch (e) {
    if (sinal.aborted) throw e;
    throw new Error('Este navegador não conseguiu ler o áudio do arquivo. Confira se ele tem som e tente MP3, M4A, WAV ou MP4.');
  }
  if (audio.duration > LIMITE.segundos) throw new Error('Mídia com mais de 15 minutos. Envie só o trecho da música.');
  const mono = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const canal = audio.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += canal[i] / audio.numberOfChannels;
  }
  return mono;
}

function noWorker(mono, sinal, progresso) {
  const worker = new Worker(new URL('./analise.worker.js', import.meta.url), { type: 'module' });
  return ateCancelar(new Promise((ok, falha) => {
    worker.onmessage = ({ data }) => {
      if (sinal.aborted) return;
      if (data.resultado) ok(data.resultado);
      else if (data.erro) falha(new Error(data.erro));
      else progresso('Analisando os acordes', data.progresso);
    };
    worker.onerror = () => falha(new Error('A análise não carregou. Confira se o servidor local está ligado (ou se há internet), recarregue a página e tente de novo.'));
    worker.postMessage(mono, [mono.buffer]);
  }), sinal).finally(() => worker.terminate());
}

/** Lança `AbortError` ou `TimeoutError` quando interrompido. */
export async function cifrar(arquivo, { sinal, progresso }) {
  if (!arquivo.size) throw new Error('O arquivo está vazio.');
  if (arquivo.size > LIMITE.bytes) throw new Error('Arquivo maior que 300 MB. Envie só o trecho da música.');
  const interno = new AbortController();
  const repassar = () => interno.abort(sinal.reason);
  sinal.addEventListener('abort', repassar, { once: true });
  const relogio = setTimeout(() => interno.abort(new DOMException('tempo esgotado', 'TimeoutError')), LIMITE.ms);
  try {
    if (sinal.aborted) repassar();
    progresso('Lendo o arquivo', null);
    const segundos = await duracaoDe(arquivo, interno.signal);
    if (segundos > LIMITE.segundos && Number.isFinite(segundos)) throw new Error('Mídia com mais de 15 minutos. Envie só o trecho da música.');
    if (!Number.isFinite(segundos) && arquivo.size > LIMITE.semDuracao) throw new Error('Não deu para saber a duração. Para este formato, o limite é 50 MB.');
    const mono = await paraMono(arquivo, interno.signal);
    progresso('Analisando os acordes', 0);
    return await noWorker(mono, interno.signal, progresso);
  } finally {
    clearTimeout(relogio);
    sinal.removeEventListener('abort', repassar);
  }
}
