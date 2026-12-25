// Põe as cifras da pessoa na lista do catálogo do site, sem tocar nas públicas. A busca da página já as filtra.
import { lerJSON, estadoDeRevisao } from './core.js';
import { CHAVE, dividido, permitido, consentido, consentir, avisoDividido } from './armazem.js';

const lista = document.querySelector('main ol'), busca = document.querySelector('main input[type=search]');
const el = (tag, props = {}, ...filhos) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
};

const nota = el('p', { id: 'meu-estado' });
nota.setAttribute('role', 'status');
const botao = el('button', { type: 'button', id: 'meu-catalogo', className: 'partilhar', textContent: 'Mostrar minhas cifras deste navegador', hidden: true });
lista.before(el('p', {}, el('a', { href: 'editor/index.html', textContent: 'Cifrar uma música' })), botao, nota);

function mostrar() {
  for (const li of lista.querySelectorAll('li[data-pessoal]')) li.remove();
  let musicas = [];
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto !== null) musicas = lerJSON(bruto).musicas;
  } catch {
    nota.textContent = 'Não deu para ler as suas cifras neste navegador. Nada foi alterado.';
    return;
  }
  nota.textContent = musicas.length ? `${musicas.length} cifra(s) sua(s), guardada(s) só neste navegador.`
    : dividido ? 'Nenhuma cifra sua guardada neste navegador.' : '';
  // textContent em tudo: o que a pessoa escreveu nunca vira HTML.
  lista.prepend(...musicas.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR')).map(m => {
    const a = el('a', { href: `editor/index.html#m=${encodeURIComponent(m.id)}` },
      el('span', { className: 'num', textContent: '★' }),
      el('span', {}, el('strong', { textContent: m.titulo || 'Sem título' }),
        el('small', { textContent: ['sua cifra', m.artista, m.versao].filter(Boolean).join(' · ') })),
      el('em', { textContent: estadoDeRevisao(m) }));
    const li = el('li', {}, a);
    li.dataset.pessoal = m.id;
    return li;
  }));
  busca.dispatchEvent(new Event('input'));  // aplica a busca que já estiver digitada
}

botao.addEventListener('click', () => {
  if (!confirm(`${avisoDividido} Ler o seu catálogo salvo neste navegador?`)) return;
  consentir();
  botao.hidden = true;
  mostrar();
});

function iniciar() {
  if (!permitido) return;
  if (consentido()) mostrar();
  else botao.hidden = false;
}
iniciar();
// Voltando pelo histórico do navegador, a lista reflete o que mudou no editor.
addEventListener('pageshow', e => { if (e.persisted && consentido()) { botao.hidden = true; mostrar(); } });
