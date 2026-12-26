// Teste no navegador real, por DevTools Protocol, sem dependências.
// Uso: node editor/e2e.mjs  (precisa de um Chrome com depuração remota, na 9222 ou em CDP=, e de ffmpeg)
// Cada caso abre um contexto descartável: não lê nem grava no armazenamento do perfil.
// CASO=390 roda só os casos com esse texto no nome; LENTO=20 atrasa a CPU do Chrome;
// ESCONDIDA=1 esconde as abas do teste; PRAZO é o limite de cada caso em ms (90000).
import http from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TAXA } from './analise.js';
import { TRIADE, trecho, juntar, ruido, wav } from './sintese.js';
import { gerarMidias } from './midia-de-teste.mjs';
import { adicionar } from './biblioteca-cli.mjs';
import { iniciar } from './servidor.mjs';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const SITE = join(RAIZ, '..');
/** Caminho do site → arquivo. Só o catálogo, o estilo dele e a pasta do editor são servidos. */
const arquivoDe = caminho => {
  if (caminho === '' || caminho === 'index.html' || caminho === 'estilo.css') return join(SITE, caminho || 'index.html');
  const m = /^editor\/([\w.-]*)$/.exec(caminho);
  return m ? join(RAIZ, m[1] || 'index.html') : null;
};
const servidor = http.createServer(async (req, res) => {
  const nome = new URL(req.url, 'http://x').pathname.slice(1);
  if (nome.endsWith('outra/pagina')) return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><link rel="icon" href="data:,"><title>outra</title>');
  if (nome === 'favicon.ico') return res.writeHead(204).end();
  try {
    const corpo = await readFile(arquivoDe(nome));
    res.writeHead(200, { 'content-type': `${TIPOS[extname(nome) || '.html'] ?? 'text/plain'}; charset=utf-8` }).end(corpo);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
// SERVIDOR=http://127.0.0.1:8798/ usa um servidor já ligado, como o servidor.mjs (CASO=cifrador ou catálogo).
const URL_SITE = process.env.SERVIDOR ?? `http://127.0.0.1:${servidor.address().port}/`;
const URL_APP = `${URL_SITE}editor/`;
const outro = http.createServer(servidor.listeners('request')[0]);
await new Promise(r => outro.listen(0, '127.0.0.1', r));
const URL_OUTRA_ORIGEM = `http://127.0.0.1:${outro.address().port}/editor/`;
const simulados = new Map();  // https://... respondidos aqui dentro, sem rede
const locais = [];  // endereços do servidor.mjs ligado por um caso

const CDP = process.env.CDP ?? 'http://127.0.0.1:9222';
const { webSocketDebuggerUrl } = await (await fetch(`${CDP}/json/version`)).json();
const ws = new WebSocket(webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
const TMP = await mkdtemp(join(tmpdir(), 'cifras-e2e-'));  // só depois de conectar, para não sobrar pasta
let id = 0, sessao;
const esperando = new Map(), pedidos = [], erros = [];
let respostaDialogo = true;
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { const p = esperando.get(m.id); if (p) m.error ? p[1](new Error(m.error.message)) : p[0](m.result); return; }
  if (m.method === 'Fetch.requestPaused') responder(m.params, m.sessionId);
  if (m.method === 'Network.requestWillBeSent') pedidos.push(m.params.request.url);
  if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') erros.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
  if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: respostaDialogo }, m.sessionId).catch(erro => erros.push(erro.message));
};
// Todo comando tem limite próprio e nenhum passa do prazo do caso: nada fica pendurado.
let prazo = Infinity;
const cdp = (method, params = {}, s = sessao) => new Promise((ok, falha) => {
  const n = ++id;
  const acabar = (f, v) => { clearTimeout(relogio); esperando.delete(n); f(v); };
  const relogio = setTimeout(() => acabar(falha, new Error(`sem resposta a tempo: ${method}`)), Math.max(0, Math.min(20_000, prazo - Date.now())));
  esperando.set(n, [v => acabar(ok, v), e => acabar(falha, e)]);
  ws.send(JSON.stringify({ id: n, method, params, sessionId: s ?? undefined }));
});

async function responder({ requestId, request }, s) {
  const u = new URL(request.url), site = simulados.get(u.origin);
  if (u.protocol === 'http:' && u.pathname.includes('/editor/biblioteca/')) return;  // retido de propósito, para cancelar
  const nome = u.pathname.split('/').pop() || 'index.html';
  if (nome === 'favicon.ico') return cdp('Fetch.fulfillRequest', { requestId, responseCode: 204 }, s);
  let corpo = null;
  // site.base: o site inteiro atrás de um prefixo, como no GitHub Pages; sem base, uma pasta só.
  try { corpo = site.vazio ? Buffer.from('') : await readFile(site.base ? arquivoDe(u.pathname.replace(site.base, '')) : join(site.pasta, nome)); } catch {}
  await cdp('Fetch.fulfillRequest', {
    requestId, responseCode: corpo ? 200 : 404, body: (corpo ?? Buffer.from('')).toString('base64'),
    responseHeaders: [{ name: 'content-type', value: `${site?.vazio ? 'text/css' : TIPOS[extname(nome) || '.html'] ?? 'text/plain'}; charset=utf-8` }, ...(site?.cabecalhos ?? [])],
  }, s);
}

let browserContextId, falhas = 0, total = 0;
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
/** Espera a condição ficar verdadeira na página. Devolve false no limite: quem confere é o caso. */
const esperar = async (expr, ms = 15_000) => {
  const fim = Math.min(Date.now() + ms, prazo);
  do {
    // Durante a troca de página a avaliação pode falhar; tenta de novo até o limite.
    try { if (await ev(expr)) return true; } catch {}
    await pausa(25);
  } while (Date.now() < fim);
  return false;
};
const exigir = async (expr, oque) => { if (!await esperar(expr)) throw new Error(`não aconteceu: ${oque}`); };
/** Só segue depois que o evento real chegou à página (o toque vira clique depois do envio). */
const aguardando = async (evento, gesto, sel) => {
  await ev(`window.__chegou=false;${sel ? `document.querySelector(${JSON.stringify(sel)})` : 'window'}.addEventListener('${evento}',()=>{window.__chegou=true},{capture:true,once:true})`);
  // Rastro para diagnóstico: o que de fato chegou à página, em quem e quando.
  await ev(`(()=>{window.__rastro=[];const t0=performance.now();window.__anotar??=['touchstart','touchend','touchcancel','pointerdown','pointerup','pointercancel','click','contextmenu','scroll']
    .map(n=>addEventListener(n,e=>window.__rastro.length<30&&window.__rastro.push(n+':'+(e.target.id||e.target.nodeName||'')+'@'+Math.round(performance.now()-window.__t0)),{capture:true,passive:true}));window.__t0=t0})()`);
  await gesto();
  if (!await esperar('window.__chegou===true')) throw new Error(`não aconteceu: ${evento} ${sel ?? ''}; chegou: ${await ev('window.__rastro.join(" ")')}`);
};
const PRONTA = `document.readyState==='complete' && !window.__velha && !!document.querySelector('#privacidade-nota')?.textContent`;
const centro = async sel => {
  const alvo = `document.querySelector(${JSON.stringify(sel)})`;
  const ponto = `(()=>{const e=${alvo};if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.x+Math.min(r.width/2,12),y=r.y+r.height/2,t=document.elementFromPoint(x,y);return e===t||e.contains(t)?{x,y}:null})()`;
  if (!await esperar(`!!${ponto}`)) {
    const porCima = await ev(`(()=>{const e=${alvo};if(!e)return 'alvo ausente';const r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+Math.min(r.width/2,12),r.y+r.height/2);return JSON.stringify({alvo:[r.x,r.y,r.width,r.height].map(Math.round),porCima:t?t.outerHTML.slice(0,120):null,janela:[innerWidth,innerHeight]})})()`);
    throw new Error(`não dá para acertar ${sel}: ${porCima}`);
  }
  // A página pode ainda estar se ajeitando (rolagem restaurada, lista redesenhada): só vale o ponto que parou.
  let antes = await ev(ponto), depois;
  const fim = Math.min(Date.now() + 5000, prazo);
  do {
    await ev('new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 200); })');
    depois = antes;
    antes = await ev(ponto);
  } while (JSON.stringify(antes) !== JSON.stringify(depois) && Date.now() < fim);
  return antes;
};
const mouse = (type, p, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1, ...extra });
const clicar = async sel => { const p = await centro(sel); await aguardando('click', async () => { await mouse('mousePressed', p); await mouse('mouseReleased', p); }, sel); };
const toque = (type, p) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] });
const tocar = async sel => { const p = await centro(sel); await aguardando('click', async () => { await toque('touchStart', p); await toque('touchEnd', p); }, sel); };
const arrastar = async (de, para, comToque) => {
  await centro(de);
  const b = await centro(para);
  const a = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(de)}).getBoundingClientRect();return{x:r.x+8,y:r.y+r.height/2}})()`);
  const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  await aguardando('pointerup', async () => {
    // O dedo para antes de soltar. Arrasto solto em movimento vira deslizada com inércia, e o Chrome usa o toque
    // seguinte só para pará-la (visto no CI: touchend no botão, sem clique).
    if (comToque) { await toque('touchStart', a); await toque('touchMove', meio); await toque('touchMove', b); await pausa(150); await toque('touchMove', b); await toque('touchEnd', b); }
    else { await mouse('mousePressed', a); await mouse('mouseMoved', meio, { buttons: 1 }); await mouse('mouseMoved', b, { buttons: 1 }); await mouse('mouseReleased', b); }
  });
};
/** Link que troca de página: o evento some junto com ela, então a prova é a página de destino. */
const seguir = async (sel, condicao, oque, comToque) => {
  const p = await centro(sel);
  await ev('window.__velha=true');
  if (comToque) { await toque('touchStart', p); await toque('touchEnd', p); }
  else { await mouse('mousePressed', p); await mouse('mouseReleased', p); }
  await exigir(`!window.__velha && document.readyState==='complete' && ${condicao}`, oque);
};
const TECLAS = { ArrowLeft: 37, ArrowRight: 39, ArrowDown: 40, ArrowUp: 38, Delete: 46, Enter: 13 };
const tecla = async (key, modifiers = 0) => {
  const comum = { key, code: key, windowsVirtualKeyCode: TECLAS[key], modifiers, ...(key === 'Enter' ? { text: '\r' } : {}) };
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...comum });
  await aguardando('keyup', () => cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...comum }));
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

async function novaAba(largura, antes, url = URL_APP, pronta = PRONTA) {
  // focus: false — a janela do teste não vem para a frente nem recebe as teclas de quem está usando o computador.
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId, focus: false }, null);
  ({ sessionId: sessao } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  for (const d of ['Page', 'Runtime', 'Network', 'Log', 'DOM']) await cdp(`${d}.enable`);
  if (process.env.LENTO) await cdp('Emulation.setCPUThrottlingRate', { rate: Number(process.env.LENTO) });
  // O Chrome é dividido: coberta ou em segundo plano, a aba fica "hidden" e o toque nunca é entregue.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  // Regressão do caso acima: ESCONDIDA=1 põe outra aba deste contexto na frente.
  if (process.env.ESCONDIDA) await cdp('Target.createTarget', { url: 'about:blank', browserContextId, focus: false }, null);
  await cdp('Emulation.setDeviceMetricsOverride', { width: largura, height: 900, deviceScaleFactor: 1, mobile: largura < 600 });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: largura < 600 });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: largura < 600 ? 'dark' : 'light' }] });
  if (antes) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: antes });
  if (url.startsWith('https:')) await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  await navegar(url, pronta);
  return targetId;
}
const navegar = async (url, pronta = PRONTA) => {
  await ev('window.__velha=true');
  await cdp('Page.navigate', { url });
  await exigir(`location.href===${JSON.stringify(url)} && ${pronta}`, `carregar ${url}`);
};
const recarregar = async () => {
  await ev('window.__velha=true');
  await cdp('Page.reload');
  await exigir(PRONTA, 'recarregar');
};
const fechar = alvo => cdp('Target.closeTarget', { targetId: alvo }, null);
const irPara = async s => { sessao = s; };

let TMP_CASO;
/** O download real termina quando o arquivo aparece com o nome final. */
const chegaram = async nomes => {
  const fim = Math.min(Date.now() + 15_000, prazo);
  let achados;
  const cheio = async n => achados.includes(n) && (await stat(join(TMP_CASO, n)).catch(() => null))?.size > 0;
  do { achados = await readdir(TMP_CASO); if ((await Promise.all(nomes.map(cheio))).every(Boolean)) break; await pausa(50); } while (Date.now() < fim);
  return achados;
};
/** Entrega o arquivo ao campo real e espera a página terminar (mensagem de resultado ou de erro). */
const importar = async nome => {
  await ev(`(()=>{window.__importou=false;const fins={contagem:/^Importação:/,alerta:/Não deu para importar/};const o=new MutationObserver(ms=>{
    if(ms.some(m=>fins[m.target.id]?.test(m.target.textContent))){window.__importou=true;o.disconnect()}});
    for(const id in fins)o.observe(document.getElementById(id),{childList:true})})()`);
  const { root } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#importar' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [join(TMP_CASO, nome)] });
  await exigir('window.__importou===true', `importar ${nome}`);
};

/** Caso isolado: contexto, pasta de downloads e prazo próprios; uma falha não contamina o seguinte. */
async function caso(nome, corpo) {
  if (process.env.CASO && !nome.includes(process.env.CASO)) return;
  console.log(`\n== ${nome}`);
  const inicio = Date.now();
  prazo = inicio + Number(process.env.PRAZO ?? 90_000);
  respostaDialogo = true;
  sessao = undefined;
  TMP_CASO = await mkdtemp(join(TMP, 'caso-'));
  try {
    ({ browserContextId } = await cdp('Target.createBrowserContext', { disposeOnDetach: true }, null));
    await cdp('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: TMP_CASO }, null);
    await corpo();
  } catch (erro) {
    prazo = Date.now() + 5000;
    const estado = await ev(`document.visibilityState+', foco '+document.hasFocus()`).catch(() => 'página sem resposta');
    conferir(`${nome}: o caso chegou ao fim`, false, `${erro.message} (janela: ${estado})`);
  } finally {
    prazo = Infinity;
    if (browserContextId) await cdp('Target.disposeBrowserContext', { browserContextId }, null).catch(erro => conferir(`${nome}: fechar o contexto`, false, erro.message));
    browserContextId = undefined;
    console.log(`   (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
  }
}

const FIXTURES = join(TMP, 'midia');  // gerada agora e apagada no fim, junto com TMP
try {
  await mkdir(FIXTURES);
  await gerarMidias(FIXTURES);
  const ENTRADA = '<img src=x onerror=window.invadido=1>';
  for (const largura of [1280, 390]) await caso(`${largura} px`, async () => {
    const alvo = await novaAba(largura);
    await ev('localStorage.clear()');
    await recarregar();
    const apontar = largura < 600 ? tocar : clicar;

    conferir('endereço só desta página: sem senha', await ev(`document.querySelector('#cofre').hidden`));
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
    // O acorde que avança sobre a sílaba vizinha continua recebendo o gesto em toda a largura.
    const cobertos = await ev(`[...document.querySelectorAll('#folha .acorde')].filter(b=>{b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();
      return [r.x+2,r.x+r.width/2,r.right-2].some(x=>document.elementFromPoint(x,r.y+r.height/2)!==b)}).map(b=>b.textContent)`);
    conferir('nenhum acorde fica coberto', !cobertos.length, cobertos);
    await apontar(botaoAcorde('Am'));
    conferir('segundo toque tira a seleção', await ev(`!document.querySelector('#folha [aria-pressed=true]')`));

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

    for (const botao of ['#exportar-json', '#exportar-cho']) await apontar(botao);
    const baixados = await chegaram(['exercicio-de-janela.json', 'exercicio-de-janela.cho']);
    conferir('exporta JSON e ChordPro', baixados.includes('exercicio-de-janela.json') && baixados.includes('exercicio-de-janela.cho'), baixados);
    await importar('exercicio-de-janela.json');
    conferir('importar o JSON exportado não duplica', (await banco()).musicas.length === 1);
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
    await writeFile(join(TMP_CASO, 'ruim.json'), '{"linhas": ');
    await importar('ruim.json');
    conferir('arquivo quebrado dá erro legível', await ev(`/JSON válido/.test(document.querySelector('#alerta').textContent)`), await ev(`document.querySelector('#alerta').textContent`));
    // O histórico grava sozinho 1,5 s depois da digitação; o erro tem de continuar na tela.
    await digitar('#termo', 'exercicio');
    await importar('ruim.json');
    await exigir(`[...document.querySelectorAll('#consultas button')].some(b=>b.textContent==='exercicio')`, 'registrar a consulta');
    conferir('gravação do histórico não apaga o erro da importação', await ev(`!document.querySelector('#alerta').hidden && /JSON válido/.test(document.querySelector('#alerta').textContent)`));
    await digitar('#termo', '');

    await apontar('#lista button');
    if (process.env.CAPTURAS) {
      const foto = await cdp('Page.captureScreenshot', { captureBeyondViewport: true });
      await writeFile(join(process.env.CAPTURAS, `cifras-editor-${largura}.png`), Buffer.from(foto.data, 'base64'));
    }
    await fechar(alvo);
  });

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
  const marcado = v => clicar(`[name=nivel][value=${v}]`);

  await caso('privacidade e isolamento', async () => {
  const alvo = await novaAba(1280);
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
  await chegaram(['cifras.json']);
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
  await irPara(primeira.sessao);
  await marcado('memoria');
  conferir('voltar para memória apaga o salvo e mantém a tela', (await guardado()) === null && (await resumo()).cifras === 1);
  await irPara(sessao2);
  await esperar(`document.querySelector('[name=nivel]:checked').value==='memoria'`);
  await digitar('#termo', 'depois', true);
  conferir('outra aba para de gravar depois do apagamento', (await guardado()) === null && (await resumo()).nivel === 'memoria', await resumo());
  await fechar(segunda);
  await irPara(primeira.sessao);

  console.log('\n== isolamento entre endereços');
  await marcado('tudo');
  await navegar(URL_APP + 'outra/pagina', `document.readyState==='complete' && document.title==='outra'`);
  conferir('risco confirmado: outra página do MESMO endereço lê o que foi salvo', (await guardado())?.includes(SEGREDO));
  await navegar(URL_OUTRA_ORIGEM);
  conferir('endereço diferente (outra porta) não enxerga', await ev(`localStorage.length===0`) && (await resumo()).cifras === 0);
  await navegar(URL_APP);
  await clicar('#apagar-dados');
  await fechar(alvo);
  });

  const GH = 'https://exemplo-inventado.github.io';
  simulados.set(GH, { base: '/dupe-cifras/' });
  simulados.set('https://fonts.googleapis.com', { vazio: true });  // fontes do site, sem rede
  const PLANTADA = JSON.stringify({ nivel: 'tudo', musicas: [{ id: 'plantada', titulo: 'Plantada', linhas: [{ texto: 'verso inventado', acordes: [] }] }], consultas: [] });
  // Conta as leituras das chaves do catálogo e deixa um texto claro, como se outra página o tivesse escrito.
  const COFRE = 'cifras-local:v1:cofre', SENHA = 'senha inventada de teste';
  const ESPIAO = `const g=Storage.prototype.getItem;window.__leiturasAcervo=0;window.__ler=k=>g.call(localStorage,k);
    Storage.prototype.getItem=function(k){if(String(k).startsWith('cifras-local'))window.__leiturasAcervo++;return g.call(this,k)};
    if(!sessionStorage.getItem('plantado')){sessionStorage.setItem('plantado','1');localStorage.setItem('cifras-local:v1',${JSON.stringify(PLANTADA)})}`;
  const leituras = () => ev('__leiturasAcervo');
  const selado = () => ev(`__ler('${COFRE}')`);
  /** Espera a fila de gravação assentar: o envelope muda e depois para de mudar. */
  const gravado = async antes => {
    await exigir(`__ler('${COFRE}')!==${JSON.stringify(antes)}`, 'gravar o envelope cifrado');
    let atual = await selado(), anterior;
    do { anterior = atual; await pausa(300); atual = await selado(); } while (atual !== anterior);
    return atual;
  };
  const destravar = async (senha, repetir, apontar = clicar) => {
    await ev(`document.querySelector('#cofre-estado').textContent=''`);
    await digitar('#senha', senha);
    if (repetir !== undefined) await digitar('#senha2', repetir);
    await apontar('#destravar');
    await exigir(`(()=>{const t=document.querySelector('#cofre-estado').textContent;return !document.querySelector('#destravar').disabled&&!!t&&!t.endsWith('…')})()`, 'o cofre responder');
    return ev(`document.querySelector('#cofre-estado').textContent`);
  };
  /** Tudo o que está guardado no navegador, menos o texto claro plantado pelo próprio teste. */
  const guardadoTodo = () => ev(`(async()=>JSON.stringify({local:Object.keys(localStorage).sort(),sessao:Object.keys(sessionStorage),
    valores:Object.keys(localStorage).filter(k=>__ler(k)!==${JSON.stringify(PLANTADA)}).map(__ler),
    bancos:(await indexedDB.databases()).length,caches:(await caches.keys()).length}))()`);
  const semSegredo = (tudo, segredos) => segredos.every(t => !tudo.includes(t) && !tudo.includes(Buffer.from(t).toString('base64').replace(/=+$/, '')));
  const SEGREDOS = [SENHA, 'Ensaio Cifrado', 'verso reservado inventado', 'anotação reservada', 'exemplo.invalid', 'RIFF'];
  const semNaTela = () => ev(`!/verso reservado|anotação reservada|Ensaio Cifrado/.test(document.body.textContent+document.body.innerHTML+[...document.querySelectorAll('input,textarea')].map(e=>e.value).join()) && !document.querySelector('#lista li')`);

  await caso('github.io: catálogo cifrado', async () => {
    const alvo = await novaAba(390, ESPIAO, `${GH}/dupe-cifras/editor/`);
    conferir('github.io: nada é lido ao abrir e sem senha não há onde salvar', await leituras() === 0 && await ev(`!document.querySelector('#lista li') && !document.querySelector('#cofre').hidden && [...document.querySelectorAll('[name=nivel]')].map(r=>r.disabled).join()==='false,true,true'`), await leituras());
    await tocar('#nova');
    await digitar('#titulo', 'Ensaio Cifrado');
    await digitar('#termo', 'cifrado', true);
    conferir('github.io: nenhuma leitura durante o uso e nada gravado', await leituras() === 0 && await selado() === null && await ev(`__ler('cifras-local:v1')`) === PLANTADA, await leituras());
    await tocar('#guardar-catalogo');
    conferir('github.io: guardar sem senha leva ao campo da senha', await ev(`document.activeElement.id==='senha'`) && await selado() === null);

    const primeiro = await destravar('curta', undefined, tocar);
    const curta = await destravar('curta', 'curta', tocar);
    const diferente = await destravar(SENHA, 'outra senha qualquer', tocar);
    conferir('senha curta ou repetição diferente não criam nada', /Não há catálogo/.test(primeiro) && /pelo menos 10/.test(curta) && /não são iguais/.test(diferente) && await selado() === null, [primeiro, curta, diferente]);
    const criado = await destravar(SENHA, SENHA, tocar);
    let envelope = await gravado(null);
    conferir('cofre criado com a senha', /criado/.test(criado) && JSON.parse(envelope).formato === 'cifras-cofre' && await ev(`document.querySelector('#senha').value===''`), criado);
    await digitar('#texto', '[C]verso reservado inventado');
    await tocar('#aplicar');
    await digitar('#notas', 'anotação reservada');
    await digitar('#link', 'https://video.exemplo.invalid/reservado');
    envelope = await gravado(envelope);
    const tudo = await guardadoTodo(), t0 = JSON.parse(tudo);
    conferir('guardado só cifrado: sem letra, título, anotação, link, senha ou áudio', semSegredo(tudo, SEGREDOS) && t0.local.join() === `cifras-local:v1,${COFRE}` && t0.sessao.join() === 'plantado' && !t0.bancos && !t0.caches, tudo.slice(0, 300));
    conferir('texto claro escrito por outra página é ignorado', await ev(`!document.querySelector('#lista').textContent.includes('Plantada')`));
    const t = await semTransbordo();
    conferir('cofre cabe em 390 px', t.sobra <= 0, t);

    await recarregar();
    conferir('recarregar tranca: nada lido e nada na tela', await leituras() === 0 && await semNaTela(), await leituras());
    const errada = await destravar('senha errada de teste', undefined, tocar);
    conferir('senha errada não abre nem sobrescreve', /Senha errada/.test(errada) && await selado() === envelope && await semNaTela(), errada);
    await destravar(SENHA, undefined, tocar);
    conferir('senha certa reabre a cifra', await ev(`document.querySelector('#titulo').value==='Ensaio Cifrado' && document.querySelector('#folha').textContent.includes('verso reservado inventado') && document.querySelector('#folha .acorde').textContent==='C'`));
    await digitar('#titulo', 'Ensaio Cifrado Revisado');
    envelope = await gravado(envelope);
    await recarregar();
    await destravar(SENHA, undefined, tocar);
    conferir('a edição volta depois de recarregar', await ev(`document.querySelector('#titulo').value==='Ensaio Cifrado Revisado' && document.querySelectorAll('#lista li').length===1`));
    await tocar('#trancar');
    await exigir(`!document.querySelector('#lista li')`, 'trancar');
    conferir('trancar tira da tela letra, anotações e lista', await semNaTela() && await selado() === envelope);

    const e = JSON.parse(envelope);
    const adulterado = JSON.stringify({ ...e, dados: (e.dados[0] === 'A' ? 'B' : 'A') + e.dados.slice(1) });
    await ev(`localStorage.setItem('${COFRE}', ${JSON.stringify(adulterado)})`);
    const recusa = await destravar(SENHA, undefined, tocar);
    conferir('envelope adulterado é recusado e não é sobrescrito', /alterado/.test(recusa) && await selado() === adulterado && await semNaTela(), recusa);
    await tocar('#apagar-dados');
    conferir('apagar meus dados remove o cofre mesmo trancado', await selado() === null);
    await fechar(alvo);
  });

  await caso('github.io: catálogo do site', async () => {
    const alvo = await novaAba(1280, ESPIAO, `${GH}/dupe-cifras/editor/`);
    await clicar('#nova');
    await digitar('#titulo', 'Ensaio Cifrado do Site');
    await digitar('#texto', '[C]verso reservado inventado');
    await clicar('#aplicar');
    await clicar('#guardar-catalogo');
    await destravar(SENHA);
    await destravar(SENHA, SENHA);
    let envelope = await gravado(null);
    const noCatalogo = `!!document.querySelector('#meu-cofre') && !!document.querySelector('#meu-estado')`;
    const abrirLista = async senha => {
      await ev(`document.querySelector('#meu-estado').textContent=''`);
      await digitar('#meu-senha', senha);
      await clicar('#meu-catalogo');
      await exigir(`(()=>{const t=document.querySelector('#meu-estado').textContent;return !!t&&!t.endsWith('…')})()`, 'o catálogo responder');
      return ev(`document.querySelector('#meu-estado').textContent`);
    };
    await seguir('#no-catalogo a', noCatalogo, 'ir ao catálogo');
    conferir('catálogo em github.io: nada lido sozinho e nenhuma entrada', await leituras() === 0 && await ev(`!document.querySelector('li[data-pessoal]') && document.querySelectorAll('main ol li').length===150 && !document.querySelector('#meu-cofre').hidden`), await leituras());
    const errada = await abrirLista('senha errada de teste');
    conferir('catálogo: senha errada não mostra nada', /Senha errada/.test(errada) && await ev(`!document.querySelector('li[data-pessoal]')`) && await selado() === envelope, errada);
    await abrirLista(SENHA);
    conferir('catálogo: com a senha, a cifra entra na lista', await ev(`document.querySelectorAll('li[data-pessoal]').length===1 && /Ensaio Cifrado do Site/.test(document.querySelector('li[data-pessoal]').textContent) && document.querySelector('#meu-senha').value===''`));
    await digitar('main input[type=search]', 'cifrado do site');
    await ev(`document.querySelector('main input[type=search]').dispatchEvent(new Event('input'))`);
    conferir('catálogo: a busca do site acha a cifra protegida', await ev(`[...document.querySelectorAll('main ol li')].filter(l=>!l.hidden).length===1 && !document.querySelector('li[data-pessoal]').hidden`));
    await seguir('li[data-pessoal] a', `location.hash.startsWith('#m=') && ${PRONTA}`, 'abrir pelo catálogo');
    conferir('editor pede a senha de novo: a chave não passa de uma página a outra', await leituras() === 0 && await ev(`document.querySelector('#editor').hidden && /Digite a senha para abrir/.test(document.querySelector('#cofre-estado').textContent)`));
    await destravar(SENHA);
    conferir('depois da senha, abre a cifra escolhida', await ev(`!document.querySelector('#editor').hidden && document.querySelector('#titulo').value==='Ensaio Cifrado do Site'`));
    await clicar('#conferir-tudo');
    envelope = await gravado(envelope);
    await seguir('#voltar', noCatalogo, 'voltar ao catálogo');
    await abrirLista(SENHA);
    conferir('catálogo mostra a revisão, sem duplicar', await ev(`document.querySelectorAll('li[data-pessoal]').length===1 && document.querySelector('li[data-pessoal] em').textContent==='conferida'`));
    await clicar('#meu-ocultar');
    conferir('ocultar tira as minhas cifras da lista', await ev(`!document.querySelector('li[data-pessoal]') && !document.querySelector('#meu-cofre').hidden`));
    const tudo = await guardadoTodo();
    conferir('catálogo: nada legível nem senha guardada', semSegredo(tudo, SEGREDOS), tudo.slice(0, 300));
    await fechar(alvo);
  });

  const DEDICADA = 'https://cifras.exemplo.invalid';
  const pacote = join(TMP, 'pacote');
  execFileSync(process.execPath, [join(RAIZ, 'pacote.mjs'), DEDICADA, pacote]);
  const csp = /Content-Security-Policy: (.*)/.exec(await readFile(join(pacote, 'public', '_headers'), 'utf8'))[1];
  simulados.set(DEDICADA, { pasta: join(pacote, 'public'), cabecalhos: [{ name: 'content-security-policy', value: csp }] });
  await caso('pacote em endereço exclusivo', async () => {
  const alvo = await novaAba(1280, undefined, `${DEDICADA}/`);
  await criar();
  await marcado('tudo');
  await recarregar();
  const r = await resumo();
  conferir('pacote em endereço exclusivo salva e reabre', r.nivel === 'tudo' && r.cifras === 1, r);
  conferir('pacote não leva link para um catálogo que não vai junto', await ev(`!document.querySelector('a[href="../index.html"]')`));
  // A política de segurança publicada tem de deixar o cifrador funcionar.
  const { root } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#c-arquivo' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [join(FIXTURES, 'acordes.mp3')] });
  await clicar('#c-gerar');
  await exigir(`/Rascunho pronto|falhou|não /i.test(document.querySelector('#c-estado').textContent)`, 'o cifrador responder no pacote');
  conferir('pacote com a política publicada gera o rascunho', await ev(`/^Rascunho pronto: 4/.test(document.querySelector('#c-estado').textContent)`), await ev(`document.querySelector('#c-estado').textContent`));
  await fechar(alvo);
  let recusou = false;
  try { execFileSync(process.execPath, [join(RAIZ, 'pacote.mjs'), GH, join(TMP, 'nao')], { stdio: 'pipe' }); } catch { recusou = true; }
  conferir('pacote recusa github.io', recusou);
  });

  /* ---------- cifrador: do arquivo da pessoa ao rascunho salvo ---------- */
  // Conta o que precisa ser solto depois da análise: endereços temporários e workers.
  const CONTADORES = `window.__n={url:0,urlSolta:0,worker:0,workerFim:0};
    const c=URL.createObjectURL.bind(URL),r=URL.revokeObjectURL.bind(URL);
    URL.createObjectURL=o=>{__n.url++;return c(o)};URL.revokeObjectURL=u=>{__n.urlSolta++;r(u)};
    window.Worker=class extends Worker{constructor(...a){super(...a);__n.worker++}terminate(){__n.workerFim++;super.terminate()}};`;
  const escolher = async caminho => {
    const { root } = await cdp('DOM.getDocument');
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#c-arquivo' });
    await cdp('DOM.setFileInputFiles', { nodeId, files: [caminho] });
  };
  const estado = () => ev(`document.querySelector('#c-estado').textContent`);
  const terminou = () => exigir(`!document.querySelector('#c-gerar').disabled && !/…$/.test(document.querySelector('#c-estado').textContent) && !!document.querySelector('#c-estado').textContent`, 'a análise terminar');
  const gerar = async (caminho, apontar = clicar) => {
    await ev(`document.querySelector('#c-estado').textContent=''`);
    if (caminho) await escolher(caminho);
    await apontar('#c-gerar');
    await terminou();
    return estado();
  };
  const naFolha = () => ev(`[...document.querySelectorAll('#folha .acorde')].map(b=>b.textContent).join(' ')`);
  const solto = () => ev(`({...__n, arquivos: document.querySelector('#c-arquivo').files.length})`);
  const sequencia = ['C', 'G', 'Am', 'F'];
  const gravarWav = async (nome, amostras, taxa = TAXA) => { const c = join(TMP_CASO, nome); await writeFile(c, wav(amostras, taxa)); return c; };

  for (const largura of [1280, 390]) await caso(`cifrador ${largura} px`, async () => {
    const alvo = await novaAba(largura, CONTADORES);
    const apontar = largura < 600 ? tocar : clicar;
    await apontar('[name=nivel][value=tudo]');
    const arquivo = await gravarWav('ensaio-sintetico.wav', juntar(...sequencia.map(n => trecho(TRIADE[n], 2, TAXA))));
    const antesDoArquivo = pedidos.length;
    await digitar('#c-titulo', 'Ensaio de Quatro Acordes');
    await digitar('#c-link', 'https://video.exemplo.invalid/ver?id=abc123');
    const dito = await gerar(arquivo, apontar);
    conferir('cifrador: rascunho pronto com os quatro acordes na ordem', /^Rascunho pronto: 4 acordes/.test(dito) && await naFolha() === 'C G Am F', [dito, await naFolha()]);
    let m = await aberta();
    conferir('cifrador: tempos próximos do real e nada conferido', m.estimativas.every((e, i) => Math.abs(e.t - 2 * i) < 0.4 && !e.usada) && m.linhas[0].acordes.every(c => !c.conferida && c.t !== undefined), m.estimativas);
    conferir('cifrador: link guardado como referência, sem pedido a ele', m.link === 'https://video.exemplo.invalid/ver?id=abc123' && !pedidos.slice(antesDoArquivo).some(u => u.includes('video.exemplo')) && await ev(`document.querySelector('#abrir-link').href.includes('video.exemplo.invalid') && !document.querySelector('#abrir-link').hidden`), pedidos.slice(antesDoArquivo));
    conferir('link leva ao rascunho', await ev(`!document.querySelector('#c-ver').hidden && /0:02/.test(document.querySelector('#estimativas').textContent)`), await ev(`document.querySelector('#estimativas').textContent`));
    let n = await solto();
    conferir('cifrador: endereço temporário, worker e arquivo soltos ao terminar', n.url === 1 && n.urlSolta === 1 && n.worker === 1 && n.workerFim === 1 && n.arquivos === 0, n);

    await digitar('#letra', 'A janela amarela abriu cedo\nO guarda-chuva dorme quieto');
    await apontar('#usar-letra');
    conferir('letra da pessoa entra sem acordes e o primeiro do rascunho fica pronto', await naFolha() === '' && await ev(`document.querySelector('#acorde').value==='C' && /Próximo do rascunho: C/.test(document.querySelector('#dica').textContent)`));
    for (const [verso, pos] of [[1, 2], [1, 8], [2, 2], [2, 8]]) {
      const primeira = await ev(`[...document.querySelectorAll('#folha .verso:nth-child(${verso}) .silaba')].map(s=>Number(s.dataset.pos)).find(p=>p>=${pos})`);
      await apontar(silaba(verso, primeira));
    }
    m = await aberta();
    conferir('cada toque na sílaba pousa o próximo acorde, com o tempo', await naFolha() === 'C G Am F' && m.estimativas.every(e => e.usada) && m.linhas.flatMap(l => l.acordes).map(c => c.t).every((t, i) => t === m.estimativas[i].t), [await naFolha(), m.linhas]);
    conferir('acordes do rascunho alinhados às sílabas', !(await desalinhados()).length, await desalinhados());
    await apontar('#subir');
    conferir('transpor leva junto o rascunho', (await aberta()).estimativas.map(e => e.acorde).join(' ') === 'C# G# A#m F#' && await naFolha() === 'C# G# A#m F#');
    await apontar('#desfazer');
    conferir('desfazer volta cifra e rascunho', (await aberta()).estimativas.map(e => e.acorde).join(' ') === 'C G Am F' && await naFolha() === 'C G Am F');
    await digitar('#notas', 'batida inventada: baixo, cima, cima');
    const antes = await aberta();
    const t = await semTransbordo();
    conferir(`rascunho sem transbordo em ${largura} px`, t.sobra <= 0 && t.fora === 0, t);
    if (process.env.CAPTURAS) {
      const foto = await cdp('Page.captureScreenshot', { captureBeyondViewport: true });
      await writeFile(join(process.env.CAPTURAS, `cifrador-${largura}.png`), Buffer.from(foto.data, 'base64'));
    }

    await recarregar();
    conferir('salvo: recarregar mantém cifra, tempos, link e anotações', JSON.stringify(await aberta()) === JSON.stringify(antes));
    for (const termo of ['quatro acordes', 'abc123', 'batida inventada', 'guarda chuva']) {
      await digitar('#termo', termo);
      conferir(`busca por "${termo}" acha a cifra`, await ev(`document.querySelectorAll('#lista li').length===1`));
    }
    await digitar('#termo', '');
    await apontar('#nova');
    await apontar('#lista button:not([aria-current])' );
    await exigir(`document.querySelector('#titulo').value==='Ensaio de Quatro Acordes' || document.querySelector('#titulo').value===''`, 'abrir pela lista');
    await ev(`[...document.querySelectorAll('#lista button')].find(b=>b.textContent.startsWith('Ensaio')).click()`);
    conferir('reabrir pela lista traz a cifra', await naFolha() === 'C G Am F');
    await apontar('#exportar-json');
    await chegaram(['ensaio-de-quatro-acordes.json']);
    const exportado = await readFile(join(TMP_CASO, 'ensaio-de-quatro-acordes.json'), 'utf8');
    const volta = JSON.parse(exportado).musicas[0];
    conferir('JSON leva cifra, tempos, link e anotações', JSON.stringify([volta.linhas, volta.estimativas, volta.link, volta.notas]) === JSON.stringify([antes.linhas, antes.estimativas, antes.link, antes.notas]));
    const guardados = await ev(`(async()=>({local:Object.keys(localStorage),tamanho:JSON.stringify(localStorage).length,sessao:sessionStorage.length,bancos:(await indexedDB.databases()).length,caches:(await caches.keys()).length,sw:(await navigator.serviceWorker.getRegistrations()).length,midia:/RIFF|data:|blob:|base64/i.test(JSON.stringify(localStorage))}))()`);
    conferir('nenhum áudio persistido: só o texto da cifra no navegador', guardados.local.join() === 'cifras-local:v1' && guardados.tamanho < 20_000 && !guardados.sessao && !guardados.bancos && !guardados.caches && !guardados.sw && !guardados.midia && exportado.length < 20_000, guardados);

    await apontar('#apagar-dados');
    for (const nome of ['acordes.mp3', 'acordes.mp4']) {
      const dito2 = await gerar(join(FIXTURES, nome), apontar);
      conferir(`${nome.endsWith('mp4') ? 'vídeo MP4' : 'MP3'}: mesmos quatro acordes`, await naFolha() === 'C G Am F', [dito2, await naFolha()]);
      await apontar('#excluir');
    }
    conferir('sem escolher salvar, a cifra fica só na aba', (await guardado()) === null);
    await fechar(alvo);
  });

  await caso('cifrador: erros, silêncio e cancelamento', async () => {
    const alvo = await novaAba(1280, CONTADORES);
    await marcado('tudo');
    const nada = async () => (await ev(`document.querySelectorAll('#lista li').length`)) === 0;
    conferir('sem arquivo nem link: pede o arquivo', /Escolha um arquivo/.test(await gerar()) && await nada());
    await digitar('#c-link', 'https://video.exemplo.invalid/ver?id=abc123');
    const semArquivo = await gerar();
    conferir('só o link: explica que não baixa e pede o arquivo', /não baixa o áudio do link/.test(semArquivo) && await nada(), semArquivo);
    await digitar('#c-link', 'javascript:alert(1)');
    conferir('link que não é http é recusado', /http:\/\//.test(await gerar()) && await nada());
    await digitar('#c-link', '');
    const erro = async (nome, caminho, esperado) => {
      const dito = await gerar(caminho);
      conferir(nome, esperado.test(dito) && await nada() && (await solto()).arquivos === 0, dito);
    };
    await erro('silêncio é avisado', await gravarWav('mudo.wav', new Float32Array(TAXA * 3)), /só tem silêncio/);
    await erro('ruído não vira acorde', await gravarWav('ruido.wav', ruido(3, TAXA)), /Não reconheci/);
    await writeFile(join(TMP_CASO, 'falso.mp3'), 'isto é texto, não áudio');
    await erro('arquivo que não é mídia', join(TMP_CASO, 'falso.mp3'), /não conseguiu ler o áudio/);
    await writeFile(join(TMP_CASO, 'vazio.wav'), '');
    await erro('arquivo vazio', join(TMP_CASO, 'vazio.wav'), /está vazio/);
    await erro('vídeo sem faixa de som', join(FIXTURES, 'sem-som.mp4'), /não conseguiu ler o áudio/);
    await erro('mais de 15 minutos', await gravarWav('longo.wav', new Float32Array(3000 * 16 * 60), 3000), /mais de 15 minutos/);

    const longo = await gravarWav('cinco-minutos.wav', juntar(...Array.from({ length: 150 }, (_, i) => trecho(TRIADE[sequencia[i % 4]], 2, TAXA))));
    await escolher(longo);
    await ev(`document.querySelector('#cifrador').requestSubmit(); document.querySelector('#c-cancelar').click()`);
    await terminou();
    conferir('cancelar logo no começo', /Cancelado/.test(await estado()) && await nada() && (await solto()).arquivos === 0, await estado());
    const antesW = (await solto()).worker;
    await escolher(longo);
    await ev(`(()=>{const e=document.querySelector('#c-estado');const o=new MutationObserver(()=>{if(/^Analisando/.test(e.textContent)){o.disconnect();document.querySelector('#c-cancelar').click()}});o.observe(e,{childList:true});document.querySelector('#cifrador').requestSubmit()})()`);
    await terminou();
    let n = await solto();
    conferir('cancelar durante a análise encerra o worker e não cria cifra', /Cancelado/.test(await estado()) && n.worker === antesW + 1 && n.workerFim === n.worker && n.url === n.urlSolta && n.arquivos === 0 && await nada(), [await estado(), n]);
    await ev(`(()=>{const s=window.setTimeout;window.setTimeout=(f,ms,...a)=>s(f,ms===300000?0:ms,...a)})()`);
    await erro('tempo limite interrompe com aviso', longo, /tempo limite/);
    n = await solto();
    conferir('nada ficou preso depois dos erros', n.worker === n.workerFim && n.url === n.urlSolta, n);
    conferir('nenhum erro deixou cifra salva', (await banco()).musicas.length === 0, await guardado());
    await fechar(alvo);
  });

  const PUBLICAS = (await readFile(join(SITE, 'index.html'), 'utf8')).match(/<li>/g).length;
  for (const largura of [1280, 390]) await caso(`catálogo ${largura} px`, async () => {
    const alvo = await novaAba(largura);
    const apontar = largura < 600 ? tocar : clicar;
    await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
    const publicas = () => ev(`[...document.querySelectorAll('main ol li:not([data-pessoal])')].map(l=>l.innerHTML).join('')`);
    const visiveis = () => ev(`[...document.querySelectorAll('main ol li')].filter(l=>!l.hidden).map(l=>l.querySelector('strong').textContent)`);
    await navegar(URL_SITE, `document.readyState==='complete' && !!document.querySelector('#meu-estado')`);
    const intactas = await publicas();
    conferir('catálogo sem cifras minhas: só as públicas', await ev(`document.querySelectorAll('main ol li').length===${PUBLICAS} && !document.querySelector('li[data-pessoal]')`));
    const noCifrador = `location.pathname.endsWith('/editor/index.html') && ${PRONTA}`, noCatalogo = `!!document.querySelector('li[data-pessoal]')`;
    await seguir('a[href="editor/index.html"]', noCifrador, 'ir do catálogo ao cifrador', largura < 600);

    await digitar('#c-titulo', 'Ensaio do Catálogo');
    await digitar('#c-link', 'https://youtu.be/abc123');
    await gerar(join(FIXTURES, 'acordes.mp3'), apontar);
    conferir('antes de guardar, o catálogo não recebe nada', (await guardado()) === null);
    await apontar('#guardar-catalogo');
    conferir('guardar no catálogo: estado de revisão visível', await ev(`/a conferir/.test(document.querySelector('#no-catalogo').textContent) && !document.querySelector('#no-catalogo').hidden`));
    const id = (await aberta()).id;
    await seguir('#no-catalogo a', noCatalogo, 'a entrada aparecer no catálogo', largura < 600);
    const entrada = await ev(`document.querySelector('li[data-pessoal]').textContent`);
    conferir('a cifra gerada está na lista do catálogo, com título e revisão', /Ensaio do Catálogo/.test(entrada) && /sua cifra/.test(entrada) && /a conferir/.test(entrada), entrada);
    conferir('as públicas continuam iguais', await publicas() === intactas && await ev(`document.querySelectorAll('main ol li').length===${PUBLICAS + 1}`));
    await digitar('main input[type=search]', 'ensaio do catalogo');
    await ev(`document.querySelector('main input[type=search]').dispatchEvent(new Event('input'))`);
    conferir('a busca do site acha a minha cifra', JSON.stringify(await visiveis()) === '["Ensaio do Catálogo"]', await visiveis());
    await digitar('main input[type=search]', 'pedro bala');
    conferir('a busca do site continua achando as públicas', (await visiveis()).length > 0 && !(await visiveis()).includes('Ensaio do Catálogo'), await visiveis());
    await digitar('main input[type=search]', '');
    const sobra = await ev(`document.documentElement.scrollWidth-document.documentElement.clientWidth`);
    conferir(`catálogo sem transbordo em ${largura} px`, sobra <= 0, sobra);
    if (process.env.CAPTURAS) {
      const foto = await cdp('Page.captureScreenshot');
      await writeFile(join(process.env.CAPTURAS, `catalogo-${largura}.png`), Buffer.from(foto.data, 'base64'));
    }

    await seguir('li[data-pessoal] a', `location.hash===${JSON.stringify('#m=' + id)} && ${PRONTA} && document.querySelector('#titulo').value==='Ensaio do Catálogo'`, 'abrir a edição pela entrada', largura < 600);
    conferir('a entrada abre a edição da mesma cifra', (await aberta()).id === id && await naFolha() === 'C G Am F');
    await apontar('#conferir-tudo');
    await seguir('#voltar', noCatalogo, 'voltar ao catálogo', largura < 600);
    conferir('voltar ao catálogo mostra a revisão feita, sem duplicar', await ev(`document.querySelectorAll('li[data-pessoal]').length===1 && document.querySelector('li[data-pessoal] em').textContent==='conferida'`));

    await seguir('a[href="editor/index.html"]', noCifrador, 'ir ao cifrador de novo', largura < 600);
    await digitar('#c-link', 'https://www.youtube.com/watch?v=abc123');
    respostaDialogo = false;
    const dito = await gerar(join(FIXTURES, 'acordes.mp3'), apontar);
    respostaDialogo = true;
    const depois = (await banco()).musicas;
    conferir('mesmo link não cria segunda entrada nem mexe na revisada', depois.length === 1 && depois[0].id === id && depois[0].linhas[0].acordes.every(c => c.conferida) && /já está no catálogo/.test(dito), [dito, depois]);
    await fechar(alvo);
  });

  // Pelo servidor de verdade (servidor.mjs), com uma biblioteca temporária: nunca a do dono.
  await caso('cifrador: biblioteca própria por link', async () => {
    const pasta = join(TMP_CASO, 'biblioteca');
    const item = await adicionar(pasta, join(FIXTURES, 'acordes.mp3'), 'Ensaio da Biblioteca');
    const original = await readFile(join(FIXTURES, 'acordes.mp3'));
    const local = await iniciar({ raiz: SITE, pasta, porta: 0 });
    try {
      const base = `http://127.0.0.1:${local.address().port}/`, pagina = `${base}editor/`;
      locais.push(base);
      const link = `${pagina}biblioteca/${item.arquivo}`;
      const alvo = await novaAba(390, CONTADORES);
      await navegar(pagina);
      await marcado('tudo');
      pedidos.length = 0;
      const buscas = () => pedidos.filter(p => p.includes('/biblioteca/')).map(p => p.split('/biblioteca/')[1]);
      const nada = async () => (await ev(`document.querySelectorAll('#lista li').length`)) === 0;
      conferir('abrir a página não consulta a biblioteca', buscas().length === 0, buscas());

      await digitar('#c-link', 'https://youtu.be/abc123');
      conferir('link de fora, sem arquivo: erro claro e nenhuma busca', /não é da sua biblioteca/.test(await gerar(null, tocar)) && await nada() && buscas().length === 0);
      await digitar('#c-link', `${pagina}biblioteca/../app.js`);
      conferir('caminho que sai da pasta não é buscado', /não é da sua biblioteca/.test(await gerar(null, tocar)) && await nada() && buscas().length === 0);
      await digitar('#c-link', `${pagina}biblioteca/${'0'.repeat(16)}.mp3`);
      const fora = await gerar(null, tocar);
      conferir('link fora da lista: só a lista é lida', /não está na lista/.test(fora) && await nada() && buscas().join() === 'manifesto.json', [fora, buscas()]);

      await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/editor/biblioteca/*.mp3' }] });
      await digitar('#c-link', link);
      await ev(`document.querySelector('#c-estado').textContent=''`);
      await tocar('#c-gerar');
      await exigir(`!document.querySelector('#c-cancelar').hidden && /biblioteca/.test(document.querySelector('#c-estado').textContent)`, 'a busca começar');
      await tocar('#c-cancelar');
      await terminou();
      conferir('cancelar durante a busca não cria nada', /Cancelado/.test(await estado()) && await nada(), await estado());
      await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });  // solta a biblioteca; fontes do site sem rede

      pedidos.length = 0;
      await digitar('#c-link', link);
      const pronto = await gerar(null, tocar);
      conferir('o link da biblioteca vira rascunho sem escolher arquivo', /Rascunho pronto/.test(pronto) && await naFolha() === 'C G Am F', [pronto, await naFolha()]);
      conferir('buscou só a lista e o arquivo', buscas().join() === `manifesto.json,${item.arquivo}`, buscas());
      const cifra = (await banco()).musicas[0];
      conferir('entra no catálogo com o título e o link da biblioteca', cifra.titulo === 'Ensaio da Biblioteca' && cifra.link === link, cifra);
      const sobrou = await ev(`(async()=>({ local: JSON.stringify({...localStorage}), sessao: sessionStorage.length, caches: (await caches.keys()).length, bancos: (await indexedDB.databases()).length }))()`);
      conferir('nenhum áudio fica no navegador', sobrou.local.length < 20_000 && !sobrou.local.includes('RIFF') && !sobrou.local.includes('ID3') && !sobrou.sessao && !sobrou.caches && !sobrou.bancos, { ...sobrou, local: sobrou.local.length });
      conferir('o original continua igual', original.equals(await readFile(join(FIXTURES, 'acordes.mp3'))));

      await navegar(base, `!!document.querySelector('li[data-pessoal]')`);
      await seguir('li[data-pessoal] a', `location.hash===${JSON.stringify('#m=' + cifra.id)} && ${PRONTA} && document.querySelector('#titulo').value==='Ensaio da Biblioteca'`, 'reabrir pela entrada do catálogo', true);
      conferir('a cifra salva reabre pelo catálogo, com os acordes', await naFolha() === 'C G Am F', await naFolha());

      await digitar('#c-link', link.replace('127.0.0.1', 'localhost'));
      conferir('o mesmo arquivo por localhost não é aceito nesta origem', /não é da sua biblioteca/.test(await gerar(null, tocar)) && (await banco()).musicas.length === 1);
      respostaDialogo = false;
      await digitar('#c-link', link);
      const repetido = await gerar(null, tocar);
      respostaDialogo = true;
      conferir('o mesmo link não duplica a cifra', /já está no catálogo/.test(repetido) && (await banco()).musicas.length === 1, repetido);

      // O navegador de verdade, vindo de outra origem, não passa pelo servidor.
      const antes = erros.length;
      await navegar(`${URL_OUTRA_ORIGEM}outra/pagina`, `document.title==='outra'`);
      await ev(`location.href=${JSON.stringify(`${pagina}biblioteca/manifesto.json`)}`);
      await exigir(`document.body?.textContent==='Recusado.'`, 'a recusa a quem vem de outra origem');
      conferir('pedido vindo de outra origem é recusado', true);
      erros.splice(antes);  // o 403 esperado aparece no console
      await fechar(alvo);
    } finally {
      local.closeAllConnections();
      local.close();
    }
  });

  for (const largura of [1280, 390]) await caso(`recuperação ${largura} px`, async () => {
    const pasta = join(TMP_CASO, 'biblioteca');
    const item = await adicionar(pasta, join(FIXTURES, 'acordes.mp3'), 'Ensaio sem Servidor');
    let local = await iniciar({ raiz: SITE, pasta, porta: 0 });
    const { port: porta } = local.address();
    const desligar = () => new Promise(r => { local.closeAllConnections(); local.close(() => r()); });
    const apontar = largura < 600 ? tocar : clicar;
    try {
      const pagina = `http://127.0.0.1:${porta}/editor/`;
      locais.push(`http://127.0.0.1:${porta}/`);
      const alvo = await novaAba(largura, CONTADORES);
      await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
      await navegar(pagina);
      await marcado('tudo');
      await digitar('#c-link', `${pagina}biblioteca/${item.arquivo}`);
      await gerar(null, apontar);
      await digitar('#letra', 'A janela amarela abriu cedo\nO guarda-chuva dorme quieto');
      await apontar('#usar-letra');
      for (const [verso, pos] of [[1, 2], [1, 8], [2, 2], [2, 8]]) {
        const primeira = await ev(`[...document.querySelectorAll('#folha .verso:nth-child(${verso}) .silaba')].map(s=>Number(s.dataset.pos)).find(p=>p>=${pos})`);
        await apontar(silaba(verso, primeira));
      }
      const posto = JSON.stringify((await aberta()).linhas);
      if (process.env.CAPTURAS) {
        const foto = await cdp('Page.captureScreenshot', { captureBeyondViewport: true });
        await writeFile(join(process.env.CAPTURAS, `recuperacao-${largura}.png`), Buffer.from(foto.data, 'base64'));
      }
      conferir('acordes pousados nas sílabas da letra inventada', await naFolha() === 'C G Am F' && !(await desalinhados()).length, [await acordes(), await desalinhados()]);
      await recarregar();
      conferir('recarregar mantém cada acorde na mesma sílaba', JSON.stringify((await aberta()).linhas) === posto && !(await desalinhados()).length, [await acordes(), await desalinhados()]);

      // Servidor desligado com a página aberta.
      await desligar();
      const antesDosErros = erros.length;
      await ev(`document.querySelector('#folha .acorde').focus()`);
      await tecla('ArrowRight');
      const semServidor = JSON.stringify((await aberta()).linhas);
      conferir('sem servidor: mover acorde continua e fica salvo', semServidor !== posto && !(await desalinhados()).length, await acordes());
      await apontar('#exportar-json');
      await chegaram(['ensaio-sem-servidor.json']);
      conferir('sem servidor: exportar funciona e leva as posições', JSON.stringify(JSON.parse(await readFile(join(TMP_CASO, 'ensaio-sem-servidor.json'), 'utf8')).musicas[0].linhas) === semServidor);
      await digitar('#c-link', `${pagina}biblioteca/${item.arquivo}`);
      const peloLink = await gerar(null, apontar);
      conferir('sem servidor: o link avisa para ligar o servidor', /servidor local está ligado/.test(peloLink), peloLink);
      await digitar('#c-link', '');
      const peloArquivo = await gerar(join(FIXTURES, 'acordes.mp3'), apontar);
      conferir('sem servidor: o arquivo escolhido avisa que a análise não carregou', /servidor/.test(peloArquivo), peloArquivo);
      conferir('sem servidor: a cifra e o catálogo ficam como estavam', JSON.stringify((await aberta()).linhas) === semServidor && (await banco()).musicas.length === 1);
      erros.splice(antesDosErros);  // as falhas de conexão esperadas aparecem no console

      local = await iniciar({ raiz: SITE, pasta, porta });
      await recarregar();
      conferir('servidor de volta: recarregar traz a edição feita sem ele', JSON.stringify((await aberta()).linhas) === semServidor && !(await desalinhados()).length, await acordes());
      await apontar('#apagar-dados');
      conferir('apagar esvazia o navegador', (await guardado()) === null);
      await importar('ensaio-sem-servidor.json');
      await marcado('tudo');
      conferir('restaurar o arquivo exportado devolve cada acorde na sua sílaba', JSON.stringify((await banco()).musicas[0].linhas) === semServidor, await banco());
      await fechar(alvo);
    } finally {
      if (local.listening) await desligar();
    }
  });

  await caso('falhas de armazenamento', async () => {
  let alvo = await novaAba(1280, `Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new DOMException('bloqueado', 'SecurityError') }`);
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
  });

  const externos = pedidos.filter(u => !u.startsWith(URL_SITE) && !u.startsWith(URL_OUTRA_ORIGEM) && !locais.some(o => u.startsWith(o)) && ![...simulados.keys()].some(o => u.startsWith(o)) && !u.startsWith('blob:') && !u.startsWith('data:') && u !== 'about:blank');
  conferir('nenhum pedido para fora', !externos.length, externos);
  // O site não tem ícone: num servidor comum o navegador recebe 404 só desse endereço.
  const reais = erros.filter(e => !e.endsWith('/favicon.ico'));
  conferir('nenhum erro no console', !reais.length, reais);
} finally {
  ws.close();
  servidor.close();
  outro.close();
  await rm(TMP, { recursive: true, force: true });
}
console.log(`\n${total - falhas}/${total} verificações passaram`);
process.exit(falhas ? 1 : 0);
