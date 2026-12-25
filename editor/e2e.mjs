// Teste no navegador real, por DevTools Protocol, sem dependências.
// Uso: node editor/e2e.mjs  (precisa de um Chrome com --remote-debugging-port=9222)
// Abre um contexto descartável: não lê nem grava no armazenamento do perfil.
import http from 'node:http';
import { readFile, writeFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const servidor = http.createServer(async (req, res) => {
  const nome = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  if (nome === 'outra/pagina') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><link rel="icon" href="data:,"><title>outra</title>');
  try {
    if (nome.includes('/') || nome.includes('..')) throw 0;
    const corpo = await readFile(join(RAIZ, nome));
    res.writeHead(200, { 'content-type': `${TIPOS[extname(nome)] ?? 'text/plain'}; charset=utf-8` }).end(corpo);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const URL_APP = `http://127.0.0.1:${servidor.address().port}/`;
const outro = http.createServer(servidor.listeners('request')[0]);
await new Promise(r => outro.listen(0, '127.0.0.1', r));
const URL_OUTRA_ORIGEM = `http://127.0.0.1:${outro.address().port}/`;
const simulados = new Map();  // https://... respondidos aqui dentro, sem rede
const TMP = await mkdtemp(join(tmpdir(), 'cifras-e2e-'));

const { webSocketDebuggerUrl } = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const ws = new WebSocket(webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0, sessao;
const esperando = new Map(), pedidos = [], erros = [];
let respostaDialogo = true;
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { const [ok, falha] = esperando.get(m.id); m.error ? falha(new Error(m.error.message)) : ok(m.result); return; }
  if (m.method === 'Fetch.requestPaused') responder(m.params, m.sessionId);
  if (m.method === 'Network.requestWillBeSent') pedidos.push(m.params.request.url);
  if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') erros.push(m.params.entry.text);
  if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: respostaDialogo });
};
const cdp = (method, params = {}, s = sessao) => new Promise((ok, falha) => {
  esperando.set(++id, [ok, falha]);
  ws.send(JSON.stringify({ id, method, params, sessionId: s ?? undefined }));
});

async function responder({ requestId, request }, s) {
  const u = new URL(request.url), site = simulados.get(u.origin);
  const nome = u.pathname.split('/').pop() || 'index.html';
  let corpo = null;
  try { corpo = await readFile(join(site.pasta, nome)); } catch {}
  await cdp('Fetch.fulfillRequest', {
    requestId, responseCode: corpo ? 200 : 404, body: (corpo ?? Buffer.from('')).toString('base64'),
    responseHeaders: [{ name: 'content-type', value: `${TIPOS[extname(nome)] ?? 'text/plain'}; charset=utf-8` }, ...(site?.cabecalhos ?? [])],
  }, s);
}

const { browserContextId } = await cdp('Target.createBrowserContext', { disposeOnDetach: true });
let falhas = 0, total = 0;
const conferir = (nome, ok, detalhe = '') => {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${nome}${ok ? '' : ` ${JSON.stringify(detalhe)}`}`);
};
const pausa = ms => new Promise(r => setTimeout(r, ms));
const ev = async expr => {
  const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
const centro = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+Math.min(r.width/2,12),y:r.y+r.height/2}})()`);
const mouse = (type, p, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1, ...extra });
const clicar = async sel => { const p = await centro(sel); await mouse('mousePressed', p); await mouse('mouseReleased', p); await pausa(60); };
const toque = (type, p) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] });
const tocar = async sel => { const p = await centro(sel); await toque('touchStart', p); await toque('touchEnd', p); await pausa(150); };
const arrastar = async (de, para, comToque) => {
  await centro(de);
  const b = await centro(para);
  const a = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(de)}).getBoundingClientRect();return{x:r.x+8,y:r.y+r.height/2}})()`);
  const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (comToque) { await toque('touchStart', a); await toque('touchMove', meio); await toque('touchMove', b); await toque('touchEnd', b); }
  else { await mouse('mousePressed', a); await mouse('mouseMoved', meio, { buttons: 1 }); await mouse('mouseMoved', b, { buttons: 1 }); await mouse('mouseReleased', b); }
  await pausa(150);
};
const TECLAS = { ArrowLeft: 37, ArrowRight: 39, ArrowDown: 40, ArrowUp: 38, Delete: 46, Enter: 13 };
const tecla = async (key, modifiers = 0) => {
  const comum = { key, code: key, windowsVirtualKeyCode: TECLAS[key], modifiers, ...(key === 'Enter' ? { text: '\r' } : {}) };
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...comum });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...comum });
  await pausa(60);
};
const digitar = async (sel, texto, enter = false) => {
  await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();e.select?.()})()`);
  await cdp('Input.insertText', { text: texto });
  await ev(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new Event('change',{bubbles:true}))`);
  if (enter) await tecla('Enter');
};
const banco = () => ev(`JSON.parse(localStorage.getItem('cifras-local:v1'))`);
const aberta = async () => { const b = await banco(); return b.musicas.find(m => m.id === b.aberta); };
const acordes = async () => (await aberta()).linhas.map(l => l.acordes.map(c => `${c.acorde}@${c.pos}`).join(' '));
const silaba = (verso, pos) => `#folha .verso:nth-child(${verso}) .silaba[data-pos="${pos}"]`;
const botaoAcorde = nome => `#folha [aria-label^="${nome}, "]`;
const semTransbordo = () => ev(`(()=>{const w=document.documentElement.clientWidth;return{sobra:document.documentElement.scrollWidth-w,fora:[...document.querySelectorAll('#folha button')].filter(e=>e.getBoundingClientRect().right>w+.5).length}})()`);
// Cada acorde tem de estar na mesma coluna da sílaba em que o modelo o ancorou.
const desalinhados = () => ev(`(()=>{const m=(()=>{const b=JSON.parse(localStorage.getItem('cifras-local:v1'));return b.musicas.find(x=>x.id===b.aberta)})();
  return m.linhas.flatMap(l=>l.acordes).filter(c=>{const b=document.querySelector('[data-acorde="'+c.id+'"]');const u=b.closest('.unidade'),s=u.querySelector('.silaba');
  return Number(s.dataset.pos)!==c.pos||Math.abs(u.getBoundingClientRect().left-s.getBoundingClientRect().left)>1||s.getBoundingClientRect().top<b.getBoundingClientRect().bottom-1}).map(c=>c.acorde)})()`);

async function novaAba(largura, antes, url = URL_APP) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId }, null);
  ({ sessionId: sessao } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  for (const d of ['Page', 'Runtime', 'Network', 'Log', 'DOM']) await cdp(`${d}.enable`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: largura, height: 900, deviceScaleFactor: 1, mobile: largura < 600 });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: largura < 600 });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: largura < 600 ? 'dark' : 'light' }] });
  if (antes) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: antes });
  await cdp('Page.bringToFront');
  if (url.startsWith('https:')) await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  await cdp('Page.navigate', { url });
  await pausa(700);
  return targetId;
}
const recarregar = async () => { await cdp('Page.reload'); await pausa(800); };
const fechar = alvo => cdp('Target.closeTarget', { targetId: alvo }, null);

try {
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: TMP }, null);
  const ENTRADA = '<img src=x onerror=window.invadido=1>';
  for (const largura of [1280, 390]) {
    console.log(`\n== ${largura} px`);
    const alvo = await novaAba(largura);
    await ev('localStorage.clear()');
    await recarregar();
    const apontar = largura < 600 ? tocar : clicar;

    conferir('padrão é não gravar', await ev(`document.querySelector('[name=nivel]:checked').value==='memoria' && localStorage.length===0`));
    await apontar('[name=nivel][value=tudo]');

    await apontar('#nova');
    await digitar('#titulo', 'Exercício de Janela');
    await digitar('#artista', 'Pessoa Inventada');
    await digitar('#texto', 'A janela amarela abriu cedo para o guarda-chuva\nlalá lalá, coração e saúde\n' + ENTRADA + ' 👩‍🚀 é\n' + 'supercalifragilisticamentexpialidocioso'.repeat(2));
    await apontar('#aplicar');
    conferir('texto vira quatro versos', (await aberta()).linhas.length === 4);
    conferir('nenhum acorde é colocado sozinho', (await acordes()).join('') === '');

    await digitar('#acorde', 'C');
    await apontar(silaba(1, 2));
    await digitar('#acorde', 'G7');
    await apontar(silaba(1, 2));
    await digitar('#acorde', 'Am');
    await apontar(silaba(2, 5));
    conferir('dois acordes na mesma posição e sílaba repetida', (await acordes()).slice(0, 2).join(' | ') === 'C@2 G7@2 | Am@5', await acordes());
    conferir('posição nova nasce como sugestão', (await aberta()).linhas[0].acordes.every(c => !c.conferida));

    await ev(`document.querySelector('${botaoAcorde('Am')}').focus()`);
    await tecla('ArrowRight');
    conferir('teclado: seta move por sílaba', (await acordes())[1] === 'Am@7', await acordes());
    await tecla('ArrowLeft', 8);
    conferir('teclado: Shift+seta move por letra', (await acordes())[1] === 'Am@6', await acordes());
    await tecla('ArrowDown');
    conferir('teclado: seta para baixo muda de verso', (await acordes())[2] === 'Am@6', await acordes());
    await tecla('ArrowUp');
    await apontar('#conferir');
    conferir('marcar como conferida', (await aberta()).linhas[1].acordes[0].conferida);
    await apontar(botaoAcorde('Am'));  // tira a seleção

    await apontar(botaoAcorde('Am'));
    await apontar(silaba(2, 0));
    conferir(`${largura < 600 ? 'toque' : 'clique'}: seleciona e leva até a sílaba`, (await acordes())[1] === 'Am@0', await acordes());
    await arrastar(botaoAcorde('Am'), silaba(2, 7), largura < 600);
    conferir(`arrastar com ${largura < 600 ? 'o dedo' : 'o mouse'}`, (await acordes())[1] === 'Am@7', await acordes());
    conferir('acordes alinhados às sílabas', !(await desalinhados()).length, await desalinhados());

    const batidas = await ev(`(()=>{const r=[...document.querySelectorAll('#folha .acorde')].map(e=>e.getBoundingClientRect());return r.filter((a,i)=>r.some((b,j)=>j>i&&a.left<b.right-.5&&b.left<a.right-.5&&a.top<b.bottom-.5&&b.top<a.bottom-.5)).length})()`);
    conferir('acordes não se sobrepõem', batidas === 0, batidas);
    const rasgo = await ev(`(()=>{const a=document.querySelector('${silaba(1, 2)}').getBoundingClientRect(),b=document.querySelector('${silaba(1, 4)}').getBoundingClientRect();return b.left-a.right})()`);
    conferir('dois acordes numa sílaba não rasgam a palavra', Math.abs(rasgo) < 2, rasgo);

    await apontar('#subir');
    conferir('transpõe meio tom acima', (await acordes()).slice(0, 2).join(' | ') === 'C#@2 G#7@2 | A#m@7', await acordes());
    await apontar('#desfazer');
    conferir('desfazer', (await acordes())[0] === 'C@2 G7@2', await acordes());
    await apontar('#refazer');
    conferir('refazer', (await acordes())[0] === 'C#@2 G#7@2', await acordes());
    await apontar('#desfazer');

    const t = await semTransbordo();
    conferir(`sem transbordo em ${largura} px, com palavra enorme`, t.sobra <= 0 && t.fora === 0, t);
    conferir('HTML digitado aparece como texto', await ev(`!window.invadido && !document.querySelector('main img') && document.querySelector('#folha').textContent.includes('<img')`));

    await digitar('#termo', 'janela', true);
    const antes = await aberta();
    await recarregar();
    conferir('recarregar mantém a cifra', JSON.stringify(await aberta()) === JSON.stringify(antes));
    conferir('recarregar mantém consulta e histórico', await ev(`document.querySelector('#termo').value==='janela' && [...document.querySelectorAll('#consultas button')].some(b=>b.textContent==='janela')`));
    await digitar('#termo', 'exercicio JANELA');
    conferir('busca ignora acento e caixa', await ev(`document.querySelectorAll('#lista li').length===1`));
    await digitar('#termo', 'nada disso');
    conferir('sem resultado, só oferece link de busca no site oficial', await ev(`!document.querySelector('#externo').hidden && document.querySelector('#externo-link').href.startsWith('https://www.youtube.com/results?search_query=nada%20disso')`));
    await digitar('#termo', '');

    for (const botao of ['#exportar-json', '#exportar-cho']) { await apontar(botao); await pausa(500); }
    const baixados = await readdir(TMP);
    conferir('exporta JSON e ChordPro', baixados.includes('exercicio-de-janela.json') && baixados.includes('exercicio-de-janela.cho'), baixados);
    const importar = async nome => {
      const { root } = await cdp('DOM.getDocument');
      const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#importar' });
      await cdp('DOM.setFileInputFiles', { nodeId, files: [join(TMP, nome)] });
      await pausa(600);
    };
    await importar('exercicio-de-janela.json');
    conferir('importar o JSON exportado não duplica', (await banco()).musicas.length === 1);
    respostaDialogo = true;
    await apontar('#excluir');
    conferir('excluir pede confirmação e exclui', (await banco()).musicas.length === 0);
    await importar('exercicio-de-janela.json');
    const voltou = (await banco()).musicas[0];
    conferir('JSON volta idêntico', JSON.stringify(voltou.linhas) === JSON.stringify(antes.linhas) && voltou.titulo === antes.titulo);
    await apontar('#lista button');
    await apontar('#excluir');
    await importar('exercicio-de-janela.cho');
    const doCho = (await banco()).musicas[0];
    const forma = m => JSON.stringify([m.titulo, m.artista, m.linhas.map(l => [l.texto, l.acordes.map(c => [c.pos, c.acorde])])]);
    conferir('ChordPro volta com o mesmo texto e posições', forma(doCho) === forma(antes), [forma(doCho), forma(antes)]);
    await writeFile(join(TMP, 'ruim.json'), '{"linhas": ');
    await importar('ruim.json');
    conferir('arquivo quebrado dá erro legível', await ev(`/JSON válido/.test(document.querySelector('#alerta').textContent)`));

    await apontar('#lista button');
    if (process.env.CAPTURAS) {
      const foto = await cdp('Page.captureScreenshot', { captureBeyondViewport: true });
      await writeFile(join(process.env.CAPTURAS, `cifras-editor-${largura}.png`), Buffer.from(foto.data, 'base64'));
    }
    for (const nome of await readdir(TMP)) await rm(join(TMP, nome));
    await fechar(alvo);
  }

  const SEGREDO = 'frase inventada reservada';
  const criar = async () => {
    await clicar('#nova');
    await digitar('#titulo', 'Ensaio Reservado');
    await digitar('#texto', `[C]${SEGREDO}`);
    await clicar('#aplicar');
    await digitar('#termo', 'ensaio', true);
    await digitar('#termo', 'ENSAIO', true);
  };
  const guardado = () => ev(`localStorage.getItem('cifras-local:v1')`);
  const resumo = () => ev(`({nivel:document.querySelector('[name=nivel]:checked').value,cifras:document.querySelectorAll('#lista li').length,consultas:[...document.querySelectorAll('#consultas button')].map(b=>b.textContent)})`);
  const importar = async nome => {
    const { root } = await cdp('DOM.getDocument');
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#importar' });
    await cdp('DOM.setFileInputFiles', { nodeId, files: [join(TMP, nome)] });
    await pausa(600);
  };
  const marcado = v => clicar(`[name=nivel][value=${v}]`);

  console.log('\n== privacidade');
  let alvo = await novaAba(1280);
  await ev(`localStorage.clear(); localStorage.setItem('de-outra-pagina','fica')`);
  await recarregar();
  await criar();
  conferir('modo memória não grava nada', await ev(`localStorage.length===1`));
  conferir('histórico não repete consulta', (await resumo()).consultas.join() === 'ENSAIO', await resumo());
  await recarregar();
  conferir('modo memória: recarregar esquece', (await resumo()).cifras === 0, await resumo());
  await criar();
  await marcado('metadados');
  conferir('catálogo salvo não contém a letra', (await guardado()).includes('Ensaio Reservado') && !(await guardado()).includes(SEGREDO), await guardado());
  await recarregar();
  let r = await resumo();
  conferir('catálogo e consulta voltam', r.nivel === 'metadados' && r.cifras === 1 && r.consultas.length === 1, r);
  await clicar('#apagar-dados');
  conferir('apagar remove só as chaves desta página', await ev(`localStorage.length===1 && localStorage.getItem('de-outra-pagina')==='fica'`));
  await criar();
  await marcado('tudo');
  const completo = JSON.parse(await guardado());
  conferir('salvar tudo inclui a letra', JSON.stringify(completo).includes(SEGREDO));
  await clicar('#exportar-tudo');
  await pausa(600);
  await clicar('#apagar-dados');
  r = await resumo();
  conferir('apagar limpa tela e navegador', r.nivel === 'memoria' && !r.cifras && !r.consultas.length && (await guardado()) === null, r);
  await importar('cifras.json');
  await marcado('tudo');
  const volta = JSON.parse(await guardado());
  conferir('restaurar a cópia devolve cifras e consultas iguais', JSON.stringify([volta.musicas, volta.consultas]) === JSON.stringify([completo.musicas, completo.consultas]), [volta.consultas, completo.consultas]);
  respostaDialogo = false;
  await marcado('memoria');
  conferir('recusar a confirmação mantém o que estava salvo', (await guardado()) !== null && (await resumo()).nivel === 'tudo');
  respostaDialogo = true;

  const primeira = { alvo, sessao };
  const segunda = await novaAba(1280);
  const sessao2 = sessao;
  sessao = primeira.sessao;
  await marcado('memoria');
  conferir('voltar para memória apaga o salvo e mantém a tela', (await guardado()) === null && (await resumo()).cifras === 1);
  sessao = sessao2;
  await pausa(300);
  await digitar('#termo', 'depois', true);
  conferir('outra aba para de gravar depois do apagamento', (await guardado()) === null && (await resumo()).nivel === 'memoria', await resumo());
  await fechar(segunda);
  sessao = primeira.sessao;

  console.log('\n== isolamento entre endereços');
  await marcado('tudo');
  await cdp('Page.navigate', { url: URL_APP + 'outra/pagina' });
  await pausa(500);
  conferir('risco confirmado: outra página do MESMO endereço lê o que foi salvo', (await guardado())?.includes(SEGREDO));
  await cdp('Page.navigate', { url: URL_OUTRA_ORIGEM });
  await pausa(700);
  conferir('endereço diferente (outra porta) não enxerga', await ev(`localStorage.length===0`) && (await resumo()).cifras === 0);
  await cdp('Page.navigate', { url: URL_APP });
  await pausa(700);
  await clicar('#apagar-dados');
  await fechar(alvo);

  const GH = 'https://exemplo-inventado.github.io';
  simulados.set(GH, { pasta: RAIZ });
  alvo = await novaAba(390, `localStorage.setItem('cifras-local:v1', JSON.stringify({nivel:'tudo',musicas:[{titulo:'Plantada',linhas:[]}],consultas:[]}))`, `${GH}/dupe-cifras/editor/`);
  conferir('github.io: salvar desligado e nada é lido', await ev(`[...document.querySelectorAll('[name=nivel]')].map(r=>r.disabled).join()==='false,true,true' && !document.querySelector('#lista li') && /desligado/.test(document.querySelector('#privacidade-nota').textContent)`));
  const antesGh = await guardado();
  await tocar('#nova');
  conferir('github.io: nada é gravado', (await guardado()) === antesGh);
  const t = await semTransbordo();
  conferir('aviso cabe em 390 px', t.sobra <= 0, t);
  await fechar(alvo);

  const DEDICADA = 'https://cifras.exemplo.invalid';
  const pacote = join(TMP, 'pacote');
  execFileSync(process.execPath, [join(RAIZ, 'pacote.mjs'), DEDICADA, pacote]);
  const csp = /Content-Security-Policy: (.*)/.exec(await readFile(join(pacote, 'public', '_headers'), 'utf8'))[1];
  simulados.set(DEDICADA, { pasta: join(pacote, 'public'), cabecalhos: [{ name: 'content-security-policy', value: csp }] });
  alvo = await novaAba(1280, undefined, `${DEDICADA}/`);
  await criar();
  await marcado('tudo');
  await recarregar();
  r = await resumo();
  conferir('pacote em endereço exclusivo salva e reabre', r.nivel === 'tudo' && r.cifras === 1, r);
  await fechar(alvo);
  let recusou = false;
  try { execFileSync(process.execPath, [join(RAIZ, 'pacote.mjs'), GH, join(TMP, 'nao')], { stdio: 'pipe' }); } catch { recusou = true; }
  conferir('pacote recusa github.io', recusou);

  console.log('\n== falhas de armazenamento');
  alvo = await novaAba(1280, `Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new DOMException('bloqueado', 'SecurityError') }`);
  await clicar('#nova');
  await digitar('#titulo', 'Sem gaveta');
  conferir('sem armazenamento: avisa, desliga a opção e continua editando', await ev(`/bloqueou/.test(document.querySelector('#alerta').textContent) && document.querySelector('[value=tudo]').disabled && document.querySelector('#lista').textContent.includes('Sem gaveta')`));
  await fechar(alvo);
  alvo = await novaAba(1280, `Storage.prototype.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError') }`);
  await clicar('#nova');
  await marcado('tudo');
  conferir('armazenamento cheio: erro legível e volta para memória', await ev(`/Não foi possível salvar/.test(document.querySelector('#alerta').textContent) && document.querySelector('[name=nivel]:checked').value==='memoria'`));
  await fechar(alvo);
  alvo = await novaAba(1280);
  await ev(`localStorage.setItem('cifras-local:v1','{quebrado')`);
  await recarregar();
  await clicar('#nova');
  conferir('salvo ilegível: avisa e não altera', (await guardado()) === '{quebrado' && await ev(`/ilegível/.test(document.querySelector('#alerta').textContent)`));
  await clicar('#apagar-dados');
  conferir('e pode ser descartado pela pessoa', (await guardado()) === null);
  await fechar(alvo);

  const externos = pedidos.filter(u => !u.startsWith(URL_APP) && !u.startsWith(URL_OUTRA_ORIGEM) && ![...simulados.keys()].some(o => u.startsWith(o)) && !u.startsWith('blob:') && !u.startsWith('data:') && u !== 'about:blank');
  conferir('nenhum pedido para fora', !externos.length, externos);
  conferir('nenhum erro no console', !erros.length, erros);
} finally {
  await cdp('Target.disposeBrowserContext', { browserContextId }, null);
  ws.close();
  servidor.close();
  outro.close();
  await rm(TMP, { recursive: true, force: true });
}
console.log(`\n${total - falhas}/${total} verificações passaram`);
process.exit(falhas ? 1 : 0);
