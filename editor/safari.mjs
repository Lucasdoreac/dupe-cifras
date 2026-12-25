// Teste curto no Safari real por WebDriver (safaridriver do macOS; exige "Permitir Automação Remota").
// A janela automatizada do Safari usa armazenamento próprio e descartável.
// Os controles são acionados por script: com zoom de página, o clique do safaridriver cai no lugar errado.
// Portanto isto valida o app no motor do Safari, não o mouse, o teclado ou o toque reais (esses: e2e.mjs). Uso: node editor/safari.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const servidor = http.createServer(async (req, res) => {
  const nome = req.url.split(/[?#]/)[0].slice(1) || 'index.html';
  try {
    if (nome.includes('/') || nome.includes('..')) throw 0;
    const tipo = { '.js': 'text/javascript', '.css': 'text/css' }[extname(nome)] ?? 'text/html';
    res.writeHead(200, { 'content-type': `${tipo}; charset=utf-8` }).end(await readFile(join(RAIZ, nome)));
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const URL_APP = `http://127.0.0.1:${servidor.address().port}/`;

const PORTA = 4447;
const motor = spawn('safaridriver', ['-p', String(PORTA)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const wd = async (metodo, caminho, corpo) => {
  const r = await fetch(`http://127.0.0.1:${PORTA}${caminho}`, { method: metodo, body: corpo && JSON.stringify(corpo), signal: AbortSignal.timeout(30000) });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
};

let sessao, falhas = 0, total = 0;
const conferir = (nome, ok, detalhe = '') => { total++; if (!ok) falhas++; console.log(`${ok ? 'ok  ' : 'FALHA'} ${nome}${ok ? '' : ` ${JSON.stringify(detalhe)}`}`); };
try {
  const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  sessao = `/session/${s.sessionId}`;
  console.log(`Safari ${s.capabilities.browserVersion}`);
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  const js = script => wd('POST', `${sessao}/execute/sync`, { script, args: [] });
  const clicar = async css => { await js(`document.querySelector(${JSON.stringify(css)}).click()`); await pausa(150); };
  const digitar = async (css, texto) => { await js(`const e=document.querySelector(${JSON.stringify(css)});e.value=${JSON.stringify(texto)};for(const t of ['input','change'])e.dispatchEvent(new Event(t,{bubbles:true}))`); await pausa(100); };
  const acordes = () => js(`return [...document.querySelectorAll('#folha .acorde')].map(b=>b.textContent+'@'+b.closest('.unidade').querySelector('.silaba').dataset.pos).join(' ')`);
  const silaba = pos => `#folha .verso:nth-child(1) .silaba[data-pos="${pos}"]`;

  await wd('POST', `${sessao}/window/rect`, { width: Number(process.env.LARGURA ?? 1100), height: 844 });
  await wd('POST', `${sessao}/url`, { url: URL_APP });
  await pausa(1500);
  const largura = await js('return document.documentElement.clientWidth');
  console.log(`largura real da página: ${largura} px (pedida: ${process.env.LARGURA ?? 1100})`);
  conferir('abre com "não gravar" e sem nada salvo', await js(`return document.querySelector('[name=nivel]:checked').value==='memoria' && localStorage.length===0`));
  await clicar('#nova');
  await digitar('#titulo', 'Ensaio no Safari');
  await digitar('#texto', 'A janela amarela abriu cedo para o guarda-chuva');
  await clicar('#aplicar');
  await digitar('#acorde', 'C');
  await clicar(silaba(2));
  await digitar('#acorde', 'G7');
  await clicar(silaba(2));
  conferir('dois acordes na mesma sílaba', await acordes() === 'C@2 G7@2', await acordes());
  conferir('palavra não é rasgada', Math.abs(await js(`const a=document.querySelector('${silaba(2)}').getBoundingClientRect(),b=document.querySelector('${silaba(4)}').getBoundingClientRect();return b.left-a.right`)) < 2);
  conferir('nenhum acorde fica coberto', await js(`return [...document.querySelectorAll('#folha .acorde')].every(b=>{b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+2,r.x+r.width/2,r.right-2].every(x=>document.elementFromPoint(x,r.y+r.height/2)===b)})`));
  conferir('sem transbordo', await js('return document.documentElement.scrollWidth<=document.documentElement.clientWidth'));
  await js(`document.querySelector('#folha .acorde').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
  await pausa(150);
  conferir('seta move por sílaba', (await acordes()).includes('C@4'), await acordes());
  await clicar('[name=nivel][value=tudo]');
  await wd('POST', `${sessao}/refresh`, {});
  await pausa(1500);
  conferir('escolhendo salvar, recarregar mantém', await js(`return document.querySelector('[name=nivel]:checked').value==='tudo' && document.querySelectorAll('#folha .acorde').length===2`));
  await js(`setTimeout(()=>document.querySelector('#apagar-dados').click(),50)`);
  await pausa(600);
  await wd('POST', `${sessao}/alert/accept`, {});
  await pausa(300);
  conferir('apagar meus dados limpa o navegador', await js('return localStorage.length===0'));
} finally {
  if (sessao) await wd('DELETE', sessao).catch(() => {});
  motor.kill();
  servidor.close();
}
console.log(`\n${total - falhas}/${total} verificações passaram`);
process.exit(falhas ? 1 : 0);
