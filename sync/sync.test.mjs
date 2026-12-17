// Testes sem rede (loja falsa): node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { rodada, lerDadosJs, conferirCatalogo } from "./sync.mjs";
import { decidir, lerTermos } from "./classificar.mjs";
import { filtrar, lerPaginaCategoria, linksDoMenu, categoriasDoSitemap, lerArvore, ESPERAS } from "./catalogo.mjs";

const CDN = "https://acdn-us.mitiendanube.com/stores/007/024/238/products/";
const img = (n) => `${CDN}${n}-1024-1024.png`;
const CONFIG = { excluirCategoriasRaiz: ["Suplementos", "Receitas"], vitrines: ["Mais Vendidos", "Queridinhos"] };

// Classificador falso: o nome diz o que a imagem e (so neste teste). Conta quantas vezes foi chamado.
function classificadorFalso() {
  const chamadas = [];
  const fn = async (url) => {
    chamadas.push(url);
    const tipo = /tab/.test(url) ? "tabela" : /duvida/.test(url) ? "incerta" : "produto";
    return { tipo, confianca: tipo === "tabela" ? 0.97 : 0.9, metodo: "teste", webp: true, w: 800, h: 1000 };
  };
  return { fn, chamadas };
}
// Arvore falsa: [id, nome, pai, menu, [ids de produto]]
function arvore(linhas) {
  return { cats: new Map(linhas.map(([id, nome, pai, menu, ids], ordem) => [id, { id, nome, pai, menu, ordem, ids: new Set(ids) }])) };
}
const ARV = () => arvore([
  ["granel", "A Granel", null, true, ["1", "2", "5"]],
  ["granel/mais-vendidos", "Mais Vendidos", "granel", true, ["1"]],
  ["granel/oleaginosas", "Oleaginosas", "granel", true, ["1", "2"]],
  ["temperos", "Temperos", null, true, ["3"]],
  ["suplementos", "Suplementos", null, true, ["4", "5"]],
  ["cliente-vip", "Cliente Vip", null, false, ["2"]],
]);
const ucp = (id, imagens) => ({ id, slug: `p-${id}`, nome: `Produto ${id}`, urlLoja: `https://loja/produtos/p-${id}/`, imagens });
// Catalogo como o lerCatalogo devolve, a partir da arvore e dos produtos da loja.
const catalogo = (produtos, arv = ARV()) => ({ ...filtrar(produtos, arv, CONFIG), arvore: arv, totalLoja: produtos.length, lidosUcp: produtos.length });
const base3 = () => [ucp("1", [img("a-foto"), img("a-foto2")]), ucp("2", [img("b-foto"), img("b-tab")]), ucp("3", [img("c-foto"), img("c-tab")])];
function pasta() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tabelas-"));
  const configArq = path.join(dir, "config.json");
  fs.writeFileSync(configArq, JSON.stringify(CONFIG));
  return { estadoDir: path.join(dir, "estado"), siteArq: path.join(dir, "site", "dados.js"), configArq };
}
const lerEstado = (p, n) => JSON.parse(fs.readFileSync(path.join(p.estadoDir, n), "utf8"));

test("exclusao por categoria raiz: suplemento fica fora, mesmo estando tambem em A Granel", () => {
  const r = filtrar([...base3(), ucp("4", [img("d")]), ucp("5", [img("e")]), ucp("6", [img("f")])], ARV(), CONFIG);
  assert.deepEqual(r.permitidos.map((p) => p.id), ["1", "2", "3"]);
  assert.equal(r.fora.categoriaExcluida, 2);
  assert.equal(r.fora.semCategoria, 1);
  // so numa categoria fora do menu (vitrine): fica fora
  const arv = ARV(); arv.cats.get("cliente-vip").ids.add("7");
  assert.equal(filtrar([ucp("7", [img("g")])], arv, CONFIG).fora.foraDoMenu, 1);
  // sem a exclusao, os suplementos voltam
  assert.deepEqual(filtrar([ucp("4", [img("d")])], ARV(), { ...CONFIG, excluirCategoriasRaiz: ["Receitas"] }).permitidos.map((p) => p.id), ["4"]);
});

test("arvore: cats com o pai, etiqueta = raiz do menu, so entram as categorias do menu da loja (vitrine fora do menu some)", async () => {
  const p = pasta();
  await rodada({ lerCat: async () => catalogo(base3()), classificar: classificadorFalso().fn, ...p });
  const { produtos, categorias } = lerDadosJs(p.siteArq);
  const um = produtos.find((x) => x.id === "1");
  assert.deepEqual(um.cats, ["granel", "granel/mais-vendidos", "granel/oleaginosas"]);
  assert.equal(um.categoria, "A Granel");
  assert.deepEqual(categorias, [
    { id: "granel", nome: "A Granel", pai: null, grupo: "loja", total: 2 },
    { id: "granel/mais-vendidos", nome: "Mais Vendidos", pai: "granel", grupo: "loja", total: 1 },
    { id: "granel/oleaginosas", nome: "Oleaginosas", pai: "granel", grupo: "loja", total: 2 },
    { id: "temperos", nome: "Temperos", pai: null, grupo: "loja", total: 1 },
  ]);
  assert.ok(!produtos.some((x) => (x.cats || []).includes("cliente-vip")), "produto nao carrega categoria fora do menu");
});

test("categoria nova aparece e categoria removida some, sem mexer no codigo", async () => {
  const p = pasta(), c = classificadorFalso().fn;
  await rodada({ lerCat: async () => catalogo(base3()), classificar: c, ...p });
  const arv = ARV();
  arv.cats.delete("cliente-vip");
  arv.cats.set("chas", { id: "chas", nome: "Chás", pai: null, menu: true, ordem: 10, ids: new Set(["3"]) });
  const r = await rodada({ lerCat: async () => catalogo(base3(), arv), classificar: c, ...p });
  assert.equal(r.mudou, true);
  assert.match(r.resumo, /categorias/);
  const { categorias, produtos } = lerDadosJs(p.siteArq);
  assert.ok(categorias.some((x) => x.id === "chas" && x.total === 1));
  assert.ok(!categorias.some((x) => x.id === "cliente-vip"));
  assert.ok(!produtos.some((x) => x.cats.includes("cliente-vip")));
});

test("trava dos 80%: catalogo pequeno, vazio ou com erro nao escreve nada", async () => {
  const p = pasta(), c = classificadorFalso().fn;
  const muitos = Array.from({ length: 10 }, (_, i) => ucp(String(100 + i), [img(`x${i}-foto`), img(`x${i}-tab`)]));
  const arv = arvore([["granel", "A Granel", null, true, muitos.map((x) => x.id)]]);
  await rodada({ lerCat: async () => catalogo(muitos, arv), classificar: c, ...p });
  const antes = fs.readFileSync(p.siteArq, "utf8"), estAntes = fs.readFileSync(path.join(p.estadoDir, "pendentes.json"), "utf8");
  await assert.rejects(rodada({ lerCat: async () => catalogo(muitos.slice(0, 7), arv), classificar: c, ...p }), /TRAVA/);
  await assert.rejects(rodada({ lerCat: async () => catalogo([], arv), classificar: c, ...p }), /TRAVA/);
  await assert.rejects(rodada({ lerCat: async () => { throw new Error("HTTP 503"); }, classificar: c, ...p }), /503/);
  assert.equal(fs.readFileSync(p.siteArq, "utf8"), antes);
  assert.equal(fs.readFileSync(path.join(p.estadoDir, "pendentes.json"), "utf8"), estAntes);
  // 8 de 10 (80%) ainda passa
  await rodada({ lerCat: async () => catalogo(muitos.slice(0, 8), arv), classificar: c, ...p });
  assert.throws(() => conferirCatalogo({ lidosUcp: 50, totalLoja: 100, permitidos: [1], arvore: { cats: new Map() } }, null), /TRAVA/);
});

test("produto que some sai da pagina so depois de 3 rodadas seguidas ausente", async () => {
  const p = pasta(), c = classificadorFalso().fn;
  const todos = Array.from({ length: 6 }, (_, i) => ucp(String(i + 1), [img(`p${i}-foto`), img(`p${i}-tab`)]));
  const arv = arvore([["granel", "A Granel", null, true, todos.map((x) => x.id)]]);
  await rodada({ lerCat: async () => catalogo(todos, arv), classificar: c, ...p });
  const sem6 = todos.slice(0, 5);
  for (const [n, presente] of [[1, true], [2, true], [3, false]]) {
    await rodada({ lerCat: async () => catalogo(sem6, arv), classificar: c, ...p });
    assert.equal(lerDadosJs(p.siteArq).produtos.some((x) => x.id === "6"), presente, `rodada ${n}`);
  }
  assert.deepEqual(lerEstado(p, "ausentes.json"), {});
  // volta antes de 3 rodadas: o contador zera
  await rodada({ lerCat: async () => catalogo(todos, arv), classificar: c, ...p });
  await rodada({ lerCat: async () => catalogo(sem6, arv), classificar: c, ...p });
  await rodada({ lerCat: async () => catalogo(todos, arv), classificar: c, ...p });
  assert.deepEqual(lerEstado(p, "ausentes.json"), {});
});

test("mesma entrada, mesmos bytes (em qualquer ordem) e nenhum carimbo de hora", async () => {
  const p = pasta(), c = classificadorFalso().fn;
  await rodada({ lerCat: async () => catalogo(base3()), classificar: c, ...p, agora: new Date("2026-12-14T15:00:00Z") });
  const a = fs.readFileSync(p.siteArq);
  const r = await rodada({ lerCat: async () => catalogo(base3().reverse()), classificar: c, ...p, agora: new Date("2026-12-15T09:00:00Z") });
  assert.equal(r.mudou, false);
  assert.deepEqual(fs.readFileSync(p.siteArq), a);
  assert.doesNotMatch(a.toString(), /ATUALIZADO_EM/);
  const est = fs.readdirSync(p.estadoDir).map((n) => fs.readFileSync(path.join(p.estadoDir, n), "utf8")).join();
  await rodada({ lerCat: async () => catalogo(base3()), classificar: c, ...p, agora: new Date("2026-12-16T09:00:00Z") });
  assert.equal(fs.readdirSync(p.estadoDir).map((n) => fs.readFileSync(path.join(p.estadoDir, n), "utf8")).join(), est, "estado nao muda sozinho");
  assert.ok(!fs.readdirSync(path.dirname(p.siteArq)).some((n) => n.includes(".tmp")), "sem arquivo temporario sobrando");
});

test("produto pendente ganha a tabela, sai da lista e os outros nao mudam", async () => {
  const p = pasta(), c = classificadorFalso();
  const r1 = await rodada({ lerCat: async () => catalogo(base3()), classificar: c.fn, ...p, agora: new Date("2026-12-14T15:00:00Z") });
  assert.equal(r1.pendentes, 1);
  assert.deepEqual(lerEstado(p, "pendentes.json"), { 1: { slug: "p-1", nome: "Produto 1", primeiraVez: "2026-12-14T12:00:00-03:00" } });
  const d1 = lerDadosJs(p.siteArq).produtos;
  assert.equal(c.chamadas.length, 6);
  const novo = base3();
  novo[0].imagens.push(img("a-tab-nova"));
  const r2 = await rodada({ lerCat: async () => catalogo(novo), classificar: c.fn, ...p });
  assert.equal(r2.pendentes, 0);
  assert.equal(r2.resumo, "Atualiza: 1 tabela encontrada");
  assert.equal(c.chamadas.length, 7, "so a imagem nova e classificada");
  assert.deepEqual(lerEstado(p, "pendentes.json"), {});
  const d2 = lerDadosJs(p.siteArq).produtos;
  const a = d2.find((x) => x.id === "1");
  assert.equal(a.status, "ok");
  assert.equal(a.foto.base, `${CDN}a-foto`, "foto principal = 1a da galeria");
  assert.deepEqual(a.tabelas.map((t) => t.base), [`${CDN}a-tab-nova`]);
  for (const id of ["2", "3"]) assert.deepEqual(d2.find((x) => x.id === id), d1.find((x) => x.id === id));
});

test("imagem incerta nunca vira tabela e vai para revisao", async () => {
  const p = pasta(), c = classificadorFalso();
  const arv = arvore([["granel", "A Granel", null, true, ["9"]]]);
  const r = await rodada({ lerCat: async () => catalogo([ucp("9", [img("x-foto"), img("x-duvida")])], arv), classificar: c.fn, ...p });
  assert.equal(r.pendentes, 1);
  assert.deepEqual(lerEstado(p, "revisao.json")[`${CDN}x-duvida`].produtos, ["9"]);
});

test("leitura do HTML da loja: menu, sitemap e pagina de categoria", async () => {
  const menu = `<ul class="js-nav-desktop-list"><li><a class=" nav-list-link d-flex" href="https://graonutriworld.com.br/granel/">A Granel</a>
    <a class="nav-list-link " href="https://graonutriworld.com.br/granel/oleaginosas/">Oleaginosas</a>
    <a class="nav-list-link " href="https://graonutriworld.com.br/receitas">Receitas</a></ul>
    <a class="nav-list-link" href="#">A Granel</a><a class="nav-list-link" href="https://graonutriworld.com.br/granel/">x</a>`;
  assert.deepEqual(linksDoMenu(menu), ["granel", "granel/oleaginosas", "receitas"]);
  const sm = `<url><loc>https://graonutriworld.com.br/cliente-vip/</loc><changefreq>daily</changefreq><priority>0.75</priority></url>
    <url><loc>https://graonutriworld.com.br/tabela-x/</loc><changefreq>weekly</changefreq><priority>0.5</priority></url>
    <url><loc>https://graonutriworld.com.br/produtos/y/</loc><changefreq>daily</changefreq><priority>0.75</priority></url>`;
  assert.deepEqual(categoriasDoSitemap(sm), ["cliente-vip"]);
  const pag = (ids, qtd = 3) => `<script>LS.category = { id : 1, name : 'Oleaginosas' }; LS.productsCount = ${qtd};</script>
    <script type="application/ld+json" data-component="structured-data.page">{ "breadcrumb": { "@type": "BreadcrumbList", "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "In\\u00edcio", "item": "https://graonutriworld.com.br" },
    { "@type": "ListItem", "position": 2, "name": "A Granel", "item": "https://graonutriworld.com.br/granel/" },
    { "@type": "ListItem", "position": 3, "name": "Oleaginosas \\u2013 Nozes", "item": "https://graonutriworld.com.br/granel/oleaginosas/" } ] } }</script>
    ${ids.map((i) => `<div data-product-id="${i}"></div>`).join("")}`;
  const l = lerPaginaCategoria(pag(["1", "2"]));
  assert.equal(l.nome, "Oleaginosas, Nozes");
  assert.equal(l.pai, "granel");
  assert.equal(lerPaginaCategoria("<h1>Ops! Não encontramos</h1>"), null);
  // lerArvore com loja falsa: segue para a pagina 2 ate juntar os 3 produtos; Receitas (pagina de texto) fica fora
  const paginas = {
    "/": menu, "/sitemap.xml": sm,
    "/granel/": pag(["1"], 1).replace("Oleaginosas \\u2013 Nozes", "x").replace(/\{ "@type": "ListItem", "position": 3[^}]*\} /, ""),
    "/granel/oleaginosas/": pag(["1", "2"]), "/granel/oleaginosas/?page=2": pag(["2", "3"]),
    "/receitas/": "<p>receitas</p>", "/cliente-vip/": pag(["9"], 1).replace("Oleaginosas \\u2013 Nozes", "Cliente Vip").replace(/granel\/oleaginosas/g, "cliente-vip").replace(/\{ "@type": "ListItem", "position": 2[^}]*\},/, ""),
  };
  const pedidos = [];
  const fetcher = async (u) => { const k = u.replace("https://graonutriworld.com.br", ""); pedidos.push(k); return { ok: k in paginas, status: k in paginas ? 200 : 404, text: async () => paginas[k] }; };
  ESPERAS.splice(0, ESPERAS.length, 0, 0, 0);
  const { cats } = await lerArvore(fetcher);
  assert.deepEqual([...cats.keys()], ["granel", "granel/oleaginosas", "cliente-vip"]);
  assert.deepEqual([...cats.get("granel/oleaginosas").ids], ["1", "2", "3"]);
  assert.equal(cats.get("cliente-vip").pai, null);
  assert.equal(cats.get("cliente-vip").menu, false);
});

test("a regra do OCR: tabela so com cabecalho e os 4 essenciais; texto de embalagem nao vira tabela", () => {
  const px = { branco: 0.1, saturacao: 0.5 };
  const tab = lerTermos("INFORMAÇÃO NUTRICIONAL Porção 25 g Valor energético (kcal) Carboidratos Açúcares totais Proteínas Gorduras totais Gorduras saturadas Sódio (mg) %VD*");
  assert.equal(decidir(tab, px).tipo, "tabela");
  const rotulo = lerTermos("SNACK Natural Fonte de proteínas e fibras. Sem glúten. Peso líquido 100g");
  assert.equal(decidir(rotulo, px).tipo, "produto");
  const meio = lerTermos("Rico em proteínas, fibras e baixo teor de sódio. Carboidratos de qualidade");
  assert.equal(decidir(meio, px).tipo, "incerta");
});

test("lerUcp: resposta 200 com texto de erro (nao JSON) e repetida, nao derruba a rodada", async () => {
  const { lerUcp } = await import("./catalogo.mjs");
  ESPERAS.splice(0, ESPERAS.length, 0, 0, 0);
  const perfil = { ucp: { services: { "dev.ucp.shopping": [{ transport: "mcp", endpoint: "https://x.example/mcp" }] } } };
  const ok = { result: { content: [{ type: "text", text: JSON.stringify({ products: [{ id: 1, handle: "a", title: "A", url: "u", media: [] }], pagination: { total_count: 1 } }) }] } };
  let mcp = 0;
  const fetcher = async (u) => {
    if (u.endsWith("/.well-known/ucp")) return { ok: true, status: 200, text: async () => JSON.stringify(perfil) };
    mcp++;
    return { ok: true, status: 200, text: async () => (mcp === 1 ? "Error while processing" : JSON.stringify(ok)) };
  };
  const r = await lerUcp(fetcher);
  assert.equal(r.produtos.length, 1);
  assert.equal(mcp, 2);
});

test("erroDeRede: queda da loja nao derruba a rodada, erro de codigo derruba", async () => {
  const { erroDeRede } = await import("./sync.mjs");
  assert.equal(erroDeRede(new Error("fetch failed")), true);
  assert.equal(erroDeRede(Object.assign(new Error("x"), { cause: { code: "ECONNRESET" } })), true);
  assert.equal(erroDeRede(new Error("HTTP 503 em https://x")), true);
  assert.equal(erroDeRede(new Error("HTTP 429 em https://x")), true);
  assert.equal(erroDeRede(Object.assign(new Error("The operation was aborted"), { name: "TimeoutError" })), true);
  assert.equal(erroDeRede(new Error("HTTP 404 em https://x")), false);
  assert.equal(erroDeRede(new Error("Unexpected token 'E', \"Error whil\"... is not valid JSON")), false);
  assert.equal(erroDeRede(new TypeError("Cannot read properties of undefined")), false);
});
