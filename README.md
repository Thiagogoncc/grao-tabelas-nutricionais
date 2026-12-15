# Tabelas nutricionais da Grão Nutriworld

Página onde o cliente pesquisa um produto da loja e vê a foto do produto e a tabela nutricional. É a página que abre pelo QR code da etiqueta.

## Como funciona

1. A cada 10 minutos, o GitHub roda sozinho o programa da pasta `sync`.
2. Ele lê a loja (graonutriworld.com.br): todos os produtos, as fotos de cada um e as categorias do menu.
3. Ele olha cada foto nova e descobre sozinho qual é a tabela nutricional (lendo o texto da imagem). O nome do arquivo não importa.
4. Ele grava o resultado em `site/dados.js` e monta a página publicada, `site/index.html`, já com os produtos dentro dela. Assim a lista aparece na hora, sem esperar outro arquivo.
5. Só quando algo mudou de verdade (produto novo, foto nova, tabela encontrada, categoria nova) ele salva uma versão nova. Se nada mudou, nada é salvo.

Observação: o GitHub pode atrasar a rodada alguns minutos nos horários de muito movimento. Então uma mudança na loja aparece na página em cerca de 10 a 20 minutos, às vezes um pouco mais.

Nada disso tem custo: não usa token, chave nem serviço pago.

## Como colocar uma tabela nova

1. Na loja (painel da Nuvemshop), abra o produto.
2. Suba a foto da tabela nutricional na galeria de fotos do produto. Qualquer nome de arquivo serve.
3. Deixe a foto do produto como a primeira da galeria. A primeira foto é sempre a foto do produto na página; a tabela pode ficar em qualquer outra posição.
4. Pronto. Na próxima rodada a tabela aparece na página.

Dica: a tabela precisa estar legível. Arte com letra muito pequena pode ir para a lista de revisão (veja abaixo) em vez de aparecer sozinha.

## As listas que você pode olhar

- `sync/estado/pendentes.json`: produtos que ainda não têm tabela nutricional na galeria da loja. Cada um mostra o nome e desde quando está sem tabela. A cada rodada o sistema confere de novo; quando a tabela aparece, o produto sai da lista sozinho.
- `sync/estado/revisao.json`: fotos em que o sistema ficou em dúvida (por exemplo, letra pequena demais). Uma foto em dúvida nunca aparece como tabela, para não mostrar coisa errada ao cliente. A melhor solução é subir a mesma tabela em tamanho maior na galeria do produto.

## Como forçar uma rodada agora

1. Abra o repositório no GitHub.
2. Clique em **Actions**.
3. Clique em **Tabelas nutricionais** (na lista da esquerda).
4. Clique em **Run workflow** e depois no botão verde **Run workflow**.

Em cerca de 2 minutos a rodada termina.

## Quais produtos entram

Entram todos os produtos da loja, menos os que estão nas categorias da lista `excluirCategoriasRaiz` do arquivo `sync/config.json`. Hoje a lista é:

```
"excluirCategoriasRaiz": ["Suplementos", "Receitas"]
```

Também ficam fora produtos com nome de suplemento (vitamina, cápsula, whey, creatina, colágeno, pré-treino, gainer, termogênico) e produto que não está em nenhuma categoria.

**Para incluir os suplementos de novo:** abra `sync/config.json` no GitHub (clique no arquivo e depois no lápis), apague `"Suplementos", ` da lista, deixando `["Receitas"]`, e clique em **Commit changes**. Na próxima rodada eles aparecem.

As categorias do filtro da página são as mesmas da loja. Categoria nova criada na loja aparece sozinha; categoria apagada ou vazia some sozinha. A lista `vitrines` do mesmo arquivo diz quais nomes são vitrines (Mais Vendidos, Queridinhos) e não categorias de verdade.

## Proteções

- Se a loja não responder, o sistema tenta de novo algumas vezes antes de desistir.
- Se a leitura da loja vier vazia, com erro, ou com bem menos produtos que na rodada anterior (menos de 80%), a rodada para sem mudar nada. A página continua mostrando o que já estava.
- Produto que some da loja só sai da página depois de 3 rodadas seguidas sem aparecer (cerca de 30 minutos). Isso evita sumir com tudo por uma falha passageira da loja.
- O arquivo da página nunca é gravado pela metade.

## Se algo falhar

O GitHub manda um e-mail quando uma rodada falha, e o item aparece em vermelho em **Actions**.

1. Uma falha isolada não é problema: a próxima rodada (10 minutos depois) tenta de novo, e a página continua com os dados da última rodada boa.
2. Se ficar vermelho por mais de uma hora, abra a rodada em **Actions**, clique em **Rodada** e veja a última mensagem.
   - "TRAVA": a loja devolveu poucos produtos ou nenhum. Confira se a loja está no ar. Se você tirou muitos produtos da loja de propósito, libere uma vez: apague o arquivo `sync/estado/contagem.json` no GitHub e rode de novo (Run workflow).
   - "HTTP 403", "HTTP 429" ou "fetch failed": problema de conexão com a loja. Normalmente passa sozinho.
3. Se o GitHub desligar o agendamento (acontece depois de 60 dias sem nenhuma atividade no repositório), entre em **Actions**, clique em **Tabelas nutricionais** e em **Enable workflow**. O sistema faz um pequeno salvamento automático todo dia 1º de cada mês para isso não acontecer.

## Pastas

- `site/`: a página publicada (Cloudflare Pages).
- `sync/`: o programa que lê a loja e acha as tabelas. `sync/estado/` é a memória dele (não apague).
- `.github/workflows/sync.yml`: o agendamento de 10 minutos.

Para rodar no computador: `cd sync`, `npm ci`, depois na pasta principal `node sync/sync.mjs`. Testes: `cd sync` e `node --test`.

## A página publicada

- Não edite `site/index.html` nem `site/_headers`: os dois são gerados. Para mudar a página, edite `site/index.template.html`, `site/estilo.css`, `site/app.js` ou `site/cabeca.js` e rode `node sync/build.mjs` (a rodada de 10 minutos também roda).
- `site/_headers.template` vira `site/_headers` com as regras de segurança da Cloudflare Pages. A proteção só aceita o código que está dentro da página; por isso o `_headers` precisa ser gerado de novo sempre que o código muda (o `build.mjs` faz isso).
- `onest-latin.woff2` e `logo.webp` ficam guardados no navegador por 1 ano. Para trocar o logo, use um nome de arquivo diferente.

