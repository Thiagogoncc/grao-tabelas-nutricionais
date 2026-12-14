// build.mjs: gera o site/index.html publicado a partir de site/index.template.html e de site/dados.js.
// A pagina sai pronta: estilo e codigo dentro do HTML, dados em JSON com chaves curtas (nao executavel),
// as primeiras linhas da lista ja desenhadas (aparecem sem esperar JavaScript) e o site/_headers com a CSP
// (o hash de cada script e estilo do HTML). Mesma entrada = mesmos bytes (sem data, sem nada aleatorio).
// Uso: node sync/build.mjs   (o fim de sync/sync.mjs tambem chama)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { lerDadosJs } from "./sync.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const PREFIXO = "https://acdn-us.mitiendanube.com/stores/007/024/238/products/";
const LOJA = "https://graonutriworld.com.br/produtos/";
export const LINHAS = 60; // as mesmas 60 que a pagina desenha antes do "Ver mais"

const nz = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const nomeLimpo = (s) => s.replace(/\s*[\u2014\u2013]\s*/g, ", ").normalize("NFC");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const curta = (b) => (b.startsWith(PREFIXO) ? b.slice(PREFIXO.length) : b);

// Dados em chaves curtas. A pagina (app.js) desfaz isso em window-PRODUTOS no formato do contrato.
export function compactar(produtos, categorias) {
  return {
    b: PREFIXO,
    c: categorias.map((c) => [c.id, c.nome, c.pai, c.grupo]),
    p: produtos.map((p) => {
      const o = { i: p.id, s: p.slug, n: p.nome, c: p.categoria, k: p.cats || [], f: [curta(p.foto.base), p.foto.w, p.foto.h], t: (p.tabelas || []).map((t) => [curta(t.base), t.w, t.h]) };
      if (p.foto.webp === false) o.f.push(p.foto.url);
      if (p.urlLoja !== LOJA + p.slug + "/") o.u = p.urlLoja;
      if (p.sku) o.q = p.sku;
      if (p.status === "pendente") o.x = 1;
      return o;
    }),
  };
}

// A mesma linha que o app.js desenha para a busca vazia (a ordem de achar(): nome sem acento).
function linhas(produtos) {
  const ord = produtos.map((p) => ({ p, nome: nomeLimpo(p.nome) })).map((x) => ({ ...x, n: Array.from(x.nome, nz).join("") }))
    .sort((a, b) => (a.n < b.n ? -1 : 1));
  const li = ord.slice(0, LINHAS).map(({ p, nome }) => {
    const f = p.foto, u = (s) => (f.webp === false && f.url ? f.url : f.base + "-" + s + ".webp");
    const ws = [...new Set([100, 240].map((w) => Math.min(w, f.w)))];
    const sem = p.status === "pendente" || !(p.tabelas && p.tabelas.length);
    return `<li><a class="it" href="?p=${esc(p.id)}" data-p="${esc(p.id)}"><img loading="lazy" decoding="async" sizes="76px" srcset="${esc(ws.map((w) => u(w + "-0") + " " + w + "w").join(", "))}" src="${esc(u("240-0"))}" alt="" width="76" height="76"><span class="tx"><span class="nm">${esc(nome)}</span><span class="label">${esc(p.categoria)}</span>${sem ? '<span class="sub">Tabela em breve</span>' : ""}</span></a></li>`;
  });
  if (ord.length > LINHAS) li.push(`<li class="fim"><button type="button" class="mais">Ver mais (${ord.length - LINHAS})</button></li>`);
  return li.join("");
}

const hash = (s) => "'sha256-" + crypto.createHash("sha256").update(s, "utf8").digest("base64") + "'";
function gravar(f, conteudo) {
  if (fs.existsSync(f) && fs.readFileSync(f, "utf8") === conteudo) return false;
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, f);
  return true;
}

export function montar(siteDir) {
  const ler = (n) => fs.readFileSync(path.join(siteDir, n), "utf8");
  const { produtos, categorias } = lerDadosJs(path.join(siteDir, "dados.js"));
  const css = ler("estilo.css").trim(), app = ler("app.js").trim(), cabeca = ler("cabeca.js").trim();
  const json = JSON.stringify(compactar(produtos, categorias)).replace(/</g, "\\u003c");
  const n = produtos.length;
  const html = ler("index.template.html")
    .replace("<!--CSS-->", () => `<style>${css}</style>`)
    .replace("<!--DADOS-->", () => `<script type="application/json" id="dados">${json}</script>`)
    .replace("<!--CABECA-->", () => `<script>${cabeca}</script>`)
    .replace("<!--CONT-->", () => n + (n === 1 ? " produto" : " produtos"))
    .replace("<!--LISTA-->", () => linhas(produtos))
    .replace("<!--APP-->", () => `<script>${app}</script>`);
  if (html.includes("<!--")) throw new Error("build: sobrou marcador no modelo");
  const csp = [
    "default-src 'none'",
    `script-src ${hash(cabeca)} ${hash(app)}`,
    `style-src ${hash(css)}`,
    "img-src 'self' https://acdn-us.mitiendanube.com data:",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = ler("_headers.template").replace("{{CSP}}", () => csp);
  return { html, headers };
}

export function build(siteDir = path.resolve(AQUI, "../site")) {
  if (!fs.existsSync(path.join(siteDir, "index.template.html"))) return false; // sem modelo (testes): nada a gerar
  const { html, headers } = montar(siteDir);
  const a = gravar(path.join(siteDir, "index.html"), html);
  const b = gravar(path.join(siteDir, "_headers"), headers);
  return a || b;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mudou = build();
  console.log(mudou ? "index.html gerado" : "index.html sem mudanca");
}
