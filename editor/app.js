// Interface do editor. Todo texto da pessoa entra por textContent/value: nunca como HTML.
import * as C from './core.js';

const $ = s => document.querySelector(s);
const CHAVE = 'cifras-local:v1';

/* ---------- armazenamento: por escolha da pessoa ---------- */
let banco = { musicas: [], consultas: [], aberta: '', termo: '' };
let nivel = 'memoria';          // 'memoria' | 'metadados' | 'tudo'
let sujo = false;               // há trabalho que sumiria ao fechar
let bloqueado = false, ilegivel = false;
const permitido = C.podeGravarEm(location.href, document.querySelector('meta[name="origem-dedicada"]')?.content);

const avisar = mensagem => { $('#alerta').textContent = mensagem; $('#alerta').hidden = !mensagem; };
/** Apaga só o aviso que começa assim: outro erro na tela fica até a pessoa agir. */
const resolver = inicio => { if ($('#alerta').textContent.startsWith(inicio)) avisar(''); };
const lerGravado = () => { try { return localStorage.getItem(CHAVE); } catch { bloqueado = true; return null; } };
const temGravado = () => lerGravado() !== null;

/** Remove só as chaves desta página; o resto do armazenamento da origem não é tocado. */
function apagarGravado() {
  try {
    for (const k of Object.keys(localStorage)) if (k === CHAVE || k.startsWith(`${CHAVE}:`)) localStorage.removeItem(k);
    ilegivel = false;
    return true;
  } catch { avisar('Não foi possível apagar. Limpe os dados deste site nas opções do navegador.'); return false; }
}

function carregar() {
  if (!permitido) return;  // em endereço dividido, nada é lido
  const bruto = lerGravado();
  if (bloqueado) { avisar('Este navegador bloqueou o armazenamento. Dá para editar, mas exporte antes de fechar.'); return; }
  if (bruto === null) return;
  try {
    const o = JSON.parse(bruto);
    const { musicas, consultas } = C.lerJSON(bruto);
    banco = { musicas, consultas, aberta: String(o.aberta ?? ''), termo: String(o.termo ?? '') };
    nivel = o.nivel === 'metadados' ? 'metadados' : 'tudo';
    ilegivel = false;
  } catch {
    ilegivel = true;
    avisar('O que estava salvo está ilegível e não foi alterado. Use "Apagar meus dados" para descartar.');
  }
}

/** Grava conforme a escolha. Devolve false quando o navegador recusa. */
function gravar() {
  if (nivel === 'memoria') return true;
  const musicas = nivel === 'metadados' ? C.soCatalogo(banco.musicas) : banco.musicas;
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ formato: 'cifras-local', versao: 1, nivel, ...banco, musicas }));
    resolver('Não foi possível salvar');
    return true;
  } catch {
    avisar('Não foi possível salvar (armazenamento cheio ou bloqueado). Exporte uma cópia para não perder o trabalho.');
    return false;
  }
}

function mostrarPrivacidade() {
  for (const r of document.querySelectorAll('[name="nivel"]')) {
    r.checked = r.value === nivel;
    r.disabled = r.value !== 'memoria' && (!permitido || bloqueado);
  }
  $('#privacidade-nota').textContent = bloqueado ? 'O navegador não deixa esta página salvar.'
    : !permitido ? `Salvar está desligado: ${location.host} pode ser dividido com outras páginas, que leriam seus dados. Exporte uma cópia para guardar.`
    : `O que for salvo fica sem criptografia neste navegador. Quem usa este perfil, extensões e qualquer página aberta em ${location.origin} conseguem ler.`;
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
    if (novo === 'memoria') { if (antes !== 'memoria' && !apagarGravado()) nivel = antes; sujo = banco.musicas.length > 0; }
    else if (gravar()) ilegivel = false;
    else nivel = antes;
  }
  mostrarPrivacidade();
}

function apagarTudo() {
  if (!confirm('Apagar as cifras e consultas desta página, na tela e no navegador? Exporte antes se quiser guardar.')) return;
  if (!apagarGravado()) return;
  banco = { musicas: [], consultas: [], aberta: '', termo: '' };
  nivel = 'memoria';
  sujo = false;
  passado.clear();
  futuro.clear();
  selecionado = '';
  for (const f of document.querySelectorAll('#busca, #dados')) f.reset();
  $('#texto').value = $('#acorde').value = '';
  avisar('');
  desenhar();
  mostrarPrivacidade();
}

addEventListener('beforeunload', e => { if (sujo && nivel !== 'tudo') e.preventDefault(); });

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
      const b = el('button', { type: 'button', className: c.conferida ? 'acorde' : 'acorde sugerida', textContent: c.acorde });
      b.dataset.acorde = c.id;
      b.setAttribute('aria-pressed', String(c.id === selecionado));
      b.setAttribute('aria-label', `${c.acorde}, verso ${numero}, ${c.conferida ? 'conferida' : 'sugestão'}`);
      cordas.append(b);
    }
    const s = el('button', { type: 'button', className: 'silaba', textContent: trecho || ' ' });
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
  for (const campo of ['titulo', 'artista', 'versao', 'link'])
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
  if (a) {
    $('#selecao-nome').textContent = `${a.c.acorde}, verso ${a.i + 1}: ${a.c.conferida ? 'conferida' : 'sugestão'}`;
    $('#conferir').textContent = a.c.conferida ? 'Voltar a sugestão' : 'Conferida';
  }
  $('#desfazer').disabled = !passado.get(m.id)?.length;
  $('#refazer').disabled = !futuro.get(m.id)?.length;
  $('#dica').textContent = !m.linhas.length ? 'Abra "Texto" e escreva ou cole o que é seu.'
    : a ? 'Toque numa sílaba para levar o acorde até ela.' : 'Digite um acorde e toque numa sílaba. Toque num acorde para mover.';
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
    const igual = banco.musicas.find(x => x !== m && C.chave(x) === C.chave({ ...m, [campo]: valor }) && (x.titulo || x.artista));
    if (igual && campo !== 'link') {
      avisar(`Já existe "${igual.titulo}" com o mesmo artista e versão. Mude a versão para guardar as duas.`);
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
  mudar(m => {
    const l = m.linhas.find(x => x.id === linha);
    l.acordes.push({ id: C.novoId(), pos: Number(pos), acorde, conferida: false });
    C.ordenar(l.acordes);
  });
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
  mudar(m => { const a = achar(m, selecionado); if (!a) return false; a.c.acorde = novo; a.c.conferida = false; });
});
$('#conferir-tudo').addEventListener('click', () => mudar(m => m.linhas.forEach(l => l.acordes.forEach(c => { c.conferida = true; }))));
for (const [id, n] of [['#descer', -1], ['#subir', 1]])
  $(id).addEventListener('click', () => mudar(m => m.linhas.forEach(l => l.acordes.forEach(c => { c.acorde = C.transpor(c.acorde, n); }))));
$('#desfazer').addEventListener('click', () => voltar(passado, futuro));
$('#refazer').addEventListener('click', () => voltar(futuro, passado));
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.shiftKey ? voltar(futuro, passado) : voltar(passado, futuro); }
  if (k === 'y') { e.preventDefault(); voltar(futuro, passado); }
});

$('#excluir').addEventListener('click', () => {
  const m = atual();
  if (!confirm(`Excluir "${m.titulo || 'Sem título'}" deste navegador?`)) return;
  banco.musicas = banco.musicas.filter(x => x !== m);
  passado.delete(m.id);
  futuro.delete(m.id);
  abrir('');
});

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

addEventListener('storage', e => {
  if (nivel === 'memoria' || (e.key !== null && e.key !== CHAVE)) return;
  if (temGravado()) carregar();
  else {
    nivel = 'memoria';
    avisar('Os dados salvos foram apagados em outra aba. Nada mais será gravado até você escolher de novo.');
  }
  desenhar();
  mostrarPrivacidade();
});

carregar();
$('#termo').value = banco.termo;
desenhar();
mostrarPrivacidade();
