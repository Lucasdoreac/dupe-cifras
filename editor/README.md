# Cifrador

A pessoa traz o **próprio** arquivo de áudio ou vídeo (e, se quiser, o link de referência da música) e recebe um
rascunho de acordes com tempos, para corrigir, pousar nas sílabas da letra que ela fornecer, transpor e guardar
no catálogo. É uma página estática: sem servidor, sem dependências, sem etapa de build. Nada é baixado de
terceiros nem enviado; o áudio nunca é guardado.

## Rodar
Na raiz do repositório:

    python3 -m http.server 8798 --bind 127.0.0.1

Catálogo em http://127.0.0.1:8798/ e cifrador em http://127.0.0.1:8798/editor/. Precisa de servidor porque usa
módulos JavaScript e um Web Worker.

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
O link é só guardado e aberto à parte, no site dele. A página não baixa nem extrai áudio de YouTube ou de outro
site (a política de segurança, `default-src 'none'`, bloqueia qualquer conexão). O arquivo vem do seletor do
aparelho, que também alcança pastas de nuvem instaladas nele. Use arquivos que você tem o direito de usar.

## O que acontece com o áudio
Lido e decodificado em memória (`decodeAudioData`), reduzido a mono 22 050 Hz e analisado num Web Worker.
Nenhum MP3 é gerado, nada vai para disco, cache, `localStorage` ou IndexedDB, e não há service worker. Ao
terminar, cancelar ou falhar: o worker é encerrado, o endereço temporário (`blob:`, usado só para ler a duração)
é liberado e o campo do arquivo é esvaziado. O original não é tocado. Limites do navegador: a memória volta
quando ele decidir (não há apagamento seguro do SSD a prometer), e uma decodificação já iniciada não tem como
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
| Escolha na tela | Grava no navegador |
|---|---|
| Só nesta aba (padrão) | nada |
| Só o catálogo | título, artista, versão, link, consultas e o que está na caixa de busca |
| Tudo | o acima mais letra, acordes, tempos e anotações |

É **um navegador, um aparelho**: não há sincronização. Para levar a outro, **Exportar cópia completa** e
**Importar ou restaurar** lá. Sincronizar exigiria um backend com autenticação, que não foi criado.
**Apagar meus dados** limpa a tela e remove só as chaves `cifras-local:v1`.

### Endereço dividido (GitHub Pages)
O navegador separa o armazenamento por **origem**, não por pasta nem por nome de chave: qualquer página em
`lucasdoreac.github.io` consegue ler o que for salvo ali. Por isso, em `*.github.io`:
- nada é lido nem gravado antes de um pedido explícito (abrir o catálogo ou guardar), com o aviso na tela;
- o pedido vale para aquela aba (`sessionStorage`); numa visita nova, pergunta de novo;
- ao abrir o que estava salvo, ele é juntado ao da tela, sem sobrescrever.

Isso protege contra leitura acidental, não contra outra página da mesma origem. Para isolamento de verdade, use
endereço próprio.

## Publicar em endereço próprio (só quando autorizado)
    node editor/pacote.mjs https://cifras.SUA-CONTA.workers.dev PASTA_VAZIA
Gera `public/` e `wrangler.jsonc` para um Worker só de arquivos estáticos, **sem** o catálogo público (os links
para ele saem). Não publica nada. Falta validar com o `wrangler`.

## Testar
    node --test editor/core.test.mjs editor/analise.test.mjs
    node editor/e2e.mjs       # Chrome com --remote-debugging-port=9222; contextos descartáveis
    node editor/safari.mjs    # macOS, "Permitir Automação Remota" ligado no Safari

O teste de navegador roda cada caso num contexto próprio, com prazo, e espera o efeito real, sem pausas fixas.
Opções: `CASO=catálogo` roda só os casos com esse texto; `LENTO=20` atrasa a CPU do Chrome; `ESCONDIDA=1`
esconde as abas do teste; `PRAZO` é o limite por caso em ms; `SERVIDOR=http://127.0.0.1:8798/` usa um servidor
de fora (com `CASO=cifrador` ou `CASO=catálogo`). Nenhum teste usa a internet: `github.io`, o "endereço
exclusivo" e as fontes do site são respondidos pelo próprio teste.

`fixtures/` tem três mídias minúsculas geradas dos sinais de `sintese.js` (MP3, MP4 com som e MP4 sem som).

## Avaliação de 25/12/2026
Medido no Mac (Chrome e Safari 27.3), só com material sintético:
- 24/24 testes unitários; 178/178 no Chrome em 390 e 1280 px (três rodadas normais, uma com abas escondidas e duas
  com a CPU do Chrome 8x e 20x mais lenta); no servidor estático do Python, cifrador 60/60 e catálogo 27/27; 15/15 no Safari.
- Coberto de ponta a ponta: link + arquivo → rascunho → letra → correção e transposição → guardar → busca do
  catálogo → reabrir → marcar conferida → voltar; MP3, MP4, WAV; silêncio, ruído, arquivo que não é mídia, vazio,
  vídeo sem som, longo demais, cancelamento, tempo limite; nada de áudio persistido.
- Falhas intermitentes já explicadas: aba coberta não recebe toque (emula foco); a janela do teste roubava o foco
  e recebia teclas de quem usava o computador (hipótese: apareceram letras que o teste não digita; agora abre sem
  foco); ponto de clique calculado antes de a página parar de se mexer (hipótese; agora espera parar). No CI, um
  toque logo depois de um arrasto não virou clique; com o dedo parando antes de soltar, o CI passou duas vezes
  (hipótese: a deslizada com inércia consumia o toque).

## Limites
- Falta testar com música real, em celular de verdade, no Firefox e com leitor de tela.
- No Safari os controles são acionados por script e o arquivo é posto no campo por script: seletor, mouse e toque
  reais nele não foram testados.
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
