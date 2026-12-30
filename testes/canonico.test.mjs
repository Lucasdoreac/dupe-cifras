import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
const mapa=JSON.parse(readFileSync('ferramentas/mapa-legado.json','utf8'));
test('150 endereços históricos e índice apontam ao único Cifrador',()=>{
 const paginas=readdirSync('m').filter(n=>n.endsWith('.html')).map(n=>'m/'+n);
 assert.equal(paginas.length,150);assert.equal(Object.keys(mapa).length,151);
 assert.equal(new Set(Object.values(mapa)).size,151);
 assert.equal(mapa['m/dalebaile.html'],'https://lucasdoreac.github.io/cifrador/cifra.html?id=dupe-dalebaile');
 for(const f of ['index.html',...paginas]){
   const u=mapa[f];assert.ok(u?.startsWith('https://lucasdoreac.github.io/cifrador/'));
   const s=readFileSync(f,'utf8');assert.ok(s.includes('<link rel="canonical" href="'+u+'">'),f);
   if(f==='index.html'){
     assert.ok(s.includes('<a href="'+u+'">Abrir versão atualizada no Cifrador</a>'));
     continue;
   }
   assert.ok(s.includes('<meta http-equiv="refresh" content="0;url='+u+'">'),f);
   assert.ok(s.includes('Abrir versão atualizada no Cifrador'),f);
 }
});
