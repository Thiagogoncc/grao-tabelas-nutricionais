// sync.mjs: a rodada de 10 minutos. Le o catalogo e as categorias da loja, classifica so as imagens novas,
// atualiza pendentes e revisao e gera site/dados.js (CONTRATO-DADOS.md e CONTRATO-CATEGORIAS.md).
// Uso: node sync/sync.mjs                 (rodada normal, todos os produtos)
//      node sync/sync.mjs --amostra 20    (dados.js so com os produtos de amostra.json; so para teste local)
// Seguranca: catalogo vazio, com erro ou com menos de 80% da rodada anterior = sai com erro SEM escrever nada.
// O dados.js nao tem data: so muda quando algo visivel muda (a automacao so faz commit nesse caso).
// Saida: um resumo JSON e, na ultima linha, RESUMO=<frase para a mensagem do commit>.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lerCatalogo, baseDe, grupoDe } from "./catalogo.mjs";
import { classificarBuffer, configurarOcr, fecharOcr, VERSAO } from "./classificar.mjs";
import { build } from "./build.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const MINIMO = 0.8; // fracao minima da rodada anterior
export const AUSENCIAS = 3; // rodadas seguidas fora da loja antes de sair da pagina
const lerJson = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d);
// Escrita atomica: arquivo temporario e depois renomeia (nunca um arquivo pela metade).
function gravar(f, conteudo) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f) && fs.readFileSync(f, "utf8") === conteudo) return false;
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, f);
  return true;
}
const ordenado = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const gravarJson = (f, v) => gravar(f, JSON.stringify(ordenado(v), null, 1) + "\n");

// Le o dados.js anterior (so JSON.parse, nunca executa o arquivo).
export function lerDadosJs(f) {
  const s = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const pega = (nome) => { const m = s.match(new RegExp(`window\\.${nome} = (\\[[\\s\\S]*?\\n\\]|\\[\\]);`)); return m ? JSON.parse(m[1]) : []; };
  return { produtos: pega("PRODUTOS"), categorias: pega("CATEGORIAS") };
}

// ---------- Imagem do CDN (no maximo 4 em paralelo) ----------
const UA_CDN = "GraoTabelasNutricionais/1.0";
async function baixar(url, fetcher, headers = {}) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetcher(url, { headers: { "user-agent": UA_CDN, ...headers }, signal: AbortSignal.timeout(60000) });
      if (r.status === 403 || r.status === 404) return null;
      if (!r.ok && r.status !== 206) throw new Error(`HTTP ${r.status} em ${url}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (t >= 2) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (t + 1)));
    }
  }
}

// Classificacao padrao: baixa a versao 1024 (webp; se o CDN recusar o webp, o original) e mede as dimensoes reais.
export async function classificarImagemCdn(url, fetcher = fetch) {
  const { default: sharp } = await import("sharp");
  const base = baseDe(url);
  const ext = (url.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "png";
  let buf = await baixar(base + "-1024-1024.webp", fetcher);
  const webp = !!buf;
  if (!buf) buf = await baixar(base + "-1024-1024." + ext, fetcher);
  if (!buf) return { tipo: "incerta", confianca: 0, metodo: "sem-download", webp: false, w: 0, h: 0 };
  const m1024 = await sharp(buf).metadata();
  let w = m1024.width, h = m1024.height;
  // Dimensoes reais: le so o comeco do arquivo original (cabecalho). Sem cabecalho legivel, vale a proporcao da 1024.
  if (Math.max(w, h) >= 1024) {
    try {
      const cab = await baixar(base + "." + ext, fetcher, { range: "bytes=0-131071" });
      const m = cab && (await sharp(cab, { failOn: "none" }).metadata());
      if (m?.width && m?.height) { w = m.width; h = m.height; }
    } catch { /* fica a proporcao da 1024 */ }
  }
  const c = await classificarBuffer(buf);
  return { ...c, webp, w, h };
}

// Idioma portugues do OCR: baixado uma vez para sync/.tessdata (com novas tentativas). Sem isto o tesseract.js
// baixa sozinho a cada rodada e uma falha de rede dele derruba o processo sem chance de tentar de novo.
export async function garantirIdioma(dir, fetcher = fetch) {
  const arq = path.join(dir, "por.traineddata");
  if (fs.existsSync(arq) && fs.statSync(arq).size > 1e6) return;
  const url = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz";
  for (let t = 0; ; t++) {
    try {
      const r = await fetcher(url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
      const { gunzipSync } = await import("node:zlib");
      gravar(arq, gunzipSync(Buffer.from(await r.arrayBuffer())));
      return;
    } catch (e) {
      if (t >= 3) throw new Error("Nao deu para baixar o idioma do OCR: " + e.message);
      await new Promise((ok) => setTimeout(ok, [5000, 15000, 30000][t]));
    }
  }
}

async function emParalelo(itens, n, fn) {
  const fila = [...itens];
  await Promise.all(Array.from({ length: n }, async () => { while (fila.length) await fn(fila.shift()); }));
}

// Trava contra publicar dado ruim. Lanca erro (a rodada nao escreve nada).
export function conferirCatalogo(cat, anterior) {
  if (!cat?.lidosUcp || !cat.permitidos?.length) throw new Error("TRAVA: catalogo vazio, nada foi escrito");
  if (cat.totalLoja && cat.lidosUcp < cat.totalLoja * MINIMO) throw new Error(`TRAVA: o catalogo trouxe ${cat.lidosUcp} de ${cat.totalLoja} produtos, nada foi escrito`);
  if (!anterior) return;
  const n = cat.arvore?.cats?.size ?? 0;
  for (const [agora, antes, oque] of [[cat.lidosUcp, anterior.produtosNaLoja, "produtos na loja"], [cat.permitidos.length, anterior.incluidos, "produtos incluidos"], [n, anterior.categorias, "categorias"]]) {
    if (antes && agora < antes * MINIMO) throw new Error(`TRAVA: ${agora} ${oque} contra ${antes} da rodada anterior (menos de ${MINIMO * 100}%), nada foi escrito`);
  }
}

// Frase curta do que mudou (mensagem do commit).
export function resumoDaMudanca(antes, depois, catsAntes, catsDepois) {
  const a = new Map(antes.map((p) => [p.id, p])), d = new Map(depois.map((p) => [p.id, p]));
  const novos = depois.filter((p) => !a.has(p.id)).length;
  const sairam = antes.filter((p) => !d.has(p.id)).length;
  let tabelas = 0, outros = 0;
  for (const p of depois) {
    const x = a.get(p.id);
    if (!x) continue;
    if (p.tabelas.length > x.tabelas.length) tabelas++;
    else if (JSON.stringify(p) !== JSON.stringify(x)) outros++;
  }
  const n = (k, um, varios) => (k ? `${k} ${k === 1 ? um : varios}` : null);
  const partes = [n(novos, "produto novo", "produtos novos"), n(sairam, "produto saiu", "produtos sairam"), n(tabelas, "tabela encontrada", "tabelas encontradas"), n(outros, "produto alterado", "produtos alterados"),
    JSON.stringify(catsAntes) !== JSON.stringify(catsDepois) ? "categorias" : null].filter(Boolean);
  return partes.length ? `Atualiza: ${partes.join(", ")}` : "Atualiza: estado da rodada";
}

// ---------- A rodada ----------
// Tudo injetavel para o teste: lerCat (catalogo), classificar (url -> resultado), agora, pastas.
export async function rodada({
  lerCat = (config) => lerCatalogo(config),
  classificar = (url) => classificarImagemCdn(url),
  estadoDir = path.join(AQUI, "estado"),
  siteArq = path.resolve(AQUI, "../site/dados.js"),
  configArq = path.join(AQUI, "config.json"),
  amostra = null,
  antesDeClassificar = async () => {},
  agora = new Date(),
  paralelo = 4,
} = {}) {
  const t0 = Date.now();
  const f = (n) => path.join(estadoDir, n);
  const config = lerJson(configArq, {});
  const imagens = lerJson(f("imagens.json"), {});
  const pendentes = lerJson(f("pendentes.json"), {});
  const ausentes = lerJson(f("ausentes.json"), {});
  const contagem = lerJson(f("contagem.json"), null);
  const anterior = lerDadosJs(siteArq);

  const cat = await lerCat(config);
  conferirCatalogo(cat, amostra ? null : contagem); // daqui para cima nada foi escrito
  let lista = cat.permitidos;
  if (amostra) { const ids = new Set(amostra); lista = lista.filter((p) => ids.has(p.id)); }

  // So classifica a imagem que ainda nao tem resultado na versao atual da regra.
  const novas = [...new Set(lista.flatMap((p) => p.imagens))].filter((u) => imagens[baseDe(u)]?.v !== VERSAO);
  let erros = 0;
  if (novas.length) await antesDeClassificar();
  await emParalelo(novas, paralelo, async (u) => {
    try { imagens[baseDe(u)] = { ...(await classificar(u)), v: VERSAO, em: agora.toISOString() }; }
    catch (e) { erros++; console.error("falha ao classificar", u, e.message); }
  });
  await fecharOcr();

  const iso = isoBrasilia(agora);
  const produtos = [], revisao = {};
  for (const p of lista) {
    const bases = [...new Set(p.imagens.map(baseDe))]; // cada imagem entra uma vez so
    const foto = bases[0];
    const rFoto = imagens[foto];
    const tabelas = bases.slice(1).filter((b) => imagens[b]?.tipo === "tabela" && imagens[b].webp !== false);
    for (const b of bases) {
      const r = imagens[b];
      if (!r) continue;
      if (r.tipo === "incerta") (revisao[b] ||= { produtos: [], motivo: r.metodo, medidas: r.medidas }).produtos.push(p.id);
      if (b === foto && r.tipo === "tabela") (revisao[b] ||= { produtos: [], motivo: "primeira-foto-parece-tabela", medidas: r.medidas }).produtos.push(p.id);
    }
    const ok = tabelas.length > 0;
    produtos.push({
      id: p.id,
      slug: p.slug,
      nome: p.nome,
      categoria: p.categoria,
      cats: p.cats || [],
      urlLoja: p.urlLoja,
      // O CDN as vezes recusa gerar o webp (original muito grande): nesse caso vai tambem a URL pronta da loja.
      foto: { base: foto, w: rFoto?.w || 1024, h: rFoto?.h || 1024, ...(rFoto?.webp === false ? { webp: false, url: p.imagens[0] } : {}) },
      tabelas: tabelas.map((b) => ({ base: b, w: imagens[b].w, h: imagens[b].h, confianca: imagens[b].confianca, metodo: imagens[b].metodo })),
      status: ok ? "ok" : "pendente",
    });
    if (ok) delete pendentes[p.id];
    // shortcut: sem ultimaChecagem/tentativas no arquivo (mudariam a cada 10 minutos e gerariam um commit por rodada).
    else pendentes[p.id] = { slug: p.slug, nome: p.nome, primeiraVez: pendentes[p.id]?.primeiraVez || iso };
  }

  // Produto que sumiu: continua na pagina ate ficar AUSENCIAS rodadas seguidas fora (protege contra uma leitura ruim).
  let mantidos = 0;
  const conhecidas = new Set(cat.arvore ? cat.arvore.cats.keys() : produtos.flatMap((p) => p.cats));
  if (!amostra) {
    const vivos = new Set(produtos.map((p) => p.id));
    for (const id of Object.keys(ausentes)) if (vivos.has(id)) delete ausentes[id];
    for (const p of anterior.produtos) {
      if (vivos.has(p.id)) continue;
      ausentes[p.id] = (ausentes[p.id] || 0) + 1;
      if (ausentes[p.id] < AUSENCIAS) { produtos.push({ ...p, cats: (p.cats || []).filter((c) => conhecidas.has(c)) }); vivos.add(p.id); mantidos++; }
      else delete ausentes[p.id];
    }
    for (const id of Object.keys(ausentes)) if (!vivos.has(id)) delete ausentes[id];
    for (const id of Object.keys(pendentes)) if (!vivos.has(id)) delete pendentes[id];
  }
  produtos.sort((a, b) => a.nome.localeCompare(b.nome, "pt") || a.id.localeCompare(b.id));

  // Arvore: ordem do menu, so categoria com produto na pagina (subcategoria conta no pai).
  // Filtro de categorias = so o que aparece no menu da loja (aba Categorias); vitrines e categorias fora do menu nao entram.
  if (cat.arvore) {
    const doMenu = new Set([...cat.arvore.cats.values()].filter((c) => c.menu).map((c) => c.id));
    for (const p of produtos) p.cats = (p.cats || []).filter((c) => doMenu.has(c));
  }
  const total = new Map();
  for (const p of produtos) for (const c of p.cats) total.set(c, (total.get(c) || 0) + 1);
  const categorias = cat.arvore
    ? [...cat.arvore.cats.values()].filter((c) => c.menu && total.get(c.id)).sort((a, b) => a.ordem - b.ordem)
      .map((c) => ({ id: c.id, nome: c.nome, pai: c.pai, grupo: "loja", total: total.get(c.id) }))
    : [];

  // Tudo calculado: so agora grava.
  gravarJson(f("imagens.json"), imagens);
  gravarJson(f("pendentes.json"), pendentes);
  if (!amostra) {
    gravarJson(f("revisao.json"), revisao); // a amostra nao apaga a fila de revisao do catalogo inteiro
    gravarJson(f("ausentes.json"), ausentes);
    gravarJson(f("contagem.json"), { produtosNaLoja: cat.lidosUcp, incluidos: cat.permitidos.length, categorias: cat.arvore?.cats?.size ?? 0 });
  }
  const mudouDados = gravar(siteArq, `window.CATEGORIAS = ${JSON.stringify(categorias, null, 1)};\nwindow.PRODUTOS = ${JSON.stringify(produtos, null, 1)};\n`);
  const mudou = build(path.dirname(siteArq)) || mudouDados; // index.html publicado (pagina pronta, ver build.mjs)

  return {
    segundos: +((Date.now() - t0) / 1000).toFixed(1),
    produtos: produtos.length,
    comTabela: produtos.filter((p) => p.status === "ok").length,
    pendentes: produtos.filter((p) => p.status === "pendente").length,
    mantidosAusentes: mantidos,
    categorias: categorias.length,
    imagensNovasClassificadas: novas.length,
    erros,
    incertas: Object.keys(revisao).length,
    produtosNaLoja: cat.totalLoja,
    foraDasCategorias: cat.fora,
    imagensNosProdutos: [...new Set(lista.flatMap((p) => p.imagens))].length,
    porCategoria: Object.fromEntries(categorias.filter((c) => !c.pai && c.grupo === "loja").map((c) => [c.nome, {
      produtos: produtos.filter((p) => p.categoria === c.nome).length,
      comTabela: produtos.filter((p) => p.categoria === c.nome && p.status === "ok").length,
    }])),
    mudou,
    resumo: mudou ? resumoDaMudanca(anterior.produtos, produtos, anterior.categorias, categorias) : "",
  };
}

// Data e hora de Brasilia (UTC-3 fixo) no formato do contrato.
export function isoBrasilia(d) {
  const t = new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 19);
  return `${t}-03:00`;
}

// A loja fora do ar ou lenta por alguns minutos (rede, tempo esgotado, HTTP 5xx ou 429) nao e defeito do sincronizador:
// a rodada nao escreve nada, o site segue com o catalogo anterior e a rodada seguinte (10 minutos depois) tenta de novo.
// Falhar aqui so fazia o GitHub mandar e-mail de "Run failed" a cada queda da loja. Erro de codigo continua falhando.
export function erroDeRede(e) {
  const msg = String(e?.message ?? e);
  const cod = String(e?.cause?.code ?? e?.code ?? "");
  return /^fetch failed$|timed? ?out|aborted|socket|network/i.test(msg)
    || /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_[A-Z_]+)$/.test(cod)
    || /^HTTP (5\d\d|429)\b/.test(msg) || e?.name === "TimeoutError" || e?.name === "AbortError";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const i = process.argv.indexOf("--amostra");
    const amostra = i > 0 ? lerJson(path.join(AQUI, "amostra.json"), []).slice(0, Number(process.argv[i + 1]) || 20) : null;
    const tess = path.join(AQUI, ".tessdata");
    configurarOcr({ cachePath: tess, n: Math.min(4, Math.max(1, os.availableParallelism() - 1)) });
    const r = await rodada({ amostra, antesDeClassificar: () => garantirIdioma(tess) });
    console.log(JSON.stringify(r, null, 1));
    console.log(`RESUMO=${r.resumo || "Atualiza: estado da rodada"}`);
  } catch (e) {
    if (erroDeRede(e)) {
      console.log(`::warning::A loja nao respondeu nesta rodada (${e.message}). Nada foi alterado; a proxima rodada tenta de novo.`);
      console.log("RESUMO=");
    } else {
      console.error(e.message);
      process.exitCode = 1;
    }
  }
}
