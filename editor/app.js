// Interface do editor. Todo texto da pessoa entra por textContent/value: nunca como HTML.
import * as C from './core.js';
import { cifrar } from './cifrador.js';
import { daBiblioteca, obter } from './biblioteca.js';
import { CHAVE, CHAVE_COFRE, dividido, permitido, avisoDividido } from './armazem.js';
import { criarCofre, selar, abrirCofre, decifrar, lerEnvelope } from './cofre.js';

const $ = s => document.querySelector(s);

/* ---------- armazenamento: por escolha da pessoa ---------- */
let banco = { musicas: [], consultas: [], aberta: '', termo: '' };
let nivel = 'memoria';          // 'memoria' | 'metadados' | 'tudo'
let sujo = false;               // há trabalho que sumiria ao fechar
let bloqueado = false, ilegivel = false;

// Endereço dividido: a chave só existe na memória desta página; some ao recarregar, sair ou trancar.
let cofre = null, guardarDepois = false;
let geracao = 0, gravando = 0, fila = Promise.resolve();  // gravações cifradas, em ordem
const chaveEmUso = dividido ? CHAVE_COFRE : CHAVE;

const avisar = mensagem => { $('#alerta').textContent = mensagem; $('#alerta').hidden = !mensagem; };
/** Apaga só o aviso que começa assim: outro erro na tela fica até a pessoa agir. */
const resolver = inicio => { if ($('#alerta').textContent.startsWith(inicio)) avisar(''); };
const lerGravado = () => { try { return localStorage.getItem(chaveEmUso); } catch { bloqueado = true; return null; } };
const temGravado = () => lerGravado() !== null;

/** Remove só as chaves desta página; o resto do armazenamento da origem não é tocado. */
function apagarGravado() {
  geracao++;  // gravação ainda na fila não pode recriar o que foi apagado
  try {
    for (const k of Object.keys(localStorage)) if (k === CHAVE || k.startsWith(`${CHAVE}:`)) localStorage.removeItem(k);
    ilegivel = false;
    return true;
  } catch { avisar('Não foi possível apagar. Limpe os dados deste site nas opções do navegador.'); return false; }
}

function aplicarSalvo(claro) {
  try {
    const o = JSON.parse(claro);
    const { musicas, consultas } = C.lerJSON(claro);
    banco = { musicas, consultas, aberta: String(o.aberta ?? ''), termo: String(o.termo ?? '') };
    nivel = o.nivel === 'metadados' ? 'metadados' : 'tudo';
    ilegivel = false;
    return true;
  } catch {
    ilegivel = true;
    avisar('O que estava salvo está ilegível e não foi alterado. Use "Apagar meus dados" para descartar.');
    return false;
  }
}

function carregar() {
  if (dividido || !permitido) return;  // em endereço dividido, só com a senha (ver destravar)
  const bruto = lerGravado();
  if (bloqueado) { avisar('Este navegador bloqueou o armazenamento. Dá para editar, mas exporte antes de fechar.'); return; }
  if (bruto !== null) aplicarSalvo(bruto);
}

/** Grava conforme a escolha. Devolve false quando o navegador recusa. */
function gravar() {
  if (nivel === 'memoria') return true;
  if (dividido && !cofre) return false;
  const musicas = nivel === 'metadados' ? C.soCatalogo(banco.musicas) : banco.musicas;
  const claro = JSON.stringify({ formato: 'cifras-local', versao: 1, nivel, ...banco, musicas });
  if (dividido) { gravarCifrado(claro); return true; }
  try {
    localStorage.setItem(CHAVE, claro);
    resolver('Não foi possível salvar');
    return true;
  } catch {
    avisar('Não foi possível salvar (armazenamento cheio ou bloqueado). Exporte uma cópia para não perder o trabalho.');
    return false;
  }
}

function gravarCifrado(claro) {
  const minha = geracao, usado = cofre;
  gravando++;
  fila = fila.then(async () => {
    if (minha !== geracao) return;
    const envelope = await selar(usado, claro);
    if (minha !== geracao) return;
    const atual = localStorage.getItem(CHAVE_COFRE);
    if (atual !== null && lerEnvelope(atual).sal !== usado.sal) throw new Error('outro cofre');  // nunca por cima de outro
    localStorage.setItem(CHAVE_COFRE, envelope);
    resolver('Não foi possível salvar');
  }).catch(() => {
    if (minha !== geracao) return;
    nivel = 'memoria';
    avisar('Não foi possível salvar (armazenamento cheio, bloqueado ou trocado em outra aba). Exporte uma cópia para não perder o trabalho.');
    desenhar();
    mostrarPrivacidade();
  }).finally(() => { gravando--; });
}

function mostrarPrivacidade() {
  for (const r of document.querySelectorAll('[name="nivel"]')) {
    r.checked = r.value === nivel;
    r.disabled = r.value !== 'memoria' && (!permitido || bloqueado || (dividido && !cofre));
  }
  $('#cofre').hidden = !dividido || bloqueado;
  $('#cofre-form').hidden = !!cofre;
  $('#trancar').hidden = !cofre;
  $('#privacidade-nota').textContent = bloqueado ? 'O navegador não deixa esta página salvar.'
    : !permitido ? 'Salvar está desligado neste endereço. Exporte uma cópia para guardar.'
    : dividido && !cofre ? `${avisoDividido} Sem a senha nada é lido nem gravado. Ela não é enviada nem tem recuperação.`
    : dividido ? 'Destravado. O que for guardado vai cifrado; a chave some ao recarregar, mudar de página ou trancar. Isso não protege contra código malicioso nesta página ou em outra deste endereço. A cópia exportada não é cifrada.'
    : `O que for salvo fica sem criptografia neste navegador. Quem usa este perfil, extensões e qualquer página aberta em ${location.origin} conseguem ler.`;
}

/** Abre (ou cria) o catálogo cifrado. A senha errada não lê nem grava nada. */
async function destravar(evento) {
  evento.preventDefault();
  const campo = $('#senha'), repetir = $('#senha2'), caixa = $('#senha2-caixa');
  const dizer = mensagem => { $('#cofre-estado').textContent = mensagem; };
  const senha = campo.value;
  if (!senha) { dizer('Digite a senha.'); campo.focus(); return; }
  const bruto = lerGravado();
  if (bloqueado) { mostrarPrivacidade(); return; }
  if (bruto === null && caixa.hidden) {
    caixa.hidden = false;
    dizer('Não há catálogo guardado aqui. Repita a senha para criar um; sem ela não há como recuperar.');
    repetir.focus();
    return;
  }
  if (bruto === null && repetir.value !== senha) { dizer('As senhas não são iguais.'); repetir.focus(); return; }
  $('#destravar').disabled = true;
  dizer('Abrindo…');
  try {
    if (bruto === null) {
      cofre = await criarCofre(senha);
      nivel = 'tudo';
      gravar();
      dizer('Catálogo protegido criado.');
    } else {
      const aberto = await abrirCofre(senha, bruto);
      const naTela = banco;
      if (!aplicarSalvo(aberto.claro)) { dizer(''); return; }
      cofre = aberto.cofre;
      banco.musicas = C.unirAoSalvo(banco.musicas, naTela.musicas);
      for (const c of naTela.consultas.slice().reverse()) banco.consultas = C.registrarConsulta(banco.consultas, c.termo, c.quando);
      banco.aberta = naTela.aberta || banco.aberta;
      if (guardarDepois) nivel = 'tudo';
      if (naTela.musicas.length || guardarDepois) gravar();
      $('#termo').value = banco.termo;
      dizer('Catálogo aberto.');
    }
    guardarDepois = false;
    campo.value = repetir.value = '';
    caixa.hidden = true;
  } catch (erro) {
    campo.value = repetir.value = '';
    dizer(erro.message);
    campo.focus();
  } finally {
    $('#destravar').disabled = false;
  }
  desenhar();
  mostrarPrivacidade();
  abrirPeloEndereco();
}

/** Tira da tela tudo o que veio do catálogo ou foi digitado. */
function limparTela() {
  banco = { musicas: [], consultas: [], aberta: '', termo: '' };
  nivel = 'memoria';
  sujo = guardarDepois = false;
  passado.clear();
  futuro.clear();
  selecionado = '';
  cancelar?.();
  proxima = -1;
  for (const f of document.querySelectorAll('#busca, #dados, #cifrador, #cofre-form')) f.reset();
  $('#texto').value = $('#acorde').value = $('#letra').value = '';
  $('#c-estado').textContent = $('#cofre-estado').textContent = '';
  $('#c-ver').hidden = $('#senha2-caixa').hidden = true;
  // A seção do editor fica escondida, mas o que estava desenhado nela não pode sobrar no documento.
  for (const id of ['#folha', '#estimativas']) $(id).replaceChildren();
  for (const id of ['#selecao-nome', '#dica', '#no-catalogo span']) $(id).textContent = '';
  $('#abrir-link').removeAttribute('href');
  avisar('');
}

async function trancar() {
  if (sujo && nivel !== 'tudo' && !confirm('A letra e os acordes não guardados somem ao trancar. Trancar mesmo assim?')) return;
  await fila;
  cofre = null;
  limparTela();
  desenhar();
  mostrarPrivacidade();
}

function escolherNivel(novo) {
  const antes = nivel;
  const perguntas = [
    ilegivel && novo !== 'memoria' && 'Há dados salvos ilegíveis. Substituir pelos da tela?',
    novo === 'memoria' && antes !== 'memoria' && 'Apagar o que está salvo neste navegador? O que está na tela continua até fechar a aba.',
    novo === 'metadados' && antes === 'tudo' && 'Apagar do navegador a letra e os acordes salvos, deixando só o catálogo e as consultas?',
  ].filter(Boolean);
  if (perguntas.every(p => confirm(p))) {
    nivel = novo;
    if (novo === 'memoria') {
      if (antes !== 'memoria' && !apagarGravado()) nivel = antes;
      else cofre = null;
      sujo = banco.musicas.length > 0;
    }
    else if (gravar()) ilegivel = false;
    else nivel = antes;
  }
  mostrarPrivacidade();
}

function apagarTudo() {
  if (!confirm('Apagar as cifras e consultas desta página, na tela e no navegador? Exporte antes se quiser guardar.')) return;
  if (!apagarGravado()) return;
  cofre = null;
  limparTela();
  desenhar();
  mostrarPrivacidade();
}

addEventListener('beforeunload', e => { if (gravando || (sujo && nivel !== 'tudo')) e.preventDefault(); });

/* ---------- estado do editor ---------- */
let selecionado = '';  // id do acorde
const passado = new Map(), futuro = new Map();  // por música
const atual = () => banco.musicas.find(m => m.id === banco.aberta);
const pilha = (mapa, id) => mapa.get(id) ?? mapa.set(id, []).get(id);

/** Toda alteração da música aberta passa por aqui, para poder desfazer. */
function mudar(funcao) {
  const m = atual(), antes = JSON.stringify(m);
  if (funcao(m) === false || JSON.stringify(m) === antes) return;
  pilha(passado, m.id).push(antes);
  if (pilha(passado, m.id).length > 200) passado.get(m.id).shift();
  futuro.set(m.id, []);
  m.atualizado = new Date().toISOString();
  sujo = true;
  resolver('Já existe');
  gravar();
  desenhar();
}

function voltar(de, para) {
  const m = atual();
  if (!m || !pilha(de, m.id).length) return;
  pilha(para, m.id).push(JSON.stringify(m));
  banco.musicas[banco.musicas.indexOf(m)] = JSON.parse(de.get(m.id).pop());
  gravar();
  desenhar();
}

const achar = (m, id) => {
  for (const [i, linha] of m.linhas.entries()) {
    const c = linha.acordes.find(x => x.id === id);
    if (c) return { c, linha, i };
  }
};

/** Coloca o acorde na linha `para` e posição `pos`; vira sugestão até a pessoa conferir. */
function mover(id, para, pos) {
  mudar(m => {
    const a = achar(m, id), destino = m.linhas.find(l => l.id === para);
    if (!a || !destino) return false;
    pos = C.limitar(pos, destino.texto);
    if (destino === a.linha && pos === a.c.pos) return false;
    a.linha.acordes.splice(a.linha.acordes.indexOf(a.c), 1);
    destino.acordes.push({ ...a.c, pos, conferida: false });
    C.ordenar(destino.acordes);
  });
}

function moverPor(tipo) {
  const m = atual(), a = m && achar(m, selecionado);
  if (!a) return;
  const passo = tipo.startsWith('-') ? -1 : 1, unidade = tipo.replace('-', '');
  if (unidade === 'linha') {
    const destino = m.linhas[a.i + passo];
    if (destino) mover(selecionado, destino.id, a.c.pos);
  } else {
    mover(selecionado, a.linha.id, unidade === 'letra' ? a.c.pos + passo : C.vizinha(a.linha.texto, a.c.pos, passo));
  }
  focar(selecionado);
}

const focar = id => $(`[data-acorde="${CSS.escape(id)}"]`)?.focus();

function alternarConferida() {
  mudar(m => { const a = achar(m, selecionado); if (!a) return false; a.c.conferida = !a.c.conferida; });
  focar(selecionado);
}
function apagarSelecionado() {
  mudar(m => { const a = achar(m, selecionado); if (!a) return false; a.linha.acordes.splice(a.linha.acordes.indexOf(a.c), 1); });
  selecionado = '';
  desenhar();
}

/* ---------- desenho da cifra ---------- */
const el = (tag, props = {}, ...filhos) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
};

function verso(linha, numero) {
  const g = C.grafemas(linha.texto);
  const silabas = C.iniciosDeSilaba(linha.texto);
  const cortes = [...new Set([0, ...silabas, ...linha.acordes.map(c => c.pos), ...g.flatMap((x, i) => (i && /\s/.test(g[i - 1]) && !/\s/.test(x) ? [i] : []))])]
    .sort((a, b) => a - b);
  const p = el('div', { className: 'verso' });
  p.setAttribute('role', 'group');
  p.setAttribute('aria-label', `Verso ${numero}`);
  let palavra = el('span', { className: 'palavra' });
  cortes.forEach((de, k) => {
    const ate = cortes[k + 1] ?? g.length;
    const trecho = g.slice(de, ate).join('');
    const cordas = el('span', { className: 'cordas' });
    for (const c of linha.acordes.filter(x => x.pos === de)) {
      const b = el('button', { type: 'button', className: c.conferida ? 'acorde' : 'acorde sugerida', textContent: c.incerta && !c.conferida ? `${c.acorde}?` : c.acorde });
      b.dataset.acorde = c.id;
      b.setAttribute('aria-pressed', String(c.id === selecionado));
      b.setAttribute('aria-label', `${c.acorde}, verso ${numero}, ${c.conferida ? 'conferida' : c.incerta ? 'incerta' : 'sugestão'}`);
      cordas.append(b);
    }
    const s = el('button', { type: 'button', className: 'silaba', textContent: trecho || ' ' });
    if (!trecho.trim()) s.setAttribute('aria-label', 'Espaço para acorde');
    s.dataset.linha = linha.id;
    s.dataset.pos = de;
    palavra.append(el('span', { className: 'unidade' }, cordas, s));
    if (/\s$/.test(trecho) || k === cortes.length - 1) { p.append(palavra); palavra = el('span', { className: 'palavra' }); }
  });
  return p;
}

/** Acorde mais largo que a sílaba usa a folga à direita; só empurra o texto se fosse bater em outro acorde. */
function compactar() {
  for (const v of document.querySelectorAll('#folha .verso')) {
    const unidades = [...v.querySelectorAll('.unidade')];
    unidades.forEach(u => u.classList.remove('solta'));
    unidades.forEach((u, i) => {
      const cordas = u.firstElementChild;
      if (!cordas.childElementCount) return;
      const precisa = cordas.lastElementChild.getBoundingClientRect().right - cordas.getBoundingClientRect().left;
      let livre = u.lastElementChild.scrollWidth, j = i + 1;
      while (j < unidades.length && !unidades[j].firstElementChild.childElementCount) livre += unidades[j++].getBoundingClientRect().width;
      const fimDoVerso = u.getBoundingClientRect().left + precisa <= v.getBoundingClientRect().right;
      if (fimDoVerso && (j === unidades.length || precisa + 6 <= livre)) u.classList.add('solta');
    });
  }
}
addEventListener('resize', compactar);

/* ---------- tela ---------- */
function desenhar() {
  const m = atual();
  $('#editor').hidden = !m;
  desenharLista();
  if (!m) return;
  for (const campo of ['titulo', 'artista', 'versao', 'link', 'notas'])
    if (document.activeElement !== $(`#${campo}`)) $(`#${campo}`).value = m[campo];
  const oficial = C.linkSeguro(m.link);
  $('#abrir-link').hidden = !oficial;
  if (oficial) $('#abrir-link').href = oficial;
  if (document.activeElement !== $('#texto')) $('#texto').value = C.escreverChordPro({ ...m, titulo: '', artista: '', versao: '', link: '' }).replace(/\n$/, '');
  $('#folha').replaceChildren(...m.linhas.map((l, i) => verso(l, i + 1)));
  compactar();
  const a = achar(m, selecionado);
  if (!a) selecionado = '';
  $('#selecao').hidden = !a;
  desenharRascunho(m);
  if (a) {
    $('#selecao-nome').textContent = `${a.c.acorde}, verso ${a.i + 1}${a.c.t === undefined ? '' : `, ${C.relogio(a.c.t)}`}: ${a.c.conferida ? 'conferida' : a.c.incerta ? 'incerta' : 'sugestão'}`;
    $('#conferir').textContent = a.c.conferida ? 'Voltar a sugestão' : 'Conferida';
  }
  const salva = nivel === 'tudo';
  $('#guardar-catalogo').hidden = salva;
  $('#no-catalogo').hidden = !salva;
  $('#no-catalogo').firstElementChild.textContent = `No seu catálogo, só neste navegador: ${C.estadoDeRevisao(m)}.`;
  $('#desfazer').disabled = !passado.get(m.id)?.length;
  $('#refazer').disabled = !futuro.get(m.id)?.length;
  const vez = m.estimativas[proxima];
  $('#dica').textContent = !m.linhas.length ? 'Abra "Texto" e escreva ou cole o que é seu.'
    : a ? 'Toque numa sílaba para levar o acorde até ela.'
    : vez ? `Próximo do rascunho: ${vez.acorde} (${C.relogio(vez.t)}). Toque na sílaba; para corrigir o nome, digite antes.`
    : 'Digite um acorde e toque numa sílaba. Toque num acorde para mover.';
}

/* ---------- rascunho da análise ---------- */
let proxima = -1;  // estimativa que entra no próximo toque numa sílaba

function desenharRascunho(m) {
  $('#rascunho').hidden = !m.estimativas.length;
  $('#estimativas').replaceChildren(...m.estimativas.map((e, i) => {
    if (!e.acorde) return el('li', {}, el('span', { className: 'vazio', textContent: `${C.relogio(e.t)} ${e.classe === 'silencio' ? 'silêncio' : 'não reconhecido'}` }));
    const b = el('button', { type: 'button' }, `${e.acorde}${e.classe === 'incerto' ? '?' : ''}`,
      el('small', { textContent: `${C.relogio(e.t)} · ${e.usada ? 'posto' : e.classe === 'incerto' ? 'incerto' : 'provável'}` }));
    b.dataset.estimativa = i;
    if (e.usada) b.dataset.usada = '';
    if (i === proxima) b.setAttribute('aria-current', 'true');
    return el('li', {}, b);
  }));
}

function escolherEstimativa(i) {
  proxima = i;
  selecionado = '';
  $('#acorde').value = atual()?.estimativas[i]?.acorde ?? '';
  desenhar();
}

function desenharLista() {
  const artistas = new Map(banco.musicas.filter(m => m.artista).map(m => [C.normalizar(m.artista), m.artista]));
  const escolhido = $('#filtro-artista').value;
  $('#filtro-artista').replaceChildren(el('option', { value: '', textContent: 'Todos' }),
    ...[...artistas].sort().map(([value, textContent]) => el('option', { value, textContent })));
  $('#filtro-artista').value = artistas.has(escolhido) ? escolhido : '';
  const achadas = C.buscar(banco.musicas, { termo: $('#termo').value, artista: $('#filtro-artista').value, estado: $('#filtro-estado').value });
  $('#lista').replaceChildren(...achadas.map(m => {
    const n = C.pendentes(m);
    const b = el('button', { type: 'button' }, el('strong', { textContent: m.titulo || 'Sem título' }),
      el('small', { textContent: [m.artista, m.versao, n ? `${n} por conferir` : ''].filter(Boolean).join(' · ') }));
    b.dataset.musica = m.id;
    if (m.id === banco.aberta) b.setAttribute('aria-current', 'true');
    return el('li', {}, b);
  }));
  $('#contagem').textContent = banco.musicas.length ? `${achadas.length} de ${banco.musicas.length}` : 'Nenhuma cifra guardada ainda.';
  const termo = $('#termo').value.trim();
  $('#externo').hidden = !termo || achadas.length > 0;
  $('#externo-link').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(termo);
  $('#consultas').replaceChildren(...banco.consultas.map(c => {
    const b = el('button', { type: 'button', textContent: c.termo });
    b.dataset.consulta = c.termo;
    return el('li', {}, b);
  }));
}

/* ---------- eventos ---------- */
function abrir(id) {
  if (id !== banco.aberta) { proxima = -1; $('#acorde').value = $('#letra').value = ''; }
  banco.aberta = id;
  selecionado = '';
  gravar();
  desenhar();
}

function registrar() {
  clearTimeout(registrar.espera);
  banco.consultas = C.registrarConsulta(banco.consultas, $('#termo').value);
  gravar();
  desenharLista();
}

$('#busca').addEventListener('submit', e => { e.preventDefault(); registrar(); });
$('#termo').addEventListener('input', () => {
  banco.termo = $('#termo').value;
  gravar();
  desenharLista();
  clearTimeout(registrar.espera);
  registrar.espera = setTimeout(registrar, 1500);
});
for (const id of ['#filtro-artista', '#filtro-estado']) $(id).addEventListener('change', desenharLista);
$('#consultas').addEventListener('click', e => {
  const t = e.target.closest('[data-consulta]')?.dataset.consulta;
  if (t === undefined) return;
  $('#termo').value = banco.termo = t;
  registrar();
});
$('#limpar-consultas').addEventListener('click', () => { banco.consultas = []; banco.termo = $('#termo').value = ''; clearTimeout(registrar.espera); gravar(); desenharLista(); });
$('#lista').addEventListener('click', e => { const id = e.target.closest('[data-musica]')?.dataset.musica; if (id) abrir(id); });

$('#nova').addEventListener('click', () => {
  const m = C.novaMusica();
  banco.musicas.push(m);
  sujo = true;
  abrir(m.id);
  $('#texto-caixa').open = true;
  $('#titulo').focus();
});

$('#dados').addEventListener('submit', e => e.preventDefault());
$('#dados').addEventListener('change', e => {
  const campo = e.target.id, valor = e.target.value.trim();
  mudar(m => {
    const igual = ['titulo', 'artista', 'versao'].includes(campo)
      && banco.musicas.find(x => x !== m && C.chave(x) === C.chave({ ...m, [campo]: valor }) && (x.titulo || x.artista));
    if (igual) {
      avisar(`Já existe "${igual.titulo}" com o mesmo artista e versão. Mude a versão para guardar as duas.`);
      return false;
    }
    const porLink = campo === 'link' && C.chaveDoLink(valor);
    const repetida = porLink && banco.musicas.find(x => x !== m && C.chaveDoLink(x.link) === porLink);
    if (repetida) {
      avisar(`Já existe no catálogo uma cifra com este link: "${repetida.titulo || 'Sem título'}".`);
      $('#link').value = m.link;
      return false;
    }
    m[campo] = valor;
  });
});

$('#aplicar').addEventListener('click', () => {
  mudar(m => {
    const lido = C.lerChordPro($('#texto').value);
    const linhas = C.aplicarTexto(m.linhas, lido.linhas.map(l => l.texto).join('\n'));
    m.linhas = linhas.slice(0, lido.linhas.length).map((l, i) => {
      // Os acordes valem os do texto; os que não mudaram mantêm id e conferência.
      const antigos = [...l.acordes];
      l.acordes = lido.linhas[i].acordes.map(c => {
        const k = antigos.findIndex(a => a.acorde === c.acorde && a.pos === c.pos);
        return k >= 0 ? antigos.splice(k, 1)[0] : c;
      });
      return l;
    });
  });
});

$('#folha').addEventListener('click', e => {
  const corda = e.target.closest('[data-acorde]');
  if (corda) {
    if (arrastou) return;
    selecionado = selecionado === corda.dataset.acorde ? '' : corda.dataset.acorde;
    desenhar();
    focar(corda.dataset.acorde);
    return;
  }
  const s = e.target.closest('[data-linha]');
  if (!s) return;
  const { linha, pos } = s.dataset;
  if (selecionado) {
    const id = selecionado;
    mover(id, linha, Number(pos));
    selecionado = '';
    desenhar();
    return;
  }
  const acorde = $('#acorde').value.trim();
  if (!acorde) { $('#dica').textContent = 'Primeiro digite o acorde no campo "Acorde".'; $('#acorde').focus(); return; }
  if (!C.ehAcorde(acorde)) { $('#dica').textContent = `"${acorde}" não parece um acorde.`; return; }
  const vez = atual().estimativas[proxima] ? proxima : -1;
  // Acorde que já veio do rascunho e está no mesmo tempo sai de onde estava: é o mesmo, mudando de lugar.
  const seguinte = vez < 0 ? -1 : atual().estimativas.findIndex((e, i) => i > vez && e.acorde && !e.usada);
  proxima = seguinte;
  mudar(m => {
    const l = m.linhas.find(x => x.id === linha), e = m.estimativas[vez];
    if (e) { for (const outra of m.linhas) outra.acordes = outra.acordes.filter(c => c.t !== e.t || c.conferida); e.usada = true; }  // o conferido não sai
    l.acordes.push({ id: C.novoId(), pos: Number(pos), acorde, conferida: false,
      ...(e ? { t: e.t, ...(e.classe === 'incerto' && acorde === e.acorde ? { incerta: true } : {}) } : {}) });
    C.ordenar(l.acordes);
  });
  if (vez >= 0) $('#acorde').value = atual().estimativas[seguinte]?.acorde ?? '';
  $(`[data-linha="${CSS.escape(linha)}"][data-pos="${pos}"]`)?.focus();
});

$('#folha').addEventListener('keydown', e => {
  const id = e.target.dataset?.acorde;
  if (!id) return;
  const lado = { ArrowLeft: '-', ArrowRight: '', ArrowUp: '-', ArrowDown: '' }[e.key];
  if (lado !== undefined) {
    e.preventDefault();
    selecionado = id;
    moverPor(lado + (e.key === 'ArrowUp' || e.key === 'ArrowDown' ? 'linha' : e.shiftKey ? 'letra' : 'silaba'));
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    selecionado = id;
    apagarSelecionado();
  } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
    selecionado = id;
    alternarConferida();
  }
});

/* arrastar com mouse, dedo ou caneta */
let arrasto = null, arrastou = false;
const unidadeEm = (x, y) => document.elementFromPoint(x, y)?.closest('.unidade');
const marcarAlvo = u => {
  document.querySelector('.alvo')?.classList.remove('alvo');
  u?.classList.add('alvo');
};
$('#folha').addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-acorde]');
  arrastou = false;
  if (b && e.button === 0) arrasto = { id: b.dataset.acorde, x: e.clientX, y: e.clientY, ponteiro: e.pointerId };
});
addEventListener('pointermove', e => {
  if (!arrasto || e.pointerId !== arrasto.ponteiro) return;
  if (Math.hypot(e.clientX - arrasto.x, e.clientY - arrasto.y) > 8) arrastou = true;
  if (arrastou) marcarAlvo(unidadeEm(e.clientX, e.clientY));
});
addEventListener('pointerup', e => {
  if (!arrasto || e.pointerId !== arrasto.ponteiro) return;
  const s = arrastou && unidadeEm(e.clientX, e.clientY)?.querySelector('[data-linha]');
  if (s) mover(arrasto.id, s.dataset.linha, Number(s.dataset.pos));
  arrasto = null;
  marcarAlvo(null);
});
addEventListener('pointercancel', () => { arrasto = null; marcarAlvo(null); });

document.querySelectorAll('[data-mover]').forEach(b => b.addEventListener('click', () => moverPor(b.dataset.mover)));
$('#conferir').addEventListener('click', alternarConferida);
$('#apagar-acorde').addEventListener('click', apagarSelecionado);
$('#renomear').addEventListener('click', () => {
  const novo = $('#acorde').value.trim();
  if (!C.ehAcorde(novo)) { $('#dica').textContent = 'Digite o novo acorde no campo "Acorde".'; return; }
  mudar(m => { const a = achar(m, selecionado); if (!a) return false; a.c.acorde = novo; a.c.conferida = false; delete a.c.incerta; });
});
$('#estimativas').addEventListener('click', e => {
  const i = e.target.closest('[data-estimativa]')?.dataset.estimativa;
  if (i !== undefined) escolherEstimativa(Number(i));
});
$('#usar-letra').addEventListener('click', () => {
  const letra = $('#letra').value.replace(/\s+$/, '');
  if (!letra) { $('#dica').textContent = 'Escreva ou cole a letra antes.'; $('#letra').focus(); return; }
  if (atual().linhas.some(l => l.texto.trim()) && !confirm('Trocar o texto atual por esta letra? Os acordes voltam para o rascunho.')) return;
  mudar(m => {
    m.linhas = letra.replace(/\r\n?/g, '\n').split('\n').map(t => C.novaLinha(t));
    for (const est of m.estimativas) est.usada = false;
  });
  const primeira = atual().estimativas.findIndex(x => x.acorde);
  if (primeira >= 0) escolherEstimativa(primeira);
});
$('#conferir-tudo').addEventListener('click', () => mudar(m => m.linhas.forEach(l => l.acordes.forEach(c => { c.conferida = true; }))));
for (const [id, n] of [['#descer', -1], ['#subir', 1]])
  $(id).addEventListener('click', () => {
    mudar(m => {
      for (const l of m.linhas) for (const c of l.acordes) c.acorde = C.transpor(c.acorde, n);
      for (const e of m.estimativas) e.acorde &&= C.transpor(e.acorde, n);
    });
    const vez = atual()?.estimativas[proxima];
    if (vez) $('#acorde').value = vez.acorde;
  });
$('#desfazer').addEventListener('click', () => voltar(passado, futuro));
$('#refazer').addEventListener('click', () => voltar(futuro, passado));
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.shiftKey ? voltar(futuro, passado) : voltar(passado, futuro); }
  if (k === 'y') { e.preventDefault(); voltar(futuro, passado); }
});

$('#guardar-catalogo').addEventListener('click', () => {
  if (!permitido || bloqueado) { $('#dica').textContent = 'Aqui não dá para guardar: use Exportar JSON.'; return; }
  if (dividido && !cofre) {
    guardarDepois = true;
    $('#dica').textContent = 'Para guardar aqui, digite ou crie a senha do seu catálogo.';
    $('#senha').focus();
    return;
  }
  escolherNivel('tudo');
  desenhar();
});
$('#cofre-form').addEventListener('submit', destravar);
$('#trancar').addEventListener('click', trancar);
$('#excluir').addEventListener('click', () => {
  const m = atual();
  if (!confirm(`Excluir "${m.titulo || 'Sem título'}" deste navegador?`)) return;
  banco.musicas = banco.musicas.filter(x => x !== m);
  passado.delete(m.id);
  futuro.delete(m.id);
  abrir('');
});

/* ---------- cifrar a partir do arquivo da pessoa ---------- */
let cancelar = null;  // função que interrompe a análise em andamento

function andamento(texto, valor) {
  const barra = $('#c-progresso');
  barra.hidden = false;
  if (valor === null) barra.removeAttribute('value'); else barra.value = valor;
  // O leitor de tela ouve cada etapa uma vez; a barra mostra o avanço.
  if ($('#c-estado').textContent !== `${texto}…`) $('#c-estado').textContent = `${texto}…`;
}

$('#cifrador').addEventListener('submit', async evento => {
  evento.preventDefault();
  if (cancelar) return;
  const dizer = mensagem => { $('#c-estado').textContent = mensagem; };
  const linkDigitado = $('#c-link').value.trim(), link = C.linkSeguro(linkDigitado);
  if (linkDigitado && !link) { dizer('O link precisa começar com http:// ou https://.'); $('#c-link').focus(); return; }
  let arquivo = $('#c-arquivo').files[0], nomeDaBiblioteca = '';
  // O arquivo escolhido à mão tem preferência; sem ele, só um link da própria biblioteca é buscado.
  const buscarNaBiblioteca = !arquivo && daBiblioteca(link, location.href);
  if (!arquivo && !buscarNaBiblioteca) {
    dizer(link ? 'A página não baixa o áudio do link: ele não é da sua biblioteca e fica só como referência. Escolha em "Arquivo" o áudio ou vídeo desta música que você já tem e pode usar.' : 'Escolha um arquivo de áudio ou vídeo.');
    $('#c-arquivo').focus();
    return;
  }
  const controle = new AbortController();
  cancelar = () => controle.abort();
  $('#c-gerar').disabled = true;
  $('#c-ver').hidden = true;
  $('#c-cancelar').hidden = false;
  try {
    if (buscarNaBiblioteca) {
      const achado = await obter(link, location.href, { sinal: controle.signal, progresso: andamento });
      arquivo = achado.arquivo;
      nomeDaBiblioteca = achado.item.titulo;
    }
    const { segmentos } = await cifrar(arquivo, { sinal: controle.signal, progresso: andamento });
    const { linhas, estimativas } = C.rascunho(segmentos);
    if (!linhas.length) {
      dizer(segmentos.every(s => s.classe === 'silencio') ? 'O arquivo só tem silêncio. Nenhum rascunho foi criado.' : 'Não reconheci nenhum acorde neste arquivo. Nenhum rascunho foi criado.');
      return;
    }
    const existente = link && banco.musicas.find(x => C.chaveDoLink(x.link) === C.chaveDoLink(link));
    if (existente) {
      // Mesmo link é a mesma entrada. Os versos e acordes que a pessoa já pôs ficam.
      abrir(existente.id);
      const trocar = confirm(`"${existente.titulo || 'Sem título'}" já está no catálogo com este link. Trocar o rascunho da análise dela? A cifra já montada fica.`);
      if (trocar) mudar(x => { x.estimativas = estimativas; if (!x.linhas.some(l => l.acordes.length || l.texto.trim())) x.linhas = linhas; });
      $('#rascunho').open = true;
      $('#cifrador').reset();
      $('#c-ver').hidden = false;
      dizer(trocar ? 'Este link já estava no catálogo: troquei só o rascunho da análise.' : 'Este link já está no catálogo: abri a cifra, sem mudar nada.');
      return;
    }
    const titulo = $('#c-titulo').value.trim() || String(nomeDaBiblioteca ?? '').trim() || arquivo.name.replace(/\.[^.]+$/, '');
    let versao = '';
    const igual = v => banco.musicas.some(x => C.chave(x) === C.chave({ artista: '', titulo, versao: v }));
    for (let n = 2; igual(versao); n++) versao = `rascunho ${n}`;
    const m = C.novaMusica({ titulo, versao, link, linhas, estimativas });
    banco.musicas.push(m);
    sujo = true;
    abrir(m.id);
    $('#rascunho').open = true;
    $('#cifrador').reset();
    const incertos = estimativas.filter(e => e.classe === 'incerto').length;
    dizer(`Rascunho pronto: ${estimativas.filter(e => e.acorde).length} acordes estimados${incertos ? `, ${incertos} incertos` : ''}. Confira de ouvido.`
      + (nivel === 'tudo' ? ' Ele já está no seu catálogo.' : permitido ? ' Para ele ficar no seu catálogo, use "Guardar no meu catálogo".' : ' Neste endereço não dá para salvar: exporte o JSON para guardar.'));
    $('#c-ver').hidden = false;
  } catch (erro) {
    dizer(erro.name === 'AbortError' ? 'Cancelado. Nada foi criado.'
      : erro.name === 'TimeoutError' ? 'A análise passou do tempo limite e foi interrompida. Envie um trecho menor.'
      : erro.message);
  } finally {
    // Solta o arquivo escolhido em qualquer saída; o original no aparelho não é tocado.
    $('#c-arquivo').value = '';
    cancelar = null;
    $('#c-gerar').disabled = false;
    $('#c-cancelar').hidden = true;
    $('#c-progresso').hidden = true;
  }
});
$('#c-cancelar').addEventListener('click', () => cancelar?.());
addEventListener('pagehide', () => cancelar?.());

/* ---------- arquivos ---------- */
function baixar(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  el('a', { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const nomeArquivo = m => C.normalizar(m.titulo || 'cifra').replace(/[ #+]+/g, '-').slice(0, 60) || 'cifra';
$('#exportar-tudo').addEventListener('click', () => { baixar('cifras.json', C.escreverJSON(banco.musicas, banco.consultas), 'application/json'); sujo = false; });
$('#exportar-catalogo').addEventListener('click', () => baixar('catalogo.json', C.escreverJSON(C.soCatalogo(banco.musicas), banco.consultas), 'application/json'));
$('#apagar-dados').addEventListener('click', apagarTudo);
for (const r of document.querySelectorAll('[name="nivel"]')) r.addEventListener('change', () => escolherNivel(r.value));
$('#exportar-json').addEventListener('click', () => baixar(`${nomeArquivo(atual())}.json`, C.escreverJSON([atual()]), 'application/json'));
$('#exportar-cho').addEventListener('click', () => baixar(`${nomeArquivo(atual())}.cho`, C.escreverChordPro(atual()), 'text/plain'));

$('#importar').addEventListener('change', async e => {
  const arquivo = e.target.files[0];
  e.target.value = '';
  if (!arquivo) return;
  resolver('Não deu para importar');
  try {
    if (arquivo.size > 5_000_000) throw new Error('Arquivo maior que 5 MB.');
    const fonte = await arquivo.text();
    let lido;
    if (/^\uFEFF?\s*\{\s*"/.test(fonte)) lido = C.lerJSON(fonte);
    else {
      const m = C.lerChordPro(fonte);
      m.titulo ||= arquivo.name.replace(/\.[^.]+$/, '');
      lido = { musicas: [m], consultas: [] };
    }
    const r = C.juntar(banco.musicas, lido.musicas);
    let trocadas = 0;
    for (const { atual: velha, nova } of r.conflitos) {
      if (!confirm(`"${velha.titulo}" já existe e o arquivo é diferente. Substituir pela do arquivo?`)) continue;
      r.acervo[r.acervo.indexOf(velha)] = { ...nova, id: velha.id };
      pilha(passado, velha.id).push(JSON.stringify(velha));
      trocadas++;
    }
    banco.musicas = r.acervo;
    if (r.adicionadas + r.restauradas + trocadas) sujo = true;
    for (const c of lido.consultas.slice().reverse()) banco.consultas = C.registrarConsulta(banco.consultas, c.termo, c.quando);
    gravar();
    desenhar();
    $('#contagem').textContent = `Importação: ${r.adicionadas} nova(s), ${r.restauradas} completada(s), ${r.repetidas} igual(is) ignorada(s), ${trocadas} substituída(s), ${r.conflitos.length - trocadas} mantida(s).`;
  } catch (erro) {
    avisar(`Não deu para importar: ${erro.message}`);
  }
});

addEventListener('storage', async e => {
  if ((dividido ? !cofre : nivel === 'memoria') || (e.key !== null && e.key !== chaveEmUso)) return;
  if (!temGravado()) {
    nivel = 'memoria';
    cofre = null;
    avisar('Os dados salvos foram apagados em outra aba. Nada mais será gravado até você escolher de novo.');
  } else if (dividido) {
    try { aplicarSalvo(await decifrar(cofre, lerGravado())); }
    catch {
      nivel = 'memoria';
      cofre = null;
      avisar('O catálogo guardado mudou em outra aba. Nada mais será gravado até você destravar de novo.');
    }
  } else carregar();
  desenhar();
  mostrarPrivacidade();
});

/** O catálogo do site aponta para uma entrada pelo ID. Só abre o que já foi carregado com permissão. */
function abrirPeloEndereco() {
  const id = /^#m=(.+)$/.exec(location.hash)?.[1];
  const achada = id && banco.musicas.find(m => m.id === decodeURIComponent(id));
  if (!achada) return;
  banco.aberta = achada.id;
  desenhar();
  $('#editor').scrollIntoView();
}

carregar();
$('#termo').value = banco.termo;
desenhar();
mostrarPrivacidade();
if (dividido && location.hash.startsWith('#m=')) $('#cofre-estado').textContent = 'Digite a senha para abrir a cifra escolhida.';
abrirPeloEndereco();
addEventListener('hashchange', abrirPeloEndereco);
