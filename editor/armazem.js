// Onde o catálogo pessoal fica neste navegador, usado pelo editor e pelo catálogo do site.
import { podeGravarEm, origemDividida } from './core.js';

export const CHAVE = 'cifras-local:v1';
const ABERTO = 'cifras-local:aberto';  // a pessoa já pediu para abrir o catálogo nesta sessão da aba

export const dividido = origemDividida(location.href);
export const isolado = podeGravarEm(location.href, document.querySelector('meta[name="origem-dedicada"]')?.content);
export const permitido = isolado || dividido;

const sessao = f => { try { return f(sessionStorage); } catch { return null; } };
export const consentido = () => isolado || (dividido && sessao(s => s.getItem(ABERTO)) === 'sim');
export const consentir = () => sessao(s => s.setItem(ABERTO, 'sim'));
export const desfazerConsentimento = () => sessao(s => s.removeItem(ABERTO));

export const avisoDividido = `Este endereço (${location.host}) é dividido com outras páginas, que conseguem ler o que for salvo aqui.`;
