# Meu buscador de cifras

Editor e buscador genérico, independente das páginas do site. Guarda só o que a pessoa digitar ou importar,
no `localStorage` do navegador dela. Não baixa, não busca e não envia conteúdo: a política de segurança da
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
    node editor/e2e.mjs      # precisa de Chrome com --remote-debugging-port=9222; usa contexto descartável

## Limites
- Os dados ficam num navegador só. Limpar os dados do site apaga tudo: exporte.
- Publicado no GitHub Pages, o armazenamento é da origem `usuario.github.io`, legível por outras páginas
  da mesma conta.
- Testado só no Chrome, com toque emulado. Falta testar em celular de verdade, Safari, Firefox e leitor de tela.
- Cada sílaba é uma parada de Tab, o que cansa em música longa.
- Não funciona sem internet depois de publicado (não há service worker).

## Direito autoral
Os testes usam só frases inventadas e acordes de exercício. Não coloque no repositório letra, cifra, áudio
ou melodia de terceiros.
