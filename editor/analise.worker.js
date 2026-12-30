// Roda a análise fora da tela. Cancelar é encerrar este worker: a memória dele vai junto.
import { analisar } from './analise.js';

onmessage = ({ data }) => {
  try {
    postMessage({ resultado: analisar(data, progresso => postMessage({ progresso })) });
  } catch (erro) {
    postMessage({ erro: erro.message });
  }
};
