(() => {
const $ = (id) => document.getElementById(id);
const LIMITE = 60; // resultados desenhados por vez; o resto vem em "Ver mais"
const nz = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const slug = (s) => nz(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const mobile = matchMedia("(max-width:999px)");
const RES = /[?&]reservados=1/.test(location.search);
const h = (t, a, ...k) => { const e = document.createElement(t); for (const x in a) e.setAttribute(x, a[x]); e.append(...k); return e; };

/* Imagens do CDN da loja: base + "-<tamanho>.webp". O CDN mantém a proporção, nunca amplia e o maior tamanho é 1024-1024. */
const larg = (o, s) => s === "1024-1024" ? Math.round(o.w * Math.min(1, 1024 / Math.max(o.w, o.h))) : Math.min(+s.split("-")[0], o.w);
const VAZIA = "data:image/gif;base64,R0lGODlhAQABAAAAACw="; // produto sem foto: imagem transparente, nada quebra
const url = (o, s) => !o.base ? VAZIA : (o.webp === false && o.url) ? o.url : o.base + "-" + s + ".webp"; // webp false: o CDN recusa gerar o tamanho, usa a URL pronta da loja
const srcset = (o, ts) => { if (!o.base) return ""; const v = new Set(); return ts.filter((s) => !v.has(larg(o, s)) && v.add(larg(o, s))).map((s) => url(o, s) + " " + larg(o, s) + "w").join(", "); };
/* Tamanhos da ficha: os mesmos do pré-carregamento (abaixo) e do cabeca.js, para o navegador reaproveitar o download */
const T_TAM = ["480-0", "640-0", "1024-1024"], T_SIZES = "(min-width:1000px) 560px, (min-width:720px) 480px, 100vw";
const F_TAM = ["240-0", "480-0", "640-0"], F_SIZES = "(min-width:1000px) 180px, (min-width:720px) 240px, 112px";

/* Dados: o index.html traz os produtos em JSON de chaves curtas (#dados, gerado por sync/build.mjs) */
const lerDados = () => {
  if (window.PRODUTOS) return;
  const d = JSON.parse($("dados").textContent), B = (b) => (/^https:/.test(b) ? b : d.b + b);
  window.CATEGORIAS = d.c.map(([id, nome, pai, grupo]) => ({ id, nome, pai, grupo }));
  window.PRODUTOS = d.p.filter((o) => o && typeof o === "object").map((o) => ({
    id: String(o.i), slug: o.s, sku: o.q, nome: o.n, categoria: o.c, cats: o.k,
    urlLoja: o.u || "https://graonutriworld.com.br/produtos/" + o.s + "/",
    foto: o.f ? { base: B(o.f[0]), w: o.f[1], h: o.f[2], ...(o.f[3] ? { webp: false, url: o.f[3] } : {}) } : null,
    tabelas: (o.t || []).map(([b, w, h]) => ({ base: B(b), w, h })), status: o.x ? "pendente" : "ok",
  }));
};
const proporcao = (o) => o.w + " / " + o.h;

/* Dados: produtos de window.PRODUTOS e, se existir, a árvore de categorias de window.CATEGORIAS */
let P = [], CT = [], CM = new Map();
const caminho = (id) => { const c = CM.get(id); return c.pai && CM.has(c.pai) ? CM.get(c.pai).nome + " › " + c.nome : c.nome; };
const prepara = () => {
  P = (window.PRODUTOS || []).filter((p) => p && p.id && typeof p.nome === "string" && typeof p.categoria === "string");
  const lista = (window.CATEGORIAS || []).slice(), ids = new Set(lista.map((c) => c.id));
  P.forEach((p) => {
    if (!p.foto || !p.foto.w) p.foto = { base: "", w: 1, h: 1 };
    if (!Array.isArray(p.tabelas)) p.tabelas = [];
    p.nome = p.nome.replace(/\s*[\u2014\u2013]\s*/g, ", ").normalize("NFC");
    p.n = Array.from(p.nome, nz).join("");
    p.sem = p.status === "pendente" || !(p.tabelas && p.tabelas.length);
    p.cats = (p.cats && p.cats.length) ? p.cats : [slug(p.categoria)];
    // sem categorias no dados.js, a categoria do produto vira uma categoria raiz
    if (!window.CATEGORIAS && !ids.has(p.cats[0])) { ids.add(p.cats[0]); lista.push({ id: p.cats[0], nome: p.categoria, pai: null, grupo: "loja" }); }
  });
  const pai = new Map(lista.map((c) => [c.id, c.pai]));
  P.forEach((p) => { const s = new Set(p.cats); p.cats.forEach((id) => pai.get(id) && s.add(pai.get(id))); p.cats = [...s]; });
  // a contagem vem dos produtos que a página tem, para bater sempre com o filtro
  const n = new Map(); P.forEach((p) => p.cats.forEach((id) => n.set(id, (n.get(id) || 0) + 1)));
  CT = lista.filter((c) => n.has(c.id)).map((c) => ({ ...c, total: n.get(c.id) }));
  CM = new Map(CT.map((c) => [c.id, c]));
};
const inp = $("q"), pag = $("pag"), ul = $("lista");
let S = { q: "", c: "", p: "" }, ultimo = "", lim = LIMITE;

const u = (o) => {
  const p = new URLSearchParams();
  if (o.q) p.set("q", o.q);
  if (o.c) p.set("c", o.c);
  if (o.p) p.set("p", o.p);
  if (RES) p.set("reservados", "1");
  const t = p.toString();
  return location.pathname + (t ? "?" + t : "");
};
const sync = () => history.replaceState(history.state, "", u(S));
const achaProduto = (v) => (v && P.find((x) => x.id === v || x.slug === v || x.sku === v)) || null;
const ler = () => {
  const q = new URLSearchParams(location.search);
  const p = achaProduto(q.get("p") || q.get("s"));
  S = { q: q.get("q") || "", c: CM.has(q.get("c")) ? q.get("c") : "", p: p ? p.id : "" };
};

/* Busca: palavras que começam com o texto vêm antes das que só contêm */
function achar() {
  const t = nz(S.q).split(/\s+/).filter(Boolean);
  return P.map((p) => {
    let k = 0; const m = [];
    for (const w of t) {
      const a = (" " + p.n).indexOf(" " + w), i = a >= 0 ? a : p.n.indexOf(w);
      if (i < 0) return null;
      k += a >= 0 ? 0 : 1; m.push([i, i + w.length]);
    }
    return { p, k, m };
  }).filter((x) => x && (!S.c || x.p.cats.includes(S.c)))
    .sort((a, b) => a.k - b.k || (a.p.n < b.p.n ? -1 : 1));
}
function destaque(p, m) {
  const f = new Uint8Array(p.nome.length), o = [];
  m.forEach(([a, b]) => f.fill(1, a, b));
  for (let i = 0, j; i < f.length; i = j) {
    for (j = i; j < f.length && f[j] === f[i]; j++);
    const s = p.nome.slice(i, j); o.push(f[i] ? h("b", {}, s) : s);
  }
  return o;
}
const linha = ({ p, m }) => h("li", {}, h("a", { class: "it", href: u({ ...S, p: p.id }), "data-p": p.id },
  h("img", { loading: "lazy", decoding: "async", sizes: "76px", srcset: srcset(p.foto, ["100-0", "240-0"]), src: url(p.foto, "240-0"), alt: "", width: 76, height: 76 }),
  h("span", { class: "tx" }, h("span", { class: "nm" }, ...destaque(p, m)), h("span", { class: "label" }, p.categoria), ...(p.sem ? [h("span", { class: "sub" }, "Tabela em breve")] : []))));
function pintarLista() {
  const r = achar(), n = r.length, ve = r.slice(0, lim);
  const itens = ve.map(linha);
  if (n > ve.length) {
    const b = h("button", { type: "button", class: "mais" }, "Ver mais (" + (n - ve.length) + ")");
    b.onclick = () => { lim += LIMITE; pintarLista(); };
    itens.push(h("li", { class: "fim" }, b));
  }
  ul.replaceChildren(...itens);
  $("cont").textContent = n + (n === 1 ? " produto" : " produtos") + (S.c ? " em " + caminho(S.c) : "");
  $("vazio").hidden = n > 0;
  if (!n) $("vazio-t").textContent = "Nenhum produto" + (S.q ? " com “" + S.q + "”" : "") + (S.c ? " em " + caminho(S.c) : "") + ". Confira a grafia.";
  $("vazio-b").textContent = S.c ? "Limpar busca e filtro" : "Limpar busca";
  $("limpar").hidden = !S.q;
  marcar();
}
function marcar() {
  ul.querySelectorAll("a.it").forEach((a) => (a.dataset.p === S.p ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
}

/* Filtro por categoria: o botão mostra quantos filtros estão ativos; o painel traz todas as categorias da loja */
const cats = $("cats"), cbtn = $("cbtn");
function pintarFiltro() {
  $("cbn").hidden = !S.c; $("cbn").textContent = S.c ? "1" : "";
  $("cbs").textContent = S.c ? ", 1 filtro ativo" : "";
  const t = $("ctag"); t.hidden = !S.c;
  if (S.c) { $("ctag-t").textContent = caminho(S.c); t.setAttribute("aria-label", "Remover o filtro " + caminho(S.c)); }
  cats.querySelectorAll("button[data-c]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === S.c)));
  $("climpar").disabled = !S.c;
}
function aplicarFiltro(id) { S.c = id; lim = LIMITE; sync(); pintarFiltro(); pintarLista(); }
function montarPainel() {
  // nome comprido ocupa duas colunas, para quebrar em poucas linhas sem cortar
  const card = (id, nome, total, cls) => h("button", { type: "button", class: "cc" + (cls ? " " + cls : "") + (nome.length > 28 ? " longo" : ""), "data-c": id, "aria-pressed": "false" },
    h("span", { class: "cn" }, nome), h("span", { class: "ct" }, total + (total === 1 ? " produto" : " produtos")));
  const grupo = (titulo, cartoes) => h("section", { class: "cg" }, h("h3", {}, titulo), h("div", { class: "cgrade" }, ...cartoes));
  const secoes = [h("div", { class: "cgrade" }, card("", "Todas as categorias", P.length, "todas"))];
  CT.filter((c) => c.grupo !== "destaque" && !c.pai).forEach((r) =>
    secoes.push(grupo(r.nome, [card(r.id, "Tudo em " + r.nome, r.total), ...CT.filter((c) => c.pai === r.id && c.grupo !== "destaque").map((c) => card(c.id, c.nome, c.total))])));
  const d = CT.filter((c) => c.grupo === "destaque");
  // vitrines com o mesmo nome em lugares diferentes (Mais Vendidos) levam o nome do pai
  const nomeD = (c) => c.pai && CM.has(c.pai) && d.filter((x) => x.nome === c.nome).length > 1 ? c.nome + " em " + CM.get(c.pai).nome : c.nome;
  if (d.length) secoes.push(grupo("Destaques da loja", d.map((c) => card(c.id, nomeD(c), c.total))));
  $("cbody").replaceChildren(...secoes);
}
let saindo = 0;
function abrirPainel() {
  if (cats.open) return;
  cats.classList.remove("saindo"); cats.showModal(); cbtn.setAttribute("aria-expanded", "true");
  const a = S.c && cats.querySelector('[aria-pressed="true"]'); if (a) a.scrollIntoView({ block: "center" });
}
function fecharPainel() {
  if (!cats.open || saindo) return;
  const fim = () => { saindo = 0; cats.classList.remove("saindo"); cats.close(); cbtn.focus({ preventScroll: true }); };
  if (matchMedia("(prefers-reduced-motion:reduce)").matches) return fim();
  cats.classList.add("saindo"); saindo = setTimeout(fim, 140);
}
cats.addEventListener("close", () => cbtn.setAttribute("aria-expanded", "false"));
cats.addEventListener("cancel", (e) => { e.preventDefault(); fecharPainel(); });
cats.addEventListener("click", (e) => {
  if (e.target === cats) return fecharPainel(); // clique no fundo
  const b = e.target.closest("button[data-c]");
  if (b) { aplicarFiltro(b.dataset.c); fecharPainel(); }
});
cbtn.onclick = abrirPainel;
$("cfechar").onclick = fecharPainel;
$("climpar").onclick = () => { aplicarFiltro(""); fecharPainel(); };
$("ctag").onclick = () => { aplicarFiltro(""); cbtn.focus(); };

/* Cartão da tabela no celular: tocar no produto abre a ficha num cartão que sobe de baixo (metade da tela), com o fundo escurecido.
   Só vale quando o produto foi aberto pela lista (history.state.folha); o link do QR (?p=) abre a ficha inteira, como antes. */
const raiz = document.documentElement, dir = document.querySelector(".dir"), veu = $("veu");
const sheetEm = () => mobile.matches && !!(history.state && history.state.folha);
const folhaAberta = () => raiz.hasAttribute("data-s");
const travar = (on) => document.querySelectorAll(".faixa,.topo,#busca,.rodape").forEach((e) => { e.inert = on; });
let saidaT = 0;
function abrirFolha() {
  clearTimeout(saidaT); raiz.removeAttribute("data-sx"); dir.style.removeProperty("--dy"); dir.style.transform = "";
  if (!folhaAberta()) { raiz.setAttribute("data-s", ""); veu.hidden = false; }
  travar(true); dir.tabIndex = -1; dir.setAttribute("role", "dialog"); dir.setAttribute("aria-modal", "true"); dir.setAttribute("aria-labelledby", "fnome");
}
function fecharFolha(depois) {
  clearTimeout(saidaT);
  dir.removeAttribute("role"); dir.removeAttribute("aria-modal"); dir.removeAttribute("aria-labelledby");
  // o fundo só volta a aceitar toque quando o cartão acabou de descer (um toque a mais no fundo escuro não abre o logo nem um produto)
  const fim = () => {
    raiz.removeAttribute("data-s"); raiz.removeAttribute("data-sx"); veu.hidden = true; dir.style.removeProperty("--dy"); dir.style.transform = ""; travar(false);
    if (depois) depois();
    const a = !S.p && ultimo && ul.querySelector('a[data-p="' + ultimo + '"]'); if (a && mobile.matches) a.focus({ preventScroll: true });
  };
  if (!folhaAberta() || matchMedia("(prefers-reduced-motion:reduce)").matches) return fim();
  raiz.setAttribute("data-sx", ""); saidaT = setTimeout(fim, 230);
}

/* Ficha */
function pintarFicha() {
  const p = P.find((x) => x.id === S.p), f = $("ficha");
  if (S.p && !p) { S.p = ""; sync(); }
  if (!p) {
    pag.removeAttribute("data-f"); document.title = "Tabela nutricional | Grão Nutriworld";
    if (folhaAberta()) fecharFolha(() => { f.hidden = true; }); // a ficha continua à vista enquanto o cartão desce
    else f.hidden = true;
    return;
  }
  const fi = $("fimg"), vez = ++fichaVez, ja = feitos.has(p.id) || p.sem;
  // A tabela vem primeiro (a rede lenta divide a banda entre as imagens): a foto só começa quando a tabela chegou.
  // Pré-carregada (toque, foco, ócio): as duas já estão no cache e entram juntas.
  const poeFoto = () => { if (vez !== fichaVez || fi.dataset.v === String(vez)) return; fi.dataset.v = vez; fi.sizes = F_SIZES; fi.srcset = srcset(p.foto, F_TAM); fi.src = url(p.foto, "320-0"); };
  fi.removeAttribute("srcset"); fi.src = VAZIA; fi.alt = p.nome;
  if (ja) poeFoto(); else setTimeout(poeFoto, 2500);
  fi.style.aspectRatio = proporcao(p.foto);
  $("fcat").textContent = p.categoria; $("fnome").textContent = p.nome;
  const tabs = $("tabs"), n = p.tabelas.length;
  tabs.hidden = p.sem; $("breve").hidden = !p.sem;
  if (p.sem) { tabs.replaceChildren(); $("loja").href = p.urlLoja; }
  else tabs.replaceChildren(...p.tabelas.map((t, i) => {
    const nome = n > 1 ? "Tabela " + (i + 1) + " de " + n : "";
    // primeiro a versão de 640 (rápida), depois a de 1024 (nítida no celular); o navegador troca sem pulo
    const im = h("img", { sizes: T_SIZES, srcset: srcset(t, ja ? T_TAM : T_TAM.slice(0, 2)), src: url(t, "640-0"), alt: "Tabela nutricional de " + p.nome + (nome ? ", " + nome.toLowerCase() : ""), width: t.w, height: t.h, decoding: "async", fetchpriority: "high" });
    im.style.aspectRatio = proporcao(t);
    const bt = h("button", { type: "button", class: "timg", "aria-label": "Ampliar a tabela nutricional" + (nome ? ", " + nome.toLowerCase() : "") }, im);
    const am = h("button", { type: "button", class: "btn" });
    am.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-zoom"/></svg>Ampliar tabela' + (n > 1 ? " " + (i + 1) : "");
    bt.onclick = am.onclick = () => ampliar(i);
    // a tabela não carregou (sem internet, imagem fora do ar): o nome do produto e "Tentar de novo"
    let tentativa = 0;
    im.onload = () => { im.onload = null; poeFoto(); if (!ja) im.srcset = srcset(t, T_TAM); };
    im.onerror = () => {
      poeFoto();
      if (im.naturalWidth) return; // a versão nítida falhou, a de 640 continua na tela
      const b = h("button", { type: "button", class: "btn" }, "Tentar de novo");
      const caixa = h("div", { class: "breve", role: "status" }, h("p", { class: "breve-t" }, p.nome), h("p", {}, "Não foi possível carregar a tabela nutricional."), b);
      b.onclick = () => { caixa.replaceWith(bt); am.style.display = ""; im.srcset = ""; im.src = url(t, "640-0") + "?t=" + ++tentativa; };
      if (bt.isConnected) { bt.replaceWith(caixa); am.style.display = "none"; }
    };
    return h("figure", { class: "tb" }, ...(nome ? [h("p", { class: "tcap" }, nome)] : []), bt, am);
  }));
  $("res").hidden = !RES;
  document.title = p.nome + " | Tabela nutricional | Grão Nutriworld";
  f.hidden = false;
  if (sheetEm()) { pag.removeAttribute("data-f"); abrirFolha(); }
  else { if (folhaAberta()) fecharFolha(); pag.setAttribute("data-f", ""); }
  f.style.animation = "none"; void f.offsetWidth; f.style.animation = "";
}
function abrir(id) {
  ultimo = id;
  if (!S.p) { history.replaceState({ app: 1, y: scrollY }, "", u(S)); S.p = id; history.pushState({ app: 1, folha: mobile.matches ? 1 : 0 }, "", u(S)); }
  else { S.p = id; history.replaceState(history.state, "", u(S)); }
  pintarFicha(); marcar();
  if (sheetEm()) dir.focus({ preventScroll: true }); // o foco vai ao cartão (não ao X): sem anel de foco no botão ao tocar
  else if (mobile.matches) { scrollTo(0, 0); $("fnome").focus({ preventScroll: true }); }
}
let voltando = 0;
function voltar() {
  if (voltando) return; // dois toques seguidos não voltam duas entradas (sairia da página)
  voltando = setTimeout(() => { voltando = 0; }, 450);
  if (history.state && history.state.app) history.back();
  else { S.p = ""; history.replaceState({ app: 1 }, "", u(S)); aplicar(); }
}
function aplicar(y) {
  inp.value = S.q; pintarFiltro(); pintarFicha(); pintarLista(); // a ficha primeiro: no celular a lista fica escondida e não baixa miniaturas
  if (!S.p) {
    const a = ultimo && ul.querySelector('a[data-p="' + ultimo + '"]');
    if (a && mobile.matches) a.focus({ preventScroll: true });
    if (y != null) scrollTo(0, y);
  }
}
addEventListener("popstate", () => { ler(); lim = LIMITE; aplicar(history.state && history.state.y); });

/* Eventos da busca */
inp.oninput = () => { S.q = inp.value; lim = LIMITE; sync(); pintarLista(); clearTimeout(parado); parado = setTimeout(primeiros, 120); };
$("form").onsubmit = (e) => e.preventDefault();
const limpar = (tudo) => { S.q = ""; if (tudo) S.c = ""; lim = LIMITE; inp.value = ""; sync(); pintarFiltro(); pintarLista(); inp.focus(); };
$("limpar").onclick = () => limpar();
$("vazio-b").onclick = () => limpar(true);
$("voltar").onclick = voltar;
/* Cartão da tabela: fechar pelo X, pelo fundo escuro, pela tecla Esc ou arrastando para baixo; girar o aparelho ajusta o modo */
const fechaCartao = () => { if (folhaAberta() && !raiz.hasAttribute("data-sx")) voltar(); }; // durante a descida o toque não faz nada (não sai da página)
$("sfechar").onclick = fechaCartao;
veu.onclick = fechaCartao;
addEventListener("keydown", (e) => { if (e.key === "Escape" && !dz.open) fechaCartao(); });
mobile.addEventListener("change", () => { if (S.p) pintarFicha(); else if (folhaAberta()) fecharFolha(); });
{
  const alca = $("alca"); let y0 = null, dy = 0;
  alca.addEventListener("pointerdown", (e) => { if (e.button) return; y0 = e.clientY; dy = 0; alca.setPointerCapture(e.pointerId); dir.style.transition = "none"; });
  alca.addEventListener("pointermove", (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); dir.style.transform = "translateY(" + dy + "px)"; });
  const solta = () => {
    if (y0 == null) return; y0 = null; dir.style.transition = "";
    if (dy > 90 && !raiz.hasAttribute("data-sx")) { dir.style.setProperty("--dy", dy + "px"); dir.style.transform = ""; voltar(); }
    else { dir.style.transform = ""; }
  };
  alca.addEventListener("pointerup", solta); alca.addEventListener("pointercancel", solta);
}
const links = () => [...ul.querySelectorAll("a.it, button.mais")];
inp.onkeydown = (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); (links()[0] || inp).focus(); }
  else if (e.key === "Enter") { const a = ul.querySelector("a.it"); if (a) abrir(a.dataset.p); }
  else if (e.key === "Escape") { if (inp.value) limpar(); else inp.blur(); }
};
ul.onkeydown = (e) => {
  const l = links(), i = l.indexOf(document.activeElement), k = e.key;
  if (k === "ArrowDown" && i < l.length - 1) l[i + 1].focus();
  else if (k === "ArrowUp") (i > 0 ? l[i - 1] : inp).focus();
  else if (k === "Home") l[0].focus();
  else if (k === "End") l[l.length - 1].focus();
  else if (k === "Escape") inp.focus();
  else return;
  e.preventDefault();
};
ul.onclick = (e) => {
  const a = e.target.closest("a.it");
  if (a && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); abrir(a.dataset.p); }
};

/* Tabela ampliada: botões, roda, arrastar e pinça */
const dz = $("zoom"), zi = $("zimg"), vp = $("zvp"), pt = new Map();
let k = 1, x = 0, y = 0, d0 = 0;
const clamp = () => {
  const mx = Math.max(0, (zi.offsetWidth * k - vp.clientWidth) / 2), my = Math.max(0, (zi.offsetHeight * k - vp.clientHeight) / 2);
  x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
  zi.style.transform = `translate(${x}px,${y}px) scale(${k})`;
};
const ajustar = () => {
  const f = Math.min(vp.clientWidth / zi.naturalWidth, vp.clientHeight / zi.naturalHeight);
  zi.style.width = zi.naturalWidth * f + "px"; zi.style.height = zi.naturalHeight * f + "px"; clamp();
};
const zoom = (n, cx = 0, cy = 0) => {
  n = Math.min(6, Math.max(1, n)); x = cx - (cx - x) * n / k; y = cy - (cy - y) * n / k; k = n; clamp();
};
const rel = (e) => { const r = vp.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
function ampliar(i) {
  const p = P.find((q) => q.id === S.p); if (!p || p.sem) return;
  const t = p.tabelas[i];
  k = 1; x = y = 0; zi.style.transform = ""; zi.style.width = zi.style.height = ""; zi.onload = ajustar;
  zi.alt = "Tabela nutricional de " + p.nome; zi.src = url(t, "1024-1024");
  dz.showModal(); if (zi.complete) ajustar();
}
$("zfechar").onclick = () => dz.close();
$("zmais").onclick = () => zoom(k * 1.5);
$("zmenos").onclick = () => zoom(k / 1.5);
$("zajusta").onclick = () => { k = 1; x = y = 0; clamp(); };
vp.onwheel = (e) => { e.preventDefault(); zoom(k * (e.deltaY < 0 ? 1.2 : 1 / 1.2), ...rel(e)); };
vp.onpointerdown = (e) => { vp.setPointerCapture(e.pointerId); pt.set(e.pointerId, e); d0 = 0; };
vp.onpointermove = (e) => {
  const o = pt.get(e.pointerId); if (!o) return;
  pt.set(e.pointerId, e);
  if (pt.size === 1) { x += e.clientX - o.clientX; y += e.clientY - o.clientY; clamp(); return; }
  const [a, b] = [...pt.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  if (d0) zoom(k * d / d0, ...rel({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }));
  d0 = d;
};
vp.onpointerup = vp.onpointercancel = (e) => { pt.delete(e.pointerId); d0 = 0; };
addEventListener("resize", () => dz.open && ajustar());

/* Carregar enquanto o cliente mexe: a tabela (e a foto da ficha) dos primeiros resultados no ócio e depois de
   120 ms parado de digitar, e a do produto sob o dedo, o mouse ou o foco. Economia de dados ou rede 2G: só a tocada. */
const feitos = new Set(), guarda = [];
let fichaVez = 0;
let parado = 0;
const economia = () => { const c = navigator.connection; return !!(c && (c.saveData || /2g/.test(c.effectiveType || ""))); };
function pre(p) {
  if (!p || feitos.has(p.id) || feitos.size > 120) return;
  feitos.add(p.id);
  const im = (o, tam, sizes) => { const i = new Image(); i.decoding = "async"; i.sizes = sizes; i.srcset = srcset(o, tam); i.src = url(o, tam[1]); guarda.push(i); };
  if (!p.sem) im(p.tabelas[0], T_TAM, T_SIZES);
  if (p.foto.base) im(p.foto, F_TAM, F_SIZES);
}
function primeiros() { if (!economia() && !S.p) achar().slice(0, 3).forEach((x) => pre(x.p)); }
const sob = (e) => { const a = e.target.closest && e.target.closest("a.it"); if (a) pre(P.find((x) => x.id === a.dataset.p)); };
ul.addEventListener("pointerdown", sob, { passive: true });
ul.addEventListener("focusin", sob);
ul.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse" && !economia()) sob(e); }, { passive: true });

/* Início: dados que não chegaram ou vieram estragados = aviso com "Recarregar" (nunca uma página quebrada) */
try { lerDados(); prepara(); } catch (e) { P = []; }
if (!P.length) {
  document.documentElement.removeAttribute("data-qr");
  ul.replaceChildren(); $("cont").textContent = "";
  $("vazio-t").textContent = "Não foi possível carregar os produtos. Confira a internet e recarregue a página.";
  $("vazio-b").textContent = "Recarregar"; $("vazio-b").onclick = () => location.reload(); $("vazio").hidden = false;
  $("cbtn").style.display = "none";
  return;
}
montarPainel();
history.scrollRestoration = "manual";
ler(); if (S.p) ultimo = S.p;
try { aplicar(); } finally { document.documentElement.removeAttribute("data-qr"); }
(window.requestIdleCallback || setTimeout)(primeiros, { timeout: 3000 });
})();
