# Sincronizador de produção (14/12/2026, 16:45)

## Em uma frase
A rodada de 10 minutos lê a loja inteira (produtos, fotos e a árvore completa de categorias), acha as tabelas nas fotos novas e regrava `site/dados.js` só quando algo visível mudou. Tem trava contra publicar dado ruim e nunca grava arquivo pela metade.

## O que mudou nesta etapa
- **Árvore de categorias completa** (`catalogo.mjs › lerArvore`): candidatos = o menu da loja (na ordem) + as categorias do sitemap (a Nuvemshop marca categoria com `changefreq daily` e `priority 0.75`). Cada página de categoria dá o nome e o pai (breadcrumb do JSON-LD), quantos produtos tem (`LS.productsCount`) e os ids (`data-product-id`, com `?page=N` até fechar a contagem). Página sem `LS.category` fica fora (Receitas é página de texto; 12.12 e Black November estão escondidas ou vazias). Categoria nova entra sozinha; categoria que some ou esvazia sai sozinha. O UCP não traz categoria (conferido no `tools/list` e na resposta).
- **`window.CATEGORIAS` e `cats`** como no CONTRATO-CATEGORIAS: id = caminho da categoria na loja (`granel`, `granel/oleaginosas`), pai, grupo, total (só categoria com produto incluído; subcategoria conta no pai), ordem do menu e depois a do sitemap. `grupo: "loja"` = categoria do menu que não é vitrine; `"destaque"` = vitrine do menu (lista `vitrines` do config: Mais Vendidos, Queridinhos) e toda categoria fora do menu.
- **`sync/config.json`**: `excluirCategoriasRaiz: ["Suplementos", "Receitas"]` e `vitrines`. Produto com QUALQUER categoria raiz excluída fica fora (a regra do dono: suplemento nunca, mesmo estando também em A Granel). Continua o filtro por nome de suplemento.
- **Só entra quem está em alguma categoria do menu.** Mercearia existe na loja mas não está no menu; os 30 produtos que só estão nela (molhos Mrs Taste, própolis, adoçante, óleo de coco, vinagre, mel) eram todos sem tabela e ficam fora, como na decisão do dono de 14/12. Os de Mercearia que também estão em A Granel entram, e Mercearia aparece como `destaque`. Para incluir Mercearia: pôr no menu da loja.
- **Etiqueta (`categoria`)**: entre as raízes do menu do produto, a mais específica (menos produtos na loja).
- **`dados.js` sem data**: saiu o `ATUALIZADO_EM`. Saída ordenada (nome, depois id) e estável: mesma entrada, mesmos bytes. `pendentes.json` perdeu `ultimaChecagem` e `tentativas` (mudariam a cada rodada e gerariam 144 commits por dia); ficou `slug`, `nome`, `primeiraVez`. Os arquivos de estado são gravados com as chaves em ordem.
- **Segurança**: catálogo vazio, com erro, UCP com menos de 80% do `total_count`, ou produtos na loja, incluídos ou categorias abaixo de 80% da rodada anterior (`estado/contagem.json`) = sai com erro sem escrever nada. Produto que some fica até 3 rodadas seguidas ausente (`estado/ausentes.json`). Rede: 3 novas tentativas na loja (5, 15 e 30 s). Toda escrita vai para um arquivo temporário e é renomeada.
- **Idioma do OCR**: o `tesseract.js` baixava o português toda vez e, numa falha de rede dele, o processo caía sem chance de tentar de novo (aconteceu na 1ª rodada de hoje). Agora `garantirIdioma` baixa uma vez para `sync/.tessdata` (4 tentativas) e o workflow guarda essa pasta no cache.
- **Workflow** `.github/workflows/sync.yml`: a cada 10 minutos + `workflow_dispatch`, `concurrency` sem cancelar, Node 24, `npm ci` com cache, cache do idioma, `contents: write`, commit como `github-actions[bot]` só se `site/dados.js` ou `sync/estado/` mudou, mensagem da linha `RESUMO=` (ex.: "Atualiza: 1 tabela encontrada"), `git pull --rebase` antes do push (3 tentativas). Dia 1 de cada mês grava `.keepalive`. Rodada com erro = passo vermelho (`shell: bash` liga o pipefail, o `tee` não esconde o erro). O rascunho antigo `sync/sync.yml` foi apagado.
- `README.md` para o dono e `.gitignore` (node_modules, .tessdata, saida, _probe, rodada.log, temporários).

## Rodada de produção (local, ponta a ponta)
| Medida | Valor |
|---|---|
| Produtos na loja (UCP) | 440 |
| Incluídos no `dados.js` | **374** (A Granel 250, Temperos 67, Chás 13, Snacks Premium 44) |
| Com tabela | 356 |
| Pendentes (`pendentes.json`) | 18 |
| Em revisão (`revisao.json`) | 10 imagens |
| Fora | 34 com categoria excluída (Suplementos), 30 só fora do menu (Mercearia), 2 sem nenhuma categoria |
| Categorias na árvore (com produto) | **34** (13 loja, 21 destaque), de 42 categorias lidas na loja |
| Rodada normal (nada novo) | 97 a 99 segundos (cerca de 85 requisições na loja a 1 por segundo) |
| Rodada com 54 imagens novas | 428 segundos (1ª rodada, imagens dos produtos de Mercearia) |
| `dados.js` | 291.576 bytes; 37.539 com gzip; 30.069 com brotli |
| Estabilidade | 3 rodadas seguidas sem mudança: `mudou: false`, mesmo MD5 do `dados.js` |

Árvore (ordem do menu): A Granel (Mais Vendidos, Queridinhos da Grão, Oleaginosas, Frutas Secas e Desidratadas, Farinhas e Fibras, Grãos e Sementes, Café da Manhã); Temperos (Mais Vendidos, Especiarias, Caldos e Mix Culinários, Seleção Especial de Temperos); Chás; Snacks Premium; e os destaques Mercearia (Mais Vendidos, Doces, Barrinhas e Biscoitos), Seleção Grão Nutri Pra Você, Cliente Vip, Chips Selecionados, Drageados, 8 categorias "Ingredientes ..." das receitas, Opções sem Adição de Açúcar, Opções Baixo Teor de Açúcar, Bem-vindo à Grão, Morango Drageado. Suplementos não aparece porque nenhum produto dele entra.

Conferência com o site: nas 42 categorias lidas, a quantidade de ids bateu com o `LS.productsCount` da loja (nenhum aviso). Por amostra, 14 produtos espalhados: as categorias de cada um no `dados.js` estão todas no bloco `categories` da página do produto (14 de 14). O que só o site tem são categorias escondidas ou vazias (Snacks da Torcida, Especial Dia das Mães, Black November, Arraiá da Grão), fora do menu e do sitemap.

Regra dos 3 ausentes, ao vivo: ao tirar os 30 de Mercearia, eles ficaram nas rodadas 1 e 2 (`mantidosAusentes: 30`, `dados.js` igual) e saíram na 3ª ("Atualiza: 30 produtos sairam, categorias").

## Testes (`cd sync && node --test`): 10 de 10 passando
Exclusão por categoria raiz (e fora do menu), árvore com pai e grupo, categoria nova e removida, trava dos 80% (vazio, menor, erro: nenhum arquivo muda; 80% exato passa), ausência em 3 rodadas (o contador zera quando volta), bytes iguais com entrada em outra ordem e sem carimbo de hora (nenhum `.tmp` sobrando), pendente que ganha tabela (os outros não mudam), incerta vai para revisão, leitura do HTML (menu, sitemap, página de categoria, paginação com loja falsa) e a regra do OCR.

## O que NÃO deu para provar
- **Não rodei o workflow no GitHub** (não existe repositório; `act` não está instalado). Validei o YAML com `js-yaml` (gatilhos, concurrency, permissões, passos) e a lógica por leitura. Não provei: o push com o `GITHUB_TOKEN`, o `.keepalive` no dia 1, o cache do idioma, nem que o Cloudflare Pages publica o commit do bot (deve, o Pages escuta qualquer push pelo app do GitHub).
- **Duas das 9 rodadas locais saíram com erro** (código 1, 245 s e 90 s) e nada foi escrito (a trava funcionou: o contador de ausentes não andou). A saída de erro dessas duas foi descartada, então a causa exata não ficou registrada; a rede desta máquina teve falhas de conexão com a loja hoje (um "Connect Timeout" e um "fetch failed" do idioma do OCR). As 5 rodadas seguintes, com log, deram 0 erro. No GitHub uma falha isolada só deixa aquela rodada vermelha (e-mail ao dono) e a seguinte tenta de novo.
- Tempo no GitHub: estimo 2 a 3 minutos por rodada. Público: grátis. Privado: a cada 10 minutos daria perto de 13.000 minutos por mês, muito acima dos 2.000 grátis. **O repositório tem de ser público.**
- O GitHub atrasa agendamentos nos horários cheios; "a cada 10 minutos" pode virar 15 a 25.

## Riscos e efeitos colaterais
- `pendentes.json` mudou de formato; o `dados.js` não tem mais `ATUALIZADO_EM` (o `app.js` não o lê). O `id` das categorias é o caminho da loja (`granel/oleaginosas`), não `a-granel/...` como no exemplo do contrato.
- Há três "Mais Vendidos" (A Granel, Temperos, Mercearia), cada um com o seu pai, todos destaque. Se a página listar os destaques sem o pai, o nome repete.
- A leitura da árvore depende de marcas do HTML da Nuvemshop (`js-nav-desktop-list`, `LS.category`/`LS.productsCount`, breadcrumb JSON-LD) e do formato do sitemap. Se o tema mudar e a leitura falhar em massa, a trava dos 80% para a rodada sem publicar. Mudança menor que 20% de uma vez passa direto.
- Produto que passa para Suplementos ainda fica 2 rodadas (cerca de 20 minutos) na página, pela regra dos 3 ausentes.
- Os arquivos de estado foram regravados pela rodada de produção (chaves em ordem, `contagem.json` e `ausentes.json` novos). Cópia de antes: `C:\Users\thiag\AppData\Local\Temp\claude\a6e79855c8f7bb4a\5b6092b6-cbcd-4e65-9864-cfccfc4961c0\scratchpad\estado-antes`.
- `sync/node_modules` foi instalado aqui (`npm ci`) e `sync/.tessdata` baixado; os dois estão no `.gitignore`.

---

# Classificador de foto das tabelas nutricionais (14/12/2026)

## Em uma frase
O sistema descobre sozinho, olhando a imagem e lendo o texto dela (OCR em português, offline e grátis), qual foto da galeria de cada produto é a tabela nutricional. Sem depender do nome do arquivo, sem token e sem IA paga. No catálogo inteiro achou 358 tabelas e não mostrou nenhuma foto de produto como tabela.

## Resultado medido
| Medida | Valor |
|---|---|
| Conjunto rotulado à mão (eu olhei cada imagem) | 187 imagens: todas as galerias de 40 produtos + 60 imagens sorteadas do resto |
| Tabelas reais no conjunto | 60 |
| Verdadeiros positivos | 60 |
| Falsos positivos (foto de produto mostrada como tabela) | **0** |
| Falsos negativos | 0 |
| Incertas | 0 |
| Precisão | 100% |
| Cobertura | 100% |
| Catálogo inteiro: imagens classificadas | 1.197 (375 produtos permitidos) |
| Catálogo inteiro: tabelas aceitas | 358, **todas conferidas por mim nos mosaicos: 0 erro** |
| Catálogo inteiro: incertas (vão para revisão) | 10, todas são tabelas de verdade com letra pequena (o erro é do lado seguro) |
| Produtos com tabela / pendentes | 357 ok, 18 pendentes (10 por causa das incertas, 8 sem nenhuma tabela na galeria) |

Por categoria na rodada completa: A Granel 235 de 250, Temperos 64 de 67, Chás 13 de 13, Snacks Premium 45 de 45.

Arquivos: `saida/rotulos.json` (os rótulos), `saida/acerto.json` (matriz e erros), `saida/relatorio-completo.json`, `saida/mosaicos/` (as grades que eu olhei: `lote-*.png` são os 187 rotulados, `prev-tabela-*.png` são todas as tabelas aceitas no catálogo, `incertas-final.png`, `amostra-a.png` e `amostra-pendentes.png`).

## Método
1. `catalogo.mjs` lê o catálogo pelo protocolo UCP da própria loja (`search_catalog`, 50 por página, 9 páginas) e as páginas de categoria do menu (o UCP não traz categoria; o id do produto vem em `data-product-id`). Entram só A Granel, Temperos, Chás e Snacks Premium; quem aparece em Suplementos fica fora mesmo que esteja em outra categoria, e nome com vitamina, cápsula, whey, creatina, colágeno, pré-treino, gainer ou termogênico também. Resultado: 441 produtos na loja, 375 permitidos, 34 de Suplementos fora, 32 sem nenhuma das 4 categorias fora (molhos Mrs Taste, óleo de coco, própolis, vinagre, mel). Tudo em fila de 1 requisição por segundo, User-Agent honesto, JSON só com `JSON.parse`.
2. Conferi a ordem da galeria: em 20 produtos sorteados, a 1ª mídia do UCP é a `og:image` da página e a ordem do UCP é a mesma da galeria da loja (20 de 20).
3. `classificar.mjs` baixa a versão `-1024-1024.webp` do CDN (até 4 em paralelo), mede pixels com `sharp` e lê o texto com `tesseract.js` (idioma `por`).
4. Rotulei à mão as 187 imagens abrindo os mosaicos, comparei com o classificador, ajustei a regra e medi de novo (rodadas abaixo). Depois apliquei ao catálogo inteiro e olhei TODAS as 358 tabelas aceitas e as 10 incertas.

## Regra do classificador
Termos procurados no texto lido (sem acento, tolerante a erro comum de OCR): título "Informação nutricional"; energia ("Valor energético", kcal, kJ); e 10 nutrientes: carboidrato, proteína, gordura, sódio, fibra, açúcar, porção, %VD, trans, saturada. Os 4 essenciais são carboidrato, proteína, gordura e sódio.

Pixels decidem se a imagem é ARTE (cartão desenhado, poucas cores chapadas: as 4 cores dominantes ocupam 38% ou mais da imagem) ou FOTO.
- Arte vira **tabela** se: (A) título ou energia + os 4 essenciais + 6 termos; ou (B) título E energia + 3 essenciais + 6 termos; ou (C) 3 essenciais + porção + %VD + 9 termos. `metodo: "pixel+ocr"`.
- Foto (por exemplo o verso da embalagem fotografado) só vira tabela com a leitura inteira: título, energia, os 4 essenciais e 8 termos. `metodo: "ocr-foto-embalagem"` (nenhuma no catálogo hoje).
- Algum sinal de tabela sem fechar a regra: **incerta** (nunca vira tabela nem foto sozinha, vai para `estado/revisao.json`).
- Nada disso: **produto**.
- Duas leituras: a 1ª em tons de cinza; se ela achou algum termo e não fechou a regra, uma 2ª leitura reforçada (2 vezes maior, contraste esticado, cores invertidas quando o fundo é escuro) e os termos das duas se somam.
- A foto do produto na página é SEMPRE a 1ª da galeria; as tabelas são as outras imagens classificadas como tabela (cada imagem entra uma vez só). Se a 1ª foto parecer tabela, vai para revisão.

Sinais de pixel que medi e NÃO usei para decidir: proporção de branco, saturação e densidade de borda se sobrepõem demais entre tabela e foto nesta loja (as tabelas são cartões vermelhos, pretos, rosa e amarelos, nada de fundo branco), e o detector de linhas horizontais deu 0 em quase tudo na miniatura de 256 px. Ficam gravados em `medidas` só como informação.

## Rodadas de ajuste (conjunto rotulado de 187 imagens, 60 tabelas)
| Rodada | Mudança | VP | FP | FN | Incertas |
|---|---|---|---|---|---|
| 1 | Regra A, 1 leitura | 57 | 0 | 0 | 3 |
| 2 | + regra B (o OCR perdeu "Sódio" ou "Proteínas") | 59 | 0 | 0 | 1 |
| 3 | + regra C e a separação arte/foto | 60 | 0 | 0 | 0 |
| 4 | + 2ª leitura reforçada (rodada final, catálogo inteiro) | 60 | 0 | 0 | 0 |

No catálogo inteiro a rodada 2 deixava 32 incertas e 1 tabela perdida como produto (Açaí desidratado: o OCR quase não leu a letra branca no vermelho); a rodada 3 deixou 19 incertas; a 4 deixou 10 e a tabela do açaí virou incerta (lado seguro).

## Tempo e custo
- Rodada completa do zero (1.197 imagens, OCR com 4 trabalhadores neste PC de 8 núcleos): 25,6 minutos, 0 erro.
- Rodada normal de 1 hora (cache cheio, nenhuma imagem nova): 41,5 segundos, cerca de 34 requisições à loja (catálogo + páginas de categoria). O catálogo inteiro é lido toda hora porque o UCP já traz a galeria de todos, então os pendentes são rechecados sempre.
- Imagem nova: 2,5 a 7 segundos cada no PC (no GitHub deve ser um pouco mais lento; não medi lá).
- GitHub Actions (rascunho `sync.yml`, não publicado): estimo 2 minutos por rodada (checkout, Node, `npm ci` com sharp e tesseract.js, rodada), cerca de 1.450 minutos por mês. Repositório PÚBLICO: grátis e sem limite. Repositório PRIVADO: o grátis é 2.000 minutos por mês, fica perto do limite; por isso recomendo o repositório público (o `dados.js` já é público de qualquer forma). Para o GitHub nunca fazer a classificação inicial de 25 minutos, suba o `estado/imagens.json` desta rodada junto.
- Nenhum token, nenhuma API paga, nenhuma chave.

## Pendentes
`estado/pendentes.json` guarda cada produto sem tabela (primeira vez, última checagem, tentativas). Toda rodada relê a galeria de todos; quem ganhou tabela sai da lista e vira `ok` sem mexer no resto (provado em `sync.test.mjs` com uma loja falsa: `node --test`, 3 testes passando). Produto que saiu da loja ou da categoria sai da lista. A imagem nunca é classificada duas vezes (`estado/imagens.json`, chave = `base`; a versão da regra força reclassificar só se a regra mudar).

## Amostra de 20 produtos (`site/dados.js`, gerado com `--amostra 20`)
17 com a tabela achada sozinha, 3 pendentes de verdade. Conferi olhando cada um (`saida/mosaicos/amostra-a.png`): a foto é a 1ª da galeria e a tabela é do mesmo produto (a miniatura dentro do cartão e o nome nos cartões amarelos batem). Todas as 111 URLs que a página vai montar (480, 640 e 1024 de cada imagem) responderam 200 no CDN.
- A Granel: Castanha De Caju W1 Torrada Sem Sal, Amendoim Torrado Meia Banda Sem Sal, Leite De Coco Em Pó, Tâmara S/ Caroço (tabela amarela), Morango Liofilizado 1kg, Chips De Kiwi 1kg.
- Snacks Premium 100 g: Chips De Kiwi Liofilizado Premium, Mix Drageado Gianduia e Avelã, Drageado De Damasco Café e Laranja (tabela preta), Mix Morango Liofilizado Drageado Pink (tabela rosa).
- Temperos: Páprica Doce, Chimichurri Com Alho, Tempero Limão e Orégano, Cominho Moído Premium.
- Chás: Camomila Flores, Chá Verde Tradicional (tabela amarela), Hibisco Em Flores.
- Pendentes (sem tabela na galeria, conferido olhando): Tempero Ana Maria Sem Sódio (1 foto só), Granola Premium Zero Com Morango e Kiwi, Chips De Banana Com Páprica.

## O que NÃO deu para provar
- As 829 imagens classificadas como "produto" no catálogo inteiro: olhei as 127 do conjunto rotulado e as 7 em que o OCR achou algum termo; as outras não olhei uma a uma. Se uma tabela não teve NENHUM termo lido, ela foi para "produto" e o produto fica pendente (erro do lado seguro, nunca do lado inaceitável).
- Sabor/variação: confiro que a tabela está na galeria do produto, não que os números são daquele sabor. Se o dono subir a tabela de outro sabor na galeria, ela aparece. A miniatura dentro do cartão bateu em todos os 20 que olhei.
- Tabela fotografada no verso da embalagem: a regra existe e é mais dura, mas não há nenhuma no catálogo hoje para medir.
- Não rodei o `sync.yml` no GitHub (não criei repositório, como pedido); tempo e minutos lá são estimativa.
- O `tesseract.js` baixa o idioma `por` da internet (jsdelivr) toda vez que precisa ler imagem nova; não fica em cache no disco nesta versão. Se esse endereço cair, a rodada com imagem nova falha (a imagem fica para a rodada seguinte, nada errado aparece).

## Riscos e efeitos colaterais
- **O CDN recusa gerar o webp de algumas imagens grandes** (403 em `-1024-1024.webp`, `-640-0.webp` e `-480-0.webp`; o `.png` funciona). Hoje são 2 imagens no catálogo permitido, e uma é a FOTO PRINCIPAL de "Farinha De Batata Doce". Nesse caso o `dados.js` leva na foto `"webp": false` e `"url"` (a URL pronta da loja, que funciona). A página precisa usar `url` quando `webp` for `false`. Tabela sem webp nunca é aceita. Nenhum dos 20 da amostra tem isso.
- As tabelas da loja seguem poucos modelos (cartão vermelho, preto, rosa, verde e amarelo). Um modelo muito diferente (letra fina sobre foto, tabela girada, inglês) tende a cair em incerta ou pendente, nunca em tabela errada.
- 10 tabelas verdadeiras ficam em revisão por letra pequena (Pingo de Chocolate, Canela em Pau, Blueberry, Milho Torrado, Açaí em Pó, Biscoito Cookies de Chocolate e Linhaça, Tâmara com Caroço, Pimenta Preta Moída, Castanha de Caju com Mel, Drageado Açaí). O dono pode subir a mesma arte em resolução maior ou aprovar pela revisão.
- `--amostra 20` reescreve `site/dados.js` só com os 20; a rodada normal reescreve com todos. Durante este trabalho um Snack saiu da loja entre duas rodadas (375 para 374 produtos), e a lógica de tirar da lista funcionou.
- Fora de `sync/` só escrevi `site/dados.js`. As imagens baixadas para a pesquisa ficaram na pasta temporária da sessão, fora do projeto; em `sync/saida/` há mosaicos de depuração (85 MB) e a pesquisa (`_probe/`), ambos no `.gitignore`.
