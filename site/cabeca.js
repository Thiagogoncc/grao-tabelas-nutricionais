/* Link do QR (?p=<id> ou ?s=<slug>): pede a tabela do produto (versão de 640; a foto vem depois da tabela, ver app.js) antes de o resto da página chegar.
   Os tamanhos e o "sizes" são os mesmos da ficha (app.js), para o navegador reaproveitar o download. */
(function () {
  try {
    var q = new URLSearchParams(location.search), v = q.get("p") || q.get("s");
    if (!v) return;
    document.documentElement.setAttribute("data-qr", ""); // a lista desenhada no HTML espera o app.js (não baixa 60 miniaturas antes da tabela)
    var d = JSON.parse(document.getElementById("dados").textContent), p = null;
    for (var i = 0; i < d.p.length && !p; i++) if (d.p[i].i === v || d.p[i].s === v || d.p[i].q === v) p = d.p[i];
    if (!p) return;
    var base = function (b) { return /^https:/.test(b) ? b : d.b + b; };
    var larg = function (w, h, s) { return s === "1024-1024" ? Math.round(w * Math.min(1, 1024 / Math.max(w, h))) : Math.min(+s.split("-")[0], w); };
    var set = function (o, ts) { var vis = {}, r = []; ts.forEach(function (s) { var w = larg(o[1], o[2], s); if (!vis[w]) { vis[w] = 1; r.push(base(o[0]) + "-" + s + ".webp " + w + "w"); } }); return r.join(", "); };
    var pre = function (o, ts, sizes, alta) {
      var l = document.createElement("link");
      l.rel = "preload"; l.as = "image"; l.setAttribute("imagesrcset", set(o, ts)); l.setAttribute("imagesizes", sizes);
      if (alta) l.setAttribute("fetchpriority", "high");
      document.head.appendChild(l);
    };
    if (p.t[0]) pre(p.t[0], ["480-0", "640-0"], "(min-width:1000px) 560px, (min-width:720px) 480px, 100vw", true);
  } catch (e) { /* sem preload: a ficha carrega a imagem do jeito normal */ }
})();
