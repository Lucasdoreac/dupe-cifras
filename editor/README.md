# Cifrador

A pessoa traz o **próprio** arquivo de áudio ou vídeo (e, se quiser, o link de referência da música) e recebe um
rascunho de acordes com tempos, para corrigir, pousar nas sílabas da letra que ela fornecer, transpor e guardar
no catálogo. É uma página estática: sem servidor, sem dependências, sem etapa de build. Nada é baixado de
terceiros nem enviado; o áudio nunca é guardado.

## Rodar
Na raiz do repositório:

    node editor/servidor.mjs

Catálogo em http://127.0.0.1:8798/ e cifrador em http://127.0.0.1:8798/editor/ (outra porta: `PORTA=`). Precisa de
servidor porque usa módulos JavaScript e um Web Worker. **Não sirva este repositório com `python3 -m http.server`
ou parecido:** ele entrega a pasta inteira, inclusive `.git` e arquivos ignorados.

O `servidor.mjs` escuta só em `127.0.0.1`; aceita só `Host` `127.0.0.1` ou `localhost` na porta dele (barra DNS
rebinding); recusa `Origin` de fora e pedidos vindos de outro site; não tem CORS nem listagem de pasta; entrega só
o catálogo, as páginas que ele aponta e os arquivos do editor, tudo com `no-store`. Abrir o endereço digitando ou
por favorito funciona; um link clicado dentro de outro site é recusado.

## Usar
1. **Cifrar uma música:** título, link de referência (opcional) e o arquivo. **Gerar rascunho**; dá para cancelar.
2. Sai uma cifra só de acordes e o **rascunho da análise** (tempo, `?` para incerto, silêncio e trechos não
   reconhecidos). Cole a sua letra, **Usar esta letra**, e toque na sílaba de cada acorde: o próximo já fica
   pronto. Para corrigir o nome, digite no campo "Acorde" antes de tocar, ou selecione e troque.
3. Transponha, anote, marque o que conferiu. **Guardar no meu catálogo**; **Ver no catálogo**.
4. Sem arquivo, **Nova cifra** ou **Importar** (texto, ChordPro ou o JSON daqui).

Teclado, com o acorde em foco: ← → sílaba, Shift+← → letra, ↑ ↓ verso, `C` conferida, Delete apaga.
Ctrl/⌘+Z desfaz, Ctrl/⌘+Shift+Z refaz (o histórico vale até recarregar a página).

## O link não é a música
Link de YouTube ou de outro site é só guardado e aberto à parte, no site dele. A página não baixa nem extrai áudio
de fora (a política de segurança só permite conexão com o próprio endereço, `connect-src 'self'`, e o código só
usa isso para a biblioteca abaixo). O arquivo vem do seletor do aparelho, que também alcança pastas de nuvem
instaladas nele, ou da sua biblioteca. Use arquivos que você tem o direito de usar.

## Biblioteca própria: entrada só com o link
Vale **somente neste computador** e com o `servidor.mjs`. Você autoriza cada arquivo uma vez:

    node editor/biblioteca-cli.mjs adicionar /caminho/musica.mp3 "Título"   # imprime o link
    node editor/biblioteca-cli.mjs listar
    node editor/biblioteca-cli.mjs remover ID

Depois é colar o link em **Link de referência** e **Gerar rascunho**, sem escolher arquivo. A página lê a lista,
busca só aquele arquivo para a memória, analisa e descarta. Nenhum MP3 é criado.

- A biblioteca é só uma lista (`~/.dupe-cifrador/manifesto.json`, fora do repositório, permissão só sua) com o lugar,
  o tamanho e o SHA-256 de cada original. Nada é copiado, atalhado, alterado ou apagado. `BIBLIOTECA=` muda a pasta.
- Antes de entregar, o servidor confere que é um arquivo comum, no mesmo lugar, com o mesmo tamanho e SHA-256, e
  envia exatamente os bytes conferidos. Atalho no lugar do original, conteúdo trocado ou arquivo movido: recusa.
  A página confere de novo o que recebeu. Se você mudou o arquivo de propósito, adicione outra vez.
- O caminho no disco nunca vai para o navegador. Link de fora, outra porta ou item fora da lista dão erro.
- Com o servidor ligado, outros programas e usuários deste computador conseguem pedir a mídia autorizada.
  Ligue só quando for usar.
- No GitHub Pages ou em endereço próprio a biblioteca fica desligada: o que estivesse lá seria público.
- Uma biblioteca **remota** (Drive, nuvem) exigiria um adaptador com a API oficial e a sua autorização. Não foi
  criado: não há token, escopo OAuth, servidor público nem integração nova.

## O que acontece com o áudio
Lido e decodificado em memória (`decodeAudioData`), reduzido a mono 22 050 Hz e analisado num Web Worker.
Nenhum MP3 é gerado, a página não grava o áudio em disco, cache, `localStorage` ou IndexedDB, e não há service worker. Ao
terminar, cancelar ou falhar: o worker é encerrado, o endereço temporário (`blob:`, usado só para ler a duração)
é liberado e o campo do arquivo é esvaziado. O original não é tocado. Limites do navegador: a memória volta
quando ele decidir (um arquivo grande pode passar por temporários do próprio navegador, e não há apagamento seguro do SSD a prometer), e uma decodificação já iniciada não tem como
ser interrompida, só descartada. Máximo de 15 minutos e 300 MB.

## Como a estimativa funciona e quanto vale
Janelas de 0,37 s → picos do espectro → 12 notas (chroma, com correção de afinação) → comparação com as 24
tríades maiores e menores → suavização. **Só tríades:** sétimas viram a tríade de base; inversões e acordes
dim, aum e sus podem sair errados. Trecho sem três notas claras fica como "não reconhecido".

Medido **apenas com sinais sintéticos** (25/12/2026): 48/48 tríades isoladas; sequências de 24 acordes com chiado
forte ou batidas de ruído, 24/24; com uma melodia por cima, 23/24 (o erro não saiu como "provável"); ruído e nota
solta não viram acorde. **Nenhuma gravação de música real foi medida**: com voz, bateria e mixagem espere bem
menos, e confira tudo de ouvido.

## Catálogo
As cifras guardadas aparecem no topo da mesma lista do site (`index.html`), com título, artista, versão e estado
(`a conferir`, `conferida`, `sem cifra`), acham-se pela busca de lá e abrem no editor. As 150 páginas públicas e
os itens públicos da lista não mudam; a única alteração no `index.html` é carregar `editor/catalogo.js`.
Uma entrada é a mesma por ID, link de origem (o mesmo vídeo do YouTube em outro formato conta) ou artista +
título + versão. A busca do catálogo cobre título, artista e versão; letra, acordes, link e anotações são
pesquisados dentro do cifrador. A repetição é detectada só entre as suas cifras: a lista pública não expõe o
link do vídeo.

## Onde os dados ficam
É **um navegador, um aparelho**: não há sincronização. Para levar a outro, **Exportar cópia completa** e
**Importar ou restaurar** lá. Sincronizar exigiria um backend com autenticação, que não foi criado.

### Endereço só deste site (localhost ou endereço próprio)
| Escolha na tela | Grava no navegador (chave `cifras-local:v1`, sem criptografia) |
|---|---|
| Só nesta aba (padrão) | nada |
| Só o catálogo | título, artista, versão, link, consultas e o que está na caixa de busca |
| Tudo | o acima mais letra, acordes, tempos e anotações |

### Endereço dividido (GitHub Pages)
O navegador separa o armazenamento por **origem**, não por pasta nem por nome de chave: qualquer página em
`lucasdoreac.github.io` lê o que for salvo ali. Por isso, em `*.github.io`:
- o que é guardado vai **cifrado**, só em `cifras-local:v1:cofre`: AES-GCM de 256 bits, chave derivada da senha
  por PBKDF2-HMAC-SHA-256 com 600 000 iterações (o número do
  [guia da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)), `salt` de
  16 bytes por catálogo e IV novo de 12 bytes a cada gravação. A chave não é exportável e fica só em memória;
- a chave sem cifra `cifras-local:v1` nunca é lida nem gravada ali;
- sem digitar a senha nada é lido, decifrado ou gravado, e a tela funciona como sessão sem senha;
- senha errada ou conteúdo adulterado são recusados sem tocar no que está guardado;
- **Trancar** esquece a chave e tira as cifras da tela. Cada página nova (catálogo, editor) pede a senha de novo;
- criar o catálogo protegido pede a senha duas vezes, com no mínimo 10 caracteres.

**O que isso não protege:** código malicioso no próprio editor ou em outra página da mesma origem (inclusive um
service worker) pode agir enquanto o catálogo está aberto ou capturar a senha digitada. Quem copiar o conteúdo
cifrado pode tentar adivinhar a senha com calma, então use uma frase longa. **Senha esquecida não tem
recuperação.** A exportação sai **sem cifra**: guarde o arquivo como privado. **Apagar meus dados** remove as duas
chaves `cifras-local:v1` e mais nada. Para isolamento de verdade, use endereço próprio.

## Recuperação e uso sem servidor
Provado nos testes, com a página já aberta e o `servidor.mjs` desligado:

| Continua | Só com o servidor de volta |
|---|---|
| editar e mover acordes | gerar rascunho (por link ou por arquivo) |
| salvar no navegador | recarregar ou abrir o catálogo e o editor |
| exportar | |

Ligando de novo e recarregando, volta o que estava salvo, inclusive o editado sem ele; **Importar ou restaurar**
com a cópia exportada devolve cada acorde na sua sílaba. Não há service worker: a página não abre sem o servidor
local (ou, publicada, sem internet). Sem internet e com o servidor local, funciona.

**O que se perde:** em "Só nesta aba", recarregar ou fechar descarta (o navegador avisa); limpar os dados do
navegador apaga tudo; no Safari, o que um site guardou é apagado após sete dias de uso do navegador sem interação
com ele ([regra do WebKit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)). A cópia
exportada é a única reserva.

## Publicar em endereço próprio (só quando autorizado)
    node editor/pacote.mjs https://cifras.SUA-CONTA.workers.dev PASTA_VAZIA
Gera `public/` e `wrangler.jsonc` para um Worker só de arquivos estáticos, **sem** o catálogo público (os links
para ele saem). Não publica nada. Falta validar com o `wrangler`.

## Testar
    node --test editor/core.test.mjs editor/analise.test.mjs editor/cofre.test.mjs editor/biblioteca.test.mjs editor/servidor.test.mjs
    node editor/e2e.mjs       # Chrome em CDP (padrão http://127.0.0.1:9222); contextos descartáveis
    node editor/safari.mjs    # macOS, "Permitir Automação Remota"; abre janela na frente. A CI roda num macOS

O teste de navegador roda cada caso num contexto próprio, com prazo, e espera o efeito real, sem pausas fixas.
Opções: `CASO=catálogo` roda só os casos com esse texto; `LENTO=20` atrasa a CPU do Chrome; `ESCONDIDA=1`
esconde as abas do teste; `PRAZO` é o limite por caso em ms; `SERVIDOR=http://127.0.0.1:8798/` usa um servidor
já ligado, como o `servidor.mjs` (com `CASO=cifrador` ou `CASO=catálogo`). Nenhum teste usa a internet: `github.io`, o "endereço
exclusivo" e as fontes do site são respondidos pelo próprio teste.

Para não disputar a janela de ninguém, dá para usar um navegador sem tela:

    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9333 \
      --user-data-dir="$(mktemp -d)" --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" about:blank
    CDP=http://127.0.0.1:9333 node editor/e2e.mjs

Nenhum arquivo de áudio ou vídeo fica no repositório nem no que o Pages serve: `midia-de-teste.mjs` gera WAV, MP3 e
MP4 dos sinais de `sintese.js` numa pasta temporária (precisa do `ffmpeg`), que o teste apaga no fim.

## Avaliação de 25/12/2026
Medido só com material sintético (25/12/2026), no código de `9c0d6cf`, na CI do PR:
- 37/37 testes unitários, 5 deles do servidor (Host e Origin de fora, cross-site, pasta, `.git`, arquivo ignorado,
  travessia, atalho, FIFO, conteúdo trocado, limite). Dois defeitos plantados (não conferir Host/Origin; não conferir
  o hash) foram pegos.
- Chrome sem tela (Linux), 390 e 1280 px: 228/228.
- **Safari 27.2 (macOS), 25/25 em 1083 e em 373 px de largura**, entrando por `biblioteca-cli.mjs` e
  `servidor.mjs`: link, letra inventada, posições, recarga, servidor desligado e de volta, catálogo e restauração.
- Com a CPU do Chrome 20x mais lenta (antes da biblioteca), os casos passaram separados.
- Privacidade no endereço dividido: nada legível, nem senha, chave ou áudio no armazenamento; senha errada e
  conteúdo adulterado não alteram o guardado. Dois defeitos plantados de propósito (gravar sem cifra; trancar sem
  limpar a tela) foram pegos pelo teste.
- Coberto de ponta a ponta: link + arquivo → rascunho → letra → correção e transposição → guardar → busca do
  catálogo → reabrir → marcar conferida → voltar; MP3, MP4, WAV; silêncio, ruído, arquivo que não é mídia, vazio,
  vídeo sem som, longo demais, cancelamento, tempo limite; nada de áudio persistido.
- Falhas intermitentes já explicadas: aba coberta não recebe toque (emula foco); a janela do teste roubava o foco
  e recebia teclas de quem usava o computador (hipótese: apareceram letras que o teste não digita; agora abre sem
  foco); ponto de clique calculado antes de a página parar de se mexer (hipótese; agora espera parar). No CI, um
  toque logo depois de um arrasto não virou clique; com o dedo parando antes de soltar, o CI passou duas vezes
  (hipótese: a deslizada com inércia consumia o toque).

## Limites
- Falta testar com música real, em celular de verdade (inclusive Safari do iPhone), no Firefox, com leitor de tela
  e o cofre no Safari.
- No Safari os controles são acionados por script, o arquivo é posto no campo por script e o download é
  interceptado: seletor, mouse, teclado, toque e download reais nele não foram testados.
- O `?` de incerteza não vai para o ChordPro (vai no JSON).
- Cada sílaba é uma parada de Tab, o que cansa em música longa.
- Não funciona sem internet depois de publicado.

## Direito autoral
Os testes usam só sinais e frases inventados. Não coloque no repositório letra, cifra, áudio ou melodia de
terceiros.

## Referências
- [`decodeAudioData`](https://developer.mozilla.org/docs/Web/API/BaseAudioContext/decodeAudioData): exige o arquivo inteiro e reamostra para a taxa do contexto.
- [`OfflineAudioContext`](https://developer.mozilla.org/docs/Web/API/OfflineAudioContext/OfflineAudioContext)
- `localStorage` basta aqui (só texto, poucos KB); IndexedDB só valeria para volumes maiores.
- [`SubtleCrypto.deriveKey`](https://developer.mozilla.org/docs/Web/API/SubtleCrypto/deriveKey) e [`AesGcmParams`](https://developer.mozilla.org/docs/Web/API/AesGcmParams)
