# Meu buscador de cifras

Editor e buscador genérico, independente das páginas do site. Trabalha só com o que a pessoa digitar ou
importar e, por padrão, não grava nada. Não baixa, não busca e não envia conteúdo: a política de segurança da
página (`default-src 'none'`) bloqueia qualquer conexão. Sem dependências e sem etapa de build.

## Rodar
    python3 -m http.server 8798 --bind 127.0.0.1 --directory editor
Depois abra http://127.0.0.1:8798/. Precisa de servidor porque usa módulos JavaScript.

## Usar
- **Nova cifra** ou **Importar arquivo** (texto, ChordPro ou o JSON daqui).
- Digite um acorde e toque numa sílaba. Para mover: toque no acorde e depois na sílaba, ou arraste.
- Teclado, com o acorde em foco: ← → sílaba, Shift+← → letra, ↑ ↓ verso, `C` conferida, Delete apaga.
  Ctrl/⌘+Z desfaz, Ctrl/⌘+Shift+Z refaz (o histórico vale até recarregar a página).
- Sublinhado pontilhado: posição sugerida. Só vira conferida quando a pessoa marca.

## Onde os dados ficam
| Escolha na tela | Grava no navegador |
|---|---|
| Só nesta aba (padrão) | nada |
| Só o catálogo | título, artista, versão, link, consultas e o que está na caixa de busca |
| Tudo | o acima mais letra e acordes |

- Guardar fora do navegador: **Exportar cópia completa**. Restaurar: **Importar ou restaurar**. A cópia
  completa preenche as músicas de um catálogo sem criar duplicata.
- **Apagar meus dados** limpa a tela e remove só as chaves `cifras-local:v1`; o resto da origem fica.
- Voltar para "Só nesta aba" apaga o que foi salvo e mantém o que está na tela até fechar.

### Isolamento (risco medido)
O navegador separa o armazenamento por **origem** (protocolo, máquina e porta). Nome de chave e pasta não
isolam nada: o teste confirma que outra página da mesma origem lê o que foi salvo. Por isso a gravação só é
oferecida em `127.0.0.1`/`localhost` ou na origem declarada em `<meta name="origem-dedicada">`; em
`*.github.io` fica sempre desligada, e nada é lido de lá. A declaração é uma promessa de quem publica: a página
não tem como descobrir sozinha quem mais usa o endereço. No computador, outro programa que sirva a mesma porta
depois também leria.

## Publicar em endereço próprio (só quando autorizado)
    node editor/pacote.mjs https://cifras.SUA-CONTA.workers.dev PASTA_VAZIA
Gera `public/` (4 arquivos e `_headers`) e `wrangler.jsonc` para um Worker só de arquivos estáticos. Não
publica nada. Falta validar com o `wrangler`. O endereço precisa servir só esta página.

## Como funciona
- A posição é o número de grafemas antes do acorde (`Intl.Segmenter`); cada linha e acorde tem um ID.
- As sílabas vêm de regra ortográfica do português (`core.js`). É ajuda para mirar, pode errar, e não
  vem do áudio. Nenhum acorde é colocado sozinho.
- Duplicata: artista + título + versão, sem acento, caixa e pontuação. Importar igual é ignorado;
  importar diferente pergunta antes de substituir.
- JSON é o formato fiel (IDs, conferência, consultas). ChordPro perde a marca de conferida e troca
  colchetes da letra por parênteses.

## Testar
    node --test editor/core.test.mjs
    node editor/e2e.mjs       # Chrome com --remote-debugging-port=9222; contexto descartável
    node editor/safari.mjs    # macOS, "Permitir Automação Remota" ligado no Safari
Nenhum dos testes usa a internet. Os endereços `github.io` e o "exclusivo" são respondidos pelo próprio teste.

## Limites
- Os dados ficam num navegador só, sem criptografia. Limpar os dados do site apaga tudo: exporte.
- No Chrome: mouse, teclado e toque emulado. No Safari 27.3: os controles são acionados por script, então
  mouse, teclado e toque reais nele não foram testados.
- Falta testar em celular de verdade, Firefox e leitor de tela.
- Cada sílaba é uma parada de Tab, o que cansa em música longa.
- Não funciona sem internet depois de publicado (não há service worker).

## Direito autoral
Os testes usam só frases inventadas e acordes de exercício. Não coloque no repositório letra, cifra, áudio
ou melodia de terceiros.
