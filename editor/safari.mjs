// Teste no Safari real por WebDriver (safaridriver do macOS; exige "Permitir Automação Remota").
// Entra pela porta que a pessoa usa: biblioteca-cli.mjs autoriza o arquivo e servidor.mjs serve as páginas.
// A janela automatizada do Safari usa armazenamento próprio e descartável, mas abre na frente de tudo.
// Os controles são acionados por script (com zoom de página, o clique do safaridriver cai no lugar errado) e o
// download é interceptado: isto valida o app no motor do Safari, não mouse, teclado, toque, seletor ou download reais.
// Uso: node editor/safari.mjs   (LARGURA=390 para janela estreita)
import { spawn, execFileSync } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gerarMidias } from './midia-de-teste.mjs';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const PORTA_SITE = 8797, PORTA_MOTOR = 4447;
const URL_SITE = `http://127.0.0.1:${PORTA_SITE}/`, URL_APP = `${URL_SITE}editor/`;
const pausa = ms => new Promise(r => setTimeout(r, ms));

const tmp = await mkdtemp(join(tmpdir(), 'cifras-safari-'));
const ambiente = { ...process.env, PORTA: String(PORTA_SITE), BIBLIOTECA: join(tmp, 'biblioteca') };
await gerarMidias(tmp);
const LINK = execFileSync(process.execPath, [join(RAIZ, 'biblioteca-cli.mjs'), 'adicionar', join(tmp, 'acordes.mp3'), 'Ensaio sem Servidor'], { env: ambiente, encoding: 'utf8' }).trim();

let servidor = null;
async function ligar() {
  servidor = spawn(process.execPath, [join(RAIZ, 'servidor.mjs')], { env: ambiente, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50; i++) {
    await pausa(100);
    if (servidor.exitCode !== null) throw new Error('o servidor não ligou');
    if (await fetch(URL_APP).then(r => r.ok, () => false)) return;
  }
  throw new Error('o servidor não respondeu');
}
const desligar = () => new Promise(r => { if (!servidor || servidor.exitCode !== null) return r(); servidor.once('exit', r); servidor.kill(); });

let motor, sessao, falhas = 0, total = 0;
const conferir = (nome, ok, detalhe = '') => { total++; if (!ok) falhas++; console.log(`${ok ? 'ok  ' : 'FALHA'} ${nome}${ok ? '' : ` ${JSON.stringify(detalhe)}`}`); };
const wd = async (metodo, caminho, corpo) => {
  const r = await fetch(`http://127.0.0.1:${PORTA_MOTOR}${caminho}`, { method: metodo, body: corpo && JSON.stringify(corpo), signal: AbortSignal.timeout(60_000) });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
};
const js = script => wd('POST', `${sessao}/execute/sync`, { script, args: [] });
/** Espera o efeito, sem pausa fixa. Devolve se aconteceu. */
const esperar = async (expressao, ms = 20_000) => {
  for (const fim = Date.now() + ms; Date.now() < fim; await pausa(150)) if (await js(`return !!(${expressao})`).catch(() => false)) return true;
  return false;
};
const pronta = `document.readyState==='complete' && !!document.querySelector('#contagem')?.textContent`;
const abrir = async (url, condicao = pronta) => { await wd('POST', `${sessao}/url`, { url }); if (!await esperar(condicao)) throw new Error(`não carregou ${url}`); };
const recarregar = async () => { await js('window.__velha=true'); await wd('POST', `${sessao}/refresh`, {}); if (!await esperar(`!window.__velha && ${pronta}`)) throw new Error('não recarregou'); };
const clicar = async css => { await js(`document.querySelector(${JSON.stringify(css)}).click()`); await pausa(150); };
const digitar = async (css, texto) => { await js(`const e=document.querySelector(${JSON.stringify(css)});e.value=${JSON.stringify(texto)};for(const t of ['input','change'])e.dispatchEvent(new Event(t,{bubbles:true}))`); await pausa(100); };
/** Acordes com a sílaba de cada um, verso a verso, como aparecem na tela. */
const folha = () => js(`return [...document.querySelectorAll('#folha .verso')].map(v=>[...v.querySelectorAll('.acorde')].map(b=>b.textContent+'@'+b.closest('.unidade').querySelector('.silaba').dataset.pos).join(' ')).join(' | ')`);
const nomes = () => js(`return [...document.querySelectorAll('#folha .acorde')].map(b=>b.textContent).join(' ')`);
const silaba = (verso, pos) => `#folha .verso:nth-child(${verso}) .silaba[data-pos="${pos}"]`;
const gravadas = () => js(`return JSON.parse(localStorage.getItem('cifras-local:v1')).musicas.map(m=>[m.titulo,JSON.stringify(m.linhas)])`);
const daBiblioteca = async () => (await gravadas()).find(([titulo]) => titulo === 'Ensaio sem Servidor')?.[1];
/** Envia o formulário do cifrador e devolve o que a tela disse ao terminar. */
const gerar = async () => {
  await js(`document.querySelector('#c-estado').textContent='';document.querySelector('#cifrador').requestSubmit()`);
  await esperar(`/[^…]$/.test(document.querySelector('#c-estado').textContent) && !document.querySelector('#c-gerar').disabled`, 40_000);
  return js(`return document.querySelector('#c-estado').textContent`);
};
const porArquivo = async (nome, tipo) => {
  const b64 = (await readFile(join(tmp, nome))).toString('base64');
  await js(`const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0))],'${nome}',{type:'${tipo}'}));document.querySelector('#c-arquivo').files=d.files`);
};

try {
  await ligar();
  motor = spawn('safaridriver', ['-p', String(PORTA_MOTOR)], { stdio: 'ignore' });
  await pausa(1500);
  const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  sessao = `/session/${s.sessionId}`;
  console.log(`Safari ${s.capabilities.browserVersion}`);
  await wd('POST', `${sessao}/window/rect`, { width: Number(process.env.LARGURA ?? 1100), height: 844 });
  await abrir(URL_APP);
  const largura = await js('return document.documentElement.clientWidth');
  console.log(`largura real da página: ${largura} px (pedida: ${process.env.LARGURA ?? 1100})`);
  conferir('abre com "não gravar" e sem nada salvo', await js(`return document.querySelector('[name=nivel]:checked').value==='memoria' && localStorage.length===0`));

  // Edição à mão.
  await clicar('#nova');
  await digitar('#titulo', 'Ensaio no Safari');
  await digitar('#texto', 'A janela amarela abriu cedo para o guarda-chuva');
  await clicar('#aplicar');
  await digitar('#acorde', 'C');
  await clicar(silaba(1, 2));
  await digitar('#acorde', 'G7');
  await clicar(silaba(1, 2));
  conferir('dois acordes na mesma sílaba', await folha() === 'C@2 G7@2', await folha());
  conferir('palavra não é rasgada', Math.abs(await js(`const a=document.querySelector('${silaba(1, 2)}').getBoundingClientRect(),b=document.querySelector('${silaba(1, 4)}').getBoundingClientRect();return b.left-a.right`)) < 2);
  conferir('nenhum acorde fica coberto', await js(`return [...document.querySelectorAll('#folha .acorde')].every(b=>{b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+2,r.x+r.width/2,r.right-2].every(x=>document.elementFromPoint(x,r.y+r.height/2)===b)})`));
  conferir('sem transbordo', await js('return document.documentElement.scrollWidth<=document.documentElement.clientWidth'));
  await js(`document.querySelector('#folha .acorde').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
  await pausa(150);
  conferir('seta move por sílaba', (await folha()).includes('C@4'), await folha());
  await clicar('[name=nivel][value=tudo]');
  const aMao = await folha();
  await recarregar();
  conferir('escolhendo salvar, recarregar mantém cada acorde na sílaba', await folha() === aMao, [await folha(), aMao]);

  // Decodificação do próprio Safari, com o arquivo posto no campo por script.
  for (const [nome, tipo] of [['acordes.mp3', 'audio/mpeg'], ['acordes.mp4', 'video/mp4'], ['sem-som.mp4', 'video/mp4']]) {
    await porArquivo(nome, tipo);
    const dito = await gerar();
    if (nome === 'sem-som.mp4') conferir('vídeo sem som: erro legível', /não conseguiu ler o áudio/.test(dito), dito);
    else conferir(`${nome}: mesmos quatro acordes`, await nomes() === 'C G Am F', [dito, await nomes()]);
  }

  // Só o link da biblioteca, sem arquivo; letra inventada e acordes pousados.
  await digitar('#c-link', LINK);
  const peloLink = await gerar();
  conferir('o link da biblioteca vira rascunho sem escolher arquivo', /Rascunho pronto/.test(peloLink) && await nomes() === 'C G Am F', [peloLink, await nomes()]);
  await digitar('#letra', 'A janela amarela abriu cedo\nO guarda-chuva dorme quieto');
  await clicar('#usar-letra');
  for (const [verso, pos] of [[1, 2], [1, 8], [2, 2], [2, 8]]) {
    const primeira = await js(`return [...document.querySelectorAll('#folha .verso:nth-child(${verso}) .silaba')].map(s=>Number(s.dataset.pos)).find(p=>p>=${pos})`);
    await clicar(silaba(verso, primeira));
  }
  const posto = await daBiblioteca(), postoNaTela = await folha();
  conferir('acordes pousados nas sílabas', await nomes() === 'C G Am F' && /\|/.test(postoNaTela), postoNaTela);
  await recarregar();
  conferir('recarregar mantém cada acorde na mesma sílaba', await daBiblioteca() === posto && await folha() === postoNaTela, [await folha(), postoNaTela]);

  // Servidor desligado com a página aberta.
  await desligar();
  await js(`document.querySelector('#folha .acorde').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
  await pausa(200);
  const semServidor = await daBiblioteca(), semServidorNaTela = await folha();
  conferir('sem servidor: mover acorde continua e fica salvo', semServidor !== posto && semServidorNaTela !== postoNaTela, semServidorNaTela);
  await js(`window.__blobs=[];const c=URL.createObjectURL.bind(URL);URL.createObjectURL=o=>{__blobs.push(o);return c(o)};
    const k=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)k.call(this)}`);
  await clicar('#exportar-json');
  const exportado = await js('return __blobs.at(-1).text()');
  conferir('sem servidor: a exportação é gerada com as posições', JSON.stringify(JSON.parse(exportado).musicas[0].linhas) === semServidor);
  await digitar('#c-link', LINK);
  const semLink = await gerar();
  conferir('sem servidor: o link avisa para ligar o servidor', /servidor local está ligado/.test(semLink), semLink);
  await digitar('#c-link', '');
  await porArquivo('acordes.mp3', 'audio/mpeg');
  const semAnalise = await gerar();
  conferir('sem servidor: o arquivo escolhido avisa que a análise não carregou', /servidor local está ligado/.test(semAnalise), semAnalise);
  conferir('sem servidor: a cifra continua como estava', await daBiblioteca() === semServidor);
  await ligar();
  await recarregar();
  conferir('servidor de volta: recarregar traz a edição feita sem ele', await daBiblioteca() === semServidor && await folha() === semServidorNaTela, await folha());

  // Catálogo: a cifra guardada entra na lista do site e reabre por ela.
  const publicas = (await readFile(join(RAIZ, '..', 'index.html'), 'utf8')).match(/<li>/g).length;
  await abrir(URL_SITE, `document.readyState==='complete' && !!document.querySelector('li[data-pessoal]')`);
  conferir('as cifras aparecem na lista do catálogo, sem mexer nas públicas', await js(`return document.querySelectorAll('main ol li:not([data-pessoal])').length===${publicas}`));
  await js(`const q=document.querySelector('main input[type=search]');q.value='ensaio sem servidor';q.dispatchEvent(new Event('input'))`);
  conferir('a busca do site acha a minha cifra', await js(`const v=[...document.querySelectorAll('main ol li')].filter(l=>!l.hidden);return v.length===1 && !!v[0].dataset.pessoal`));
  await js(`document.querySelector('li[data-pessoal]:not([hidden]) a').click()`);
  const reaberta = await esperar(`location.pathname.endsWith('/editor/index.html') && ${pronta} && document.querySelector('#titulo').value==='Ensaio sem Servidor'`);
  conferir('a entrada reabre a edição, com os acordes no lugar', reaberta && await folha() === semServidorNaTela, await folha());
  conferir('nenhum áudio guardado', await js(`return JSON.stringify(localStorage).length<20000 && !/data:|base64|RIFF|ID3/.test(JSON.stringify(localStorage))`));

  await js(`setTimeout(()=>document.querySelector('#apagar-dados').click(),50)`);
  await pausa(600);
  await wd('POST', `${sessao}/alert/accept`, {});
  await pausa(300);
  conferir('apagar meus dados limpa o navegador', await js('return localStorage.length===0'));
  await js(`const d=new DataTransfer();d.items.add(new File([${JSON.stringify(exportado)}],'copia.json',{type:'application/json'}));
    const i=document.querySelector('#importar');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))`);
  await esperar(`/^Importação:/.test(document.querySelector('#contagem').textContent)`);
  await clicar('[name=nivel][value=tudo]');
  conferir('restaurar o arquivo exportado devolve cada acorde na sua sílaba', await daBiblioteca() === semServidor, await gravadas());
} catch (erro) {
  conferir('o teste chegou ao fim', false, erro.message);
} finally {
  if (sessao) await wd('DELETE', sessao).catch(() => {});
  motor?.kill();
  await desligar();
  await rm(tmp, { recursive: true, force: true });
}
console.log(`\n${total - falhas}/${total} verificações passaram`);
process.exit(falhas ? 1 : 0);
