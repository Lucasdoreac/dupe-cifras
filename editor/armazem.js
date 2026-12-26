// Onde o catálogo pessoal fica neste navegador, usado pelo editor e pelo catálogo do site.
import { podeGravarEm, origemDividida } from './core.js';

/** Endereço só desta página: texto claro. */
export const CHAVE = 'cifras-local:v1';
/** Endereço dividido: só o envelope cifrado. O texto claro nunca é gravado nem lido ali. */
export const CHAVE_COFRE = `${CHAVE}:cofre`;

export const dividido = origemDividida(location.href);
export const isolado = podeGravarEm(location.href, document.querySelector('meta[name="origem-dedicada"]')?.content);
export const permitido = isolado || dividido;

export const avisoDividido = `Este endereço (${location.host}) é dividido com outras páginas. O que você guardar vai cifrado com a sua senha.`;
