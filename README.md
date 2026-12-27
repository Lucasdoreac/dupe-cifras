# Cifras de DUPÊ

Página de fã: vídeo original de cada música, letra e acordes para tocar junto. Letra e acordes foram tirados por programa e
ainda não foram conferidos de ouvido. As músicas são de quem as compôs. Quer retirar algo? Abra uma issue.

Desenhos dos acordes a partir de [chords-db](https://github.com/tombatossals/chords-db) (MIT).

## Letras (27/12/2026)
- **149 das 150 páginas têm letra**, igual, verso a verso, à que já está no [Cifrador](https://lucasdoreac.github.io/cifrador/). São 5.454 versos.
- **Sem letra, uma só:** `dupe-fazendo-intervencao-poetica-no-onibus-com-o-coletivo-capitaes-da-areia`. É fala de um grupo na rua. O que existe
  dela é uma transcrição de programa, com trechos sem sentido e vozes de outras pessoas; não é texto do autor e não foi publicada.
- **Autorização:** o Hako declarou que todas as letras estão autorizadas e pediu todas aqui. É a palavra dele; nenhum documento foi conferido. Quer
  retirar algo? Abra uma issue.
- **Acordes:** os mesmos de antes, agora sobre a sílaba.
- **Vídeos:** 25 páginas corrigidas pelos links já conferidos no Cifrador: 15 não tinham vídeo e 10 abriam a versão errada ou o canal de outra pessoa.

A letra vem das fichas do Cifrador; não se edita nas páginas. Para atualizar e conferir (Node 24):

    node ferramentas/letras.mjs PASTA_DO_CIFRADOR
    CIFRADOR=PASTA_DO_CIFRADOR node --test testes/letras.test.mjs

Sem `CIFRADOR`, o teste compara cada página com `letras.json`, que guarda contagem e SHA-256 de letra e acordes.

## Endereço canônico (27/12/2026)
O catálogo, editor e novas contribuições pertencem ao único produto Cifrador. As 150 URLs históricas e o índice redirecionam para a ficha correspondente em https://lucasdoreac.github.io/cifrador/?artista=dupe. O HTML anterior fica como fallback histórico; não é fonte de novas edições. A lista de migração está em ferramentas/mapa-legado.json.
