// Põe as cifras da pessoa na lista do catálogo do site, sem tocar nas públicas. A busca da página já as filtra.
import { lerJSON, estadoDeRevisao } from './core.js';
import { CHAVE, CHAVE_COFRE, dividido, permitido } from './armazem.js';
import { abrirCofre, decifrar } from './cofre.js';

const lista = document.querySelector('main ol'), busca = document.querySelector('main input[type=search]');
const el = (tag, props = {}, ...filhos) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
};
const campoEstilo = 'font:inherit;color:inherit;background:transparent;border:3px solid var(--tinta);padding:.6rem;margin:.25rem .5rem .25rem 0;max-width:100%';

const nota = el('p', { id: 'meu-estado' });
nota.setAttribute('role', 'status');
const senha = el('input', { type: 'password', id: 'meu-senha', autocomplete: 'current-password' });
senha.style.cssText = campoEstilo;
const cofreForm = el('form', { id: 'meu-cofre', hidden: true },
  el('label', {}, 'Senha do seu catálogo ', senha),
  el('button', { type: 'submit', id: 'meu-catalogo', className: 'partilhar', textContent: 'Mostrar minhas cifras' }));
const ocultar = el('button', { type: 'button', id: 'meu-ocultar', className: 'partilhar', textContent: 'Ocultar minhas cifras', hidden: true });
lista.before(el('p', {}, el('a', { href: 'editor/index.html', textContent: 'Cifrar uma música' })), cofreForm, ocultar, nota);

let cofre = null;  // só na memória desta página

const tirar = () => { for (const li of lista.querySelectorAll('li[data-pessoal]')) li.remove(); };

/** Recebe o texto claro do catálogo (ou null quando não há) e põe cada entrada no topo da lista. */
function mostrar(claro) {
  tirar();
  let musicas = [];
  try {
    if (claro !== null) musicas = lerJSON(claro).musicas;
  } catch {
    nota.textContent = 'Não deu para ler as suas cifras neste navegador. Nada foi alterado.';
    return;
  }
  nota.textContent = musicas.length ? `${musicas.length} cifra(s) sua(s), guardada(s) só neste navegador.`
    : dividido ? 'O seu catálogo está vazio.' : '';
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

const guardado = chave => { try { return localStorage.getItem(chave); } catch { return null; } };

function trancar(mensagem = '') {
  cofre = null;
  tirar();
  senha.value = '';
  ocultar.hidden = true;
  cofreForm.hidden = false;
  nota.textContent = mensagem;
}

cofreForm.addEventListener('submit', async e => {
  e.preventDefault();
  const digitada = senha.value;
  if (!digitada) { nota.textContent = 'Digite a senha.'; return; }
  const bruto = guardado(CHAVE_COFRE);
  if (bruto === null) { nota.textContent = 'Não há catálogo protegido neste navegador. Crie o seu em "Cifrar uma música".'; senha.value = ''; return; }
  nota.textContent = 'Abrindo…';
  try {
    const aberto = await abrirCofre(digitada, bruto);
    cofre = aberto.cofre;
    cofreForm.hidden = true;
    ocultar.hidden = false;
    mostrar(aberto.claro);
  } catch (erro) {
    nota.textContent = erro.message;
  } finally {
    senha.value = '';
  }
});
ocultar.addEventListener('click', () => trancar());

if (dividido) cofreForm.hidden = false;
else if (permitido) mostrar(guardado(CHAVE));

// Voltando pelo histórico do navegador, a lista reflete o que mudou no editor.
addEventListener('pageshow', async e => {
  if (!e.persisted) return;
  if (!dividido) { if (permitido) mostrar(guardado(CHAVE)); return; }
  if (!cofre) return;
  const bruto = guardado(CHAVE_COFRE);
  try { mostrar(bruto === null ? null : await decifrar(cofre, bruto)); }
  catch { trancar('O catálogo mudou. Digite a senha de novo.'); }
});
