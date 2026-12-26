// Fixtures inventadas para o teste: frases sem sentido e acordes de exercício. Nenhuma obra de terceiros.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from './core.js';

const silabas = t => { const g = C.grafemas(t), s = C.iniciosDeSilaba(t); return s.map((de, i) => g.slice(de, s[i + 1] ?? g.length).join('')); };

test('sílabas com acentos, dígrafos, ditongos, hiatos e hífen', () => {
  assert.deepEqual(silabas('janela'), ['ja', 'ne', 'la']);
  assert.deepEqual(silabas('coração'), ['co', 'ra', 'ção']);
  assert.deepEqual(silabas('chuveiro'), ['chu', 'vei', 'ro']);
  assert.deepEqual(silabas('saúde'), ['sa', 'ú', 'de']);
  assert.deepEqual(silabas('guarda-chuva'), ['guar', 'da', '-', 'chu', 'va']);
  assert.deepEqual(silabas('carro azul'), ['car', 'ro ', 'a', 'zul']);
});

test('grafemas: emoji composto e acento combinante contam como uma letra', () => {
  assert.equal(C.grafemas('a👩‍🚀é').length, 3);
  assert.equal(C.grafemas('cafe\u0301').length, 4);
  assert.deepEqual(C.iniciosDeSilaba(''), [0]);
});

test('sílabas repetidas têm posições diferentes', () => {
  assert.deepEqual(C.iniciosDeSilaba('lalá lalá'), [0, 2, 5, 7]);
  assert.equal(C.vizinha('lalá lalá', 2, 1), 5);
  assert.equal(C.vizinha('lalá lalá', 5, -1), 2);
});

test('transposição só mexe em acordes', () => {
  assert.equal(C.transpor('C', 1), 'C#');
  assert.equal(C.transpor('Bbm7', -1), 'Am7');
  assert.equal(C.transpor('Eb/G', 2), 'F/A');
  assert.equal(C.transpor('F#m7(b5)', 1), 'Gm7(b5)');
  assert.equal(C.transpor('B', 1), 'C');
  assert.equal(C.transpor('C6/9', 2), 'D6/9');
  assert.equal(C.transpor('refrão', 2), 'refrão');
  assert.equal(C.ehAcorde('<script>'), false);
});

test('ChordPro: ida e volta fiel, com dois acordes na mesma posição e linha só de acordes', () => {
  const fonte = '{title: Exercício Um}\n{artist: Fulana}\n{x_version: lenta}\n[C][G7]Pêra-d’água ✨ [Am]nuvem\n[C] [F]\n\n<b>texto</b>\n';
  const m = C.lerChordPro(fonte);
  assert.equal(C.escreverChordPro(m), fonte);
  assert.deepEqual(m.linhas[0].acordes.map(c => [c.pos, c.acorde]), [[0, 'C'], [0, 'G7'], [14, 'Am']]);
  assert.equal(m.linhas[3].texto, '<b>texto</b>');
  assert.ok(m.linhas[0].acordes.every(c => c.conferida === false));
});

test('texto simples não ganha acorde inventado', () => {
  const m = C.lerChordPro('uma frase qualquer\noutra frase');
  assert.equal(m.linhas.length, 2);
  assert.ok(m.linhas.every(l => !l.acordes.length));
});

test('JSON: ida e volta fiel e sem duplicar', () => {
  const m = C.lerChordPro('{title: Ensaio}\n{artist: Beltrano}\n[D]tijolo');
  m.linhas[0].acordes[0].conferida = true;
  const { musicas } = C.lerJSON(C.escreverJSON([m], [{ termo: 'tijolo', quando: 'x' }]));
  assert.deepEqual(musicas, [m]);
  const r = C.juntar([m], musicas);
  assert.deepEqual([r.acervo.length, r.repetidas, r.adicionadas], [1, 1, 0]);
});

test('deduplicação ignora acento, caixa e pontuação; versão diferente não é duplicata', () => {
  const a = C.novaMusica({ titulo: 'Canção do Balde', artista: 'Sicrána' });
  assert.equal(C.chave(a), C.chave({ titulo: 'CANCAO  do balde!', artista: 'sicrana', versao: '' }));
  assert.notEqual(C.chave(a), C.chave({ ...a, versao: 'ao vivo' }));
  const r = C.juntar([a], [C.novaMusica({ titulo: 'cancao do balde', artista: 'SICRANA', link: 'https://example.com' })]);
  assert.equal(r.conflitos.length, 1);
});

test('JSON ruim dá erro legível e campos estranhos são descartados', () => {
  assert.throws(() => C.lerJSON('{'), /JSON válido/);
  assert.throws(() => C.lerJSON('{"a":1}'), /linhas/);
  const [m] = C.lerJSON('{"titulo":"x","__proto__":{"y":1},"extra":2,"linhas":[{"texto":"ab","acordes":[{"pos":99,"acorde":"C"}]}]}').musicas;
  assert.equal(m.extra, undefined);
  assert.equal(m.linhas[0].acordes[0].pos, 2);
});

test('editar o texto mantém os acordes no lugar', () => {
  const m = C.lerChordPro('o [C]gato [G]pulou\n[F]sofá');
  const [a, b] = C.aplicarTexto(m.linhas, 'novo começo\no velho gato pulou\nsofá');
  assert.equal(a.acordes.length, 0);
  assert.equal(b.texto, 'o velho gato pulou');
  assert.equal(b.id, m.linhas[0].id);
  assert.deepEqual(b.acordes.map(c => c.pos), [8, 13]);
});

test('busca, filtros e histórico', () => {
  const a = C.lerChordPro('{title: Árvore}\n{artist: Fulana}\n[C]folha seca');
  const b = C.lerChordPro('{title: Barco}\n{artist: Beltrano}\n[G]vela');
  b.linhas[0].acordes[0].conferida = true;
  assert.deepEqual(C.buscar([a, b], { termo: 'arvore FOLHA' }), [a]);
  assert.deepEqual(C.buscar([a, b], { artista: 'beltrano' }), [b]);
  assert.deepEqual(C.buscar([a, b], { estado: 'pendente' }), [a]);
  assert.deepEqual(C.buscar([a, b], { estado: 'conferida' }), [b]);
  let h = C.registrarConsulta([], 'Árvore', '1');
  h = C.registrarConsulta(h, 'barco', '2');
  h = C.registrarConsulta(h, 'arvore', '3');
  assert.deepEqual(h.map(x => x.termo), ['arvore', 'barco']);
});

test('link externo só aceita http e https', () => {
  assert.equal(C.linkSeguro('javascript:alert(1)'), '');
  assert.equal(C.linkSeguro('https://example.com/a'), 'https://example.com/a');
});

test('só grava neste computador ou em origem declarada exclusiva', () => {
  assert.ok(C.podeGravarEm('http://127.0.0.1:8798/'));
  assert.ok(C.podeGravarEm('https://cifras.exemplo.dev/', 'https://cifras.exemplo.dev'));
  assert.ok(!C.podeGravarEm('https://cifras.exemplo.dev/'));
  assert.ok(!C.podeGravarEm('https://cifras.exemplo.dev/', 'https://outro.exemplo.dev'));
  assert.ok(!C.podeGravarEm('http://cifras.exemplo.dev/', 'http://cifras.exemplo.dev'));
  assert.ok(!C.podeGravarEm('https://alguem.github.io/x/', 'https://alguem.github.io'));
});

test('catálogo não leva letra; a cópia completa o preenche sem duplicar', () => {
  const m = C.lerChordPro('{title: Ensaio}\n[C]segredo inventado');
  const [c] = C.soCatalogo([m]);
  assert.ok(!C.escreverJSON([c]).includes('segredo'));
  assert.equal(m.linhas.length, 1);
  const r = C.juntar([c], [m]);
  assert.deepEqual([r.acervo.length, r.restauradas, r.conflitos.length], [1, 1, 0]);
  assert.equal(r.acervo[0].linhas.length, 1);
  assert.equal(C.juntar(r.acervo, [c]).repetidas, 1);
});

test('rascunho da análise: acordes editáveis com tempo, incerteza e sem nada conferido', () => {
  const seg = (inicio, acorde, classe) => ({ inicio, fim: inicio + 2, acorde, confianca: 0.9, classe });
  const { linhas, estimativas } = C.rascunho([seg(0, 'C', 'provavel'), seg(2, '', 'silencio'), seg(4, 'Am', 'incerto'), seg(6, 'F', 'provavel'), seg(8, 'G', 'provavel'), seg(10, 'C', 'provavel')]);
  assert.equal(estimativas.length, 6);
  assert.deepEqual([C.relogio(0), C.relogio(1.95), C.relogio(59.6), C.relogio(605)], ['0:00', '0:02', '1:00', '10:05']);
  assert.deepEqual(linhas.map(l => l.acordes.map(c => [c.acorde, c.t, !!c.incerta, c.conferida])), [
    [['C', 0, false, false], ['Am', 4, true, false], ['F', 6, false, false], ['G', 8, false, false]], [['C', 10, false, false]],
  ]);
  const m = C.novaMusica({ titulo: 'Rascunho', link: 'https://exemplo.invalid/v/1', notas: 'anotação inventada', linhas, estimativas });
  const volta = C.lerJSON(C.escreverJSON([m])).musicas[0];
  assert.deepEqual(volta, m);
  assert.equal(C.buscar([volta], { termo: 'anotacao' }).length, 1);
  assert.equal(C.buscar([volta], { termo: 'exemplo v 1' }).length, 1);
  const catalogo = C.soCatalogo([m])[0];
  assert.deepEqual([catalogo.linhas, catalogo.estimativas, catalogo.notas, catalogo.link], [[], [], '', m.link]);
  assert.equal(C.lerChordPro(C.escreverChordPro(m)).linhas[0].acordes.map(c => c.pos).join(), '0,6,12,18');
});

test('estimativas estranhas num arquivo importado são saneadas', () => {
  const m = C.validarMusica({ linhas: [], estimativas: [{ t: 'x', fim: -3, acorde: 7, confianca: 9, classe: 'certo' }] });
  assert.deepEqual(m.estimativas, [{ t: 0, fim: 0, acorde: '', confianca: 1, classe: 'indefinido', usada: false }]);
});

test('mesma entrada por ID ou link de origem; o mesmo vídeo escrito de outro jeito conta', () => {
  const links = ['https://www.youtube.com/watch?v=abc123&t=9', 'https://youtu.be/abc123', 'https://m.youtube.com/shorts/abc123'];
  assert.deepEqual([...new Set(links.map(C.chaveDoLink))], ['youtube:abc123']);
  assert.notEqual(C.chaveDoLink('https://exemplo.invalid/?v=1'), C.chaveDoLink('https://exemplo.invalid/?v=2'));
  assert.equal(C.chaveDoLink('javascript:alert(1)'), '');
  const salva = C.novaMusica({ titulo: 'Ensaio', link: links[0], linhas: [C.novaLinha('la', [])] });
  const renomeada = { ...salva, titulo: 'Ensaio renomeado' };
  const outroId = C.novaMusica({ titulo: 'Outro nome', link: links[1], linhas: [C.novaLinha('la', [])] });
  for (const nova of [renomeada, outroId]) {
    const r = C.juntar([salva], [nova]);
    assert.deepEqual([r.acervo.length, r.conflitos.length, r.adicionadas], [1, 1, 0]);
  }
});

test('abrir o catálogo salvo junta sem sobrescrever nem repetir ID ou link', () => {
  const link = 'https://youtu.be/abc123';
  const salva = C.novaMusica({ titulo: 'Ensaio', link, linhas: [C.novaLinha('salva', [])] });
  const naTela = { ...salva, linhas: [C.novaLinha('mudada nesta aba', [])] };
  const nova = C.novaMusica({ titulo: 'Só da aba', linhas: [C.novaLinha('x', [])] });
  const r = C.unirAoSalvo([salva], [naTela, nova, salva]);
  assert.equal(r.length, 3);
  assert.equal(r[0], salva);
  assert.equal(new Set(r.map(m => m.id)).size, 3);
  assert.deepEqual(r.map(m => m.link), [link, '', '']);
  assert.ok(r[1].notas.includes(link) && r[1].versao === '(desta aba)');
  const soCatalogo = C.soCatalogo([salva])[0];
  assert.deepEqual(C.unirAoSalvo([soCatalogo], [salva]), [salva]);
});

test('estado de revisão e endereço dividido', () => {
  const acorde = conferida => ({ id: 'a', pos: 0, acorde: 'C', conferida });
  assert.equal(C.estadoDeRevisao(C.novaMusica()), 'sem cifra');
  assert.equal(C.estadoDeRevisao(C.novaMusica({ linhas: [C.novaLinha('la', [acorde(false)])] })), 'a conferir');
  assert.equal(C.estadoDeRevisao(C.novaMusica({ linhas: [C.novaLinha('la', [acorde(true)])] })), 'conferida');
  assert.equal(C.origemDividida('https://alguem.github.io/x/'), true);
  assert.equal(C.origemDividida('http://127.0.0.1:8000/'), false);
});
