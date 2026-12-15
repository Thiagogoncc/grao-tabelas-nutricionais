// catalogo.mjs: le o catalogo publico da loja Grao Nutriworld (Nuvemshop) sem token.
// 1) UCP/MCP search_catalog (50 por pagina): id, handle, titulo, media[] na ordem da galeria.
// 2) Arvore de categorias: o menu da loja (ordem) + o sitemap (categorias fora do menu, as vitrines).
//    Cada pagina de categoria diz o nome, o pai (breadcrumb) e quais produtos tem (data-product-id).
//    Categoria nova na loja entra sozinha; categoria que some (ou fica vazia) sai sozinha.
// Regras: so GET (o MCP e POST de leitura, search_catalog), no maximo 1 requisicao por segundo na loja,
// User-Agent honesto, JSON lido so com JSON.parse.

export const LOJA = "https://graonutriworld.com.br";
export const UA = "GraoTabelasNutricionais/1.0 (leitura do catalogo publico da propria loja; atendimento@graonutriworld.com.br)";
// Nomes de suplemento ficam fora mesmo fora da categoria Suplementos (decisao do dono de 14/12/2026).
const NOME_PROIBIDO = /vitamina|capsula|whey|creatina|colageno|collagen|pre[- ]?treino|gainer|termogenic/;

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
let ultimo = 0;
// Esperas entre tentativas quando a rede falha (a ultima falha derruba a rodada inteira, que nao escreve nada).
export const ESPERAS = [5000, 15000, 30000];
// shortcut: 1 requisicao por segundo fixo para a loja inteira (fila unica), suficiente para cerca de 70 por rodada.
export async function getLoja(url, opts = {}, fetcher = fetch) {
  const espera = ultimo + 1050 - Date.now();
  if (espera > 0) await dorme(espera);
  ultimo = Date.now();
  for (let t = 0; ; t++) {
    try {
      const r = await fetcher(url, { ...opts, headers: { "user-agent": UA, ...opts.headers }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
      return r;
    } catch (e) {
      if (t >= ESPERAS.length) throw e;
      await dorme(ESPERAS[t]);
    }
  }
}
const texto = async (url, fetcher) => (await getLoja(url, {}, fetcher)).text();

export const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
// Base do CDN: a URL sem o sufixo de tamanho e sem a extensao.
export const baseDe = (url) => String(url).replace(/-\d+-\d+\.[a-z0-9]{2,5}$/i, "").replace(/\.[a-z0-9]{2,5}$/i, "");
const TRACOS = new RegExp("\\s*[" + String.fromCharCode(0x2013, 0x2014) + "]\\s*", "g"); // meia-risca e travessao
export const nomeLimpo = (s) => String(s).replace(TRACOS, ", ").replace(/\s+/g, " ").trim();
// "https://graonutriworld.com.br/granel/oleaginosas/" -> "granel/oleaginosas" (o id da categoria)
export const caminho = (url) => { try { return decodeURIComponent(new URL(url, LOJA).pathname).replace(/^\/+|\/+$/g, ""); } catch { return ""; } };

// ---------- UCP ----------
async function endpointMcp(fetcher) {
  const j = JSON.parse(await texto(`${LOJA}/.well-known/ucp`, fetcher));
  const s = j?.ucp?.services?.["dev.ucp.shopping"]?.find((x) => x.transport === "mcp");
  if (!s?.endpoint?.startsWith("https://")) throw new Error("Perfil UCP sem endpoint MCP");
  return s.endpoint;
}

async function paginaMcp(ep, cursor, id, fetcher) {
  const catalog = { pagination: { limit: 50, ...(cursor ? { cursor } : {}) } };
  // A loja as vezes responde 200 com uma mensagem de erro em texto (nao JSON): repete a pagina em vez de derrubar a rodada.
  for (let t = 0; ; t++) {
    try {
      const r = await getLoja(ep, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "search_catalog", arguments: { catalog } } }),
      }, fetcher);
      const j = JSON.parse(await r.text());
      if (j.error) throw new Error("MCP: " + JSON.stringify(j.error).slice(0, 200));
      const txt = j.result?.content?.find((c) => c.type === "text")?.text;
      return JSON.parse(txt);
    } catch (e) {
      if (t >= ESPERAS.length) throw e;
      await dorme(ESPERAS[t]);
    }
  }
}

// Todos os produtos do UCP, com a galeria na ordem.
export async function lerUcp(fetcher = fetch) {
  const ep = await endpointMcp(fetcher);
  const out = [];
  let cursor, id = 1, total;
  do {
    const c = await paginaMcp(ep, cursor, id++, fetcher);
    total = c.pagination?.total_count;
    for (const p of c.products || []) {
      const imagens = (p.media || []).filter((m) => m.type === "image" && /^https:\/\//.test(m.url)).map((m) => m.url);
      out.push({ id: String(p.id), slug: p.handle, nome: p.title, urlLoja: p.url, imagens });
    }
    cursor = c.pagination?.has_next_page ? c.pagination.cursor : null;
  } while (cursor && id < 100);
  return { produtos: out, total };
}

// ---------- Arvore de categorias ----------
// Menu da loja (desktop): links na ordem, ate o primeiro link "#" (o menu do celular repete tudo depois).
export function linksDoMenu(html) {
  const i = html.indexOf("js-nav-desktop-list");
  if (i < 0) return [];
  const out = [];
  for (const m of html.slice(i, i + 200000).matchAll(/<a class="[^"]*nav-list-link[^"]*"\s+href="([^"]+)"/g)) {
    if (m[1] === "#") break;
    const c = caminho(m[1]);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

// Sitemap: a Nuvemshop marca categoria com changefreq daily e prioridade 0.75 (paginas sao weekly 0.5).
export function categoriasDoSitemap(xml) {
  const out = [];
  for (const b of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = b[1].match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!loc || /\/produtos\//.test(loc)) continue;
    if (!/<changefreq>daily<\/changefreq>/.test(b[1]) || !/<priority>0\.75<\/priority>/.test(b[1])) continue;
    const c = caminho(loc);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

const lerStr = (s) => { try { return JSON.parse(`"${s}"`); } catch { return null; } };
// Uma pagina de categoria: { nome, pai, quantos, ids } ou null se nao for categoria (pagina de texto, categoria escondida ou vazia).
export function lerPaginaCategoria(html) {
  if (!/LS\.category\s*=/.test(html)) return null;
  const quantos = Number(html.match(/LS\.productsCount\s*=\s*(\d+)/)?.[1] ?? NaN);
  // Breadcrumb do JSON-LD: Inicio > ... > pai > esta categoria.
  const bloco = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => /BreadcrumbList/.test(s)) || "";
  const itens = [...bloco.matchAll(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"item"\s*:\s*"([^"]+)"/g)].map((m) => ({ nome: lerStr(m[1]), caminho: caminho(m[2]) })).filter((x) => x.caminho);
  const eu = itens.at(-1);
  if (!eu?.nome) return null;
  const pai = itens.length >= 2 ? itens.at(-2).caminho : null;
  return { nome: nomeLimpo(eu.nome), caminho: eu.caminho, pai, quantos, ids: [...new Set([...html.matchAll(/data-product-id="(\d+)"/g)].map((m) => m[1]))] };
}

// Le todas as categorias: { id, nome, pai, menu, ordem, ids:Set }.
export async function lerArvore(fetcher = fetch) {
  const menu = linksDoMenu(await texto(`${LOJA}/`, fetcher));
  const mapa = categoriasDoSitemap(await texto(`${LOJA}/sitemap.xml`, fetcher));
  const candidatos = [...menu, ...mapa.filter((c) => !menu.includes(c))];
  const cats = new Map();
  for (const c of candidatos) {
    const pg1 = lerPaginaCategoria(await texto(`${LOJA}/${c}/`, fetcher));
    if (!pg1) continue; // pagina de texto (Receitas), categoria escondida ou sem produto
    const ids = new Set(pg1.ids);
    // Mais paginas (?page=N) ate ter os produtos que a loja diz que a categoria tem, ou ate nao vir id novo.
    for (let pg = 2; pg < 60 && !(ids.size >= pg1.quantos); pg++) {
      const novos = (lerPaginaCategoria(await texto(`${LOJA}/${c}/?page=${pg}`, fetcher))?.ids || []).filter((x) => !ids.has(x));
      if (!novos.length) break;
      novos.forEach((x) => ids.add(x));
    }
    if (Number.isFinite(pg1.quantos) && ids.size !== pg1.quantos) console.error(`aviso: categoria ${c} diz ${pg1.quantos} produtos e a lista trouxe ${ids.size}`);
    cats.set(c, { id: c, nome: pg1.nome, pai: pg1.pai && pg1.pai !== c ? pg1.pai : null, menu: menu.includes(c), ordem: cats.size, ids });
  }
  // Pai que nao e categoria (pagina sumiu): a categoria vira raiz.
  for (const c of cats.values()) if (c.pai && !cats.has(c.pai)) c.pai = null;
  return { cats, menu, sitemap: mapa };
}

// ---------- Juntar ----------
const casa = (lista, nome) => lista.some((x) => semAcento(x) === semAcento(nome));
// grupo "loja" = categoria do menu que nao e vitrine; o resto (vitrines do menu e categorias fora do menu) e "destaque".
export const grupoDe = (c, config) => (c.menu && !(config.vitrines || []).some((v) => semAcento(c.nome).includes(semAcento(v))) ? "loja" : "destaque");

// Junta UCP + arvore e filtra. Devolve os produtos com cats e categoria e quem ficou de fora (para o relatorio).
export function filtrar(ucp, arvore, config = {}) {
  const { cats } = arvore;
  const excluir = config.excluirCategoriasRaiz || [];
  const raiz = (id) => { let c = cats.get(id); const vistos = new Set(); while (c?.pai && !vistos.has(c.id)) { vistos.add(c.id); c = cats.get(c.pai); } return c; };
  const porProduto = new Map();
  for (const c of cats.values()) for (const pid of c.ids) {
    const s = porProduto.get(pid) || new Set();
    // a categoria e todos os pais dela
    for (let x = c, n = 0; x && n < 10; x = cats.get(x.pai), n++) s.add(x.id);
    porProduto.set(pid, s);
  }
  const permitidos = [], fora = { categoriaExcluida: 0, nomeProibido: 0, semCategoria: 0, foraDoMenu: 0, semImagem: 0 };
  for (const p of ucp) {
    const ids = [...(porProduto.get(p.id) || [])];
    const raizes = [...new Set(ids.map((i) => raiz(i)).filter(Boolean))];
    if (raizes.some((r) => casa(excluir, r.nome))) { fora.categoriaExcluida++; continue; }
    if (NOME_PROIBIDO.test(semAcento(p.nome + " " + p.slug))) { fora.nomeProibido++; continue; }
    if (!raizes.length) { fora.semCategoria++; continue; }
    // So entra quem esta em alguma categoria do menu da loja (ex.: Mercearia nao esta no menu; quem so esta nela fica fora).
    const daLoja = raizes.filter((r) => grupoDe(r, config) === "loja");
    if (!daLoja.length) { fora.foraDoMenu++; continue; }
    if (!p.imagens.length) { fora.semImagem++; continue; }
    // Raiz principal (etiqueta): entre as raizes do menu, a mais especifica (menos produtos na loja).
    const principal = daLoja.sort((a, b) => a.ids.size - b.ids.size || a.ordem - b.ordem)[0];
    permitidos.push({ ...p, nome: nomeLimpo(p.nome), categoria: principal.nome, cats: ids.sort((a, b) => cats.get(a).ordem - cats.get(b).ordem) });
  }
  return { permitidos, fora };
}

export async function lerCatalogo(config = {}, fetcher = fetch) {
  const { produtos, total } = await lerUcp(fetcher);
  const arvore = await lerArvore(fetcher);
  return { ...filtrar(produtos, arvore, config), arvore, totalLoja: total, lidosUcp: produtos.length };
}
