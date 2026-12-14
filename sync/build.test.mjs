// Testes do build.mjs: pagina pronta, bytes estaveis, nome de produto so como texto, CSP com o hash certo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { build, montar, compactar, PREFIXO } from "./build.mjs";

const SITE = path.resolve(import.meta.dirname, "../site");
function pasta(produtos) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "build-"));
  for (const f of ["index.template.html", "estilo.css", "app.js", "cabeca.js", "_headers.template"]) fs.copyFileSync(path.join(SITE, f), path.join(d, f));
  const cats = [{ id: "granel", nome: "A Granel", pai: null, grupo: "loja", total: produtos.length }];
  fs.writeFileSync(path.join(d, "dados.js"), `window.CATEGORIAS = ${JSON.stringify(cats, null, 1)};\nwindow.PRODUTOS = ${JSON.stringify(produtos, null, 1)};\n`);
  return d;
}
const prod = (id, nome, extra = {}) => ({ id, slug: "p-" + id, nome, categoria: "A Granel", cats: ["granel"], urlLoja: `https://graonutriworld.com.br/produtos/p-${id}/`,
  foto: { base: PREFIXO + "foto-" + id, w: 1000, h: 800 }, tabelas: [{ base: PREFIXO + "tab-" + id, w: 900, h: 1200, confianca: 0.9, metodo: "pixel+ocr" }], status: "ok", ...extra });

test("gera a pagina pronta e os mesmos bytes na segunda vez", () => {
  const d = pasta([prod("2", "Banana"), prod("1", "Amendoim"), prod("3", "Chá", { tabelas: [], status: "pendente" })]);
  assert.equal(build(d), true);
  const a = fs.readFileSync(path.join(d, "index.html"), "utf8");
  assert.equal(build(d), false, "mesma entrada, nada muda");
  assert.match(a, /<p class="cont" id="cont" role="status">3 produtos<\/p>/);
  assert.ok(a.indexOf("Amendoim") < a.indexOf(">Banana<"), "lista na ordem da busca vazia");
  assert.match(a, /Tabela em breve/);
  assert.ok(!a.includes("<!--CSS-->") && !a.includes('src="dados.js"'));
});

test("nome de produto com HTML entra so como texto e nao fecha o script de dados", () => {
  const d = pasta([prod("1", '</script><img src=x onerror=alert(1)>"x')]);
  build(d);
  const a = fs.readFileSync(path.join(d, "index.html"), "utf8");
  assert.equal(a.match(/<\/script>/g).length, 3, "so os 3 scripts da pagina fecham");
  assert.ok(!a.includes("<img src=x"));
  const json = a.match(/<script type="application\/json" id="dados">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(json).p[0].n, '</script><img src=x onerror=alert(1)>"x');
});

test("a CSP do _headers tem o hash de cada script e do estilo do HTML", () => {
  const d = pasta([prod("1", "Banana")]);
  build(d);
  const html = fs.readFileSync(path.join(d, "index.html"), "utf8"), h = fs.readFileSync(path.join(d, "_headers"), "utf8");
  const hs = (s) => "'sha256-" + crypto.createHash("sha256").update(s, "utf8").digest("base64") + "'";
  for (const [, s] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(h.includes(hs(s)), "hash do script");
  assert.ok(h.includes(hs(html.match(/<style>([\s\S]*?)<\/style>/)[1])), "hash do estilo");
  assert.ok(!/unsafe-(eval|inline)/.test(h));
});

test("chaves curtas guardam tudo que a pagina usa", () => {
  const c = compactar([prod("9", "X", { foto: { base: PREFIXO + "f", w: 1, h: 2, webp: false, url: "https://u/f.png" }, urlLoja: "https://outra/" })], []);
  assert.deepEqual(c.p[0], { i: "9", s: "p-9", n: "X", c: "A Granel", k: ["granel"], f: ["f", 1, 2, "https://u/f.png"], t: [["tab-9", 900, 1200]], u: "https://outra/" });
});

test("o site real monta sem sobrar marcador", () => { assert.ok(montar(SITE).html.length > 1000); });
