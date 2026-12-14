// medir-acerto.mjs: compara o classificador com os rotulos feitos a mao (saida/rotulos.json, 187 imagens
// olhadas uma a uma nos mosaicos saida/mosaicos/lote-*.png).
// Uso: node medir-acerto.mjs                 (resultado final: estado/imagens.json da ultima rodada)
//      node medir-acerto.mjs --leitura1      (so a 1a leitura de OCR, regra atual: saida/_probe/todos.json)
// Grava saida/acerto.json (ou acerto-leitura1.json) com a matriz e a lista de erros.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decidir } from "./classificar.mjs";
import { baseDe } from "./catalogo.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ler = (f) => JSON.parse(fs.readFileSync(path.join(AQUI, f), "utf8"));

export function avaliar(rot, previsto) {
  const m = { vp: 0, fp: 0, fn: 0, vn: 0, incertaTabela: 0, incertaProduto: 0 };
  const erros = [];
  for (const x of rot) {
    const d = previsto(x);
    const ehTab = x.verdade === "tabela";
    if (!d) { erros.push({ n: x.n, rot: x.rot, verdade: x.verdade, previsto: "sem resultado" }); continue; }
    if (d.tipo === "incerta") { ehTab ? m.incertaTabela++ : m.incertaProduto++; erros.push({ n: x.n, rot: x.rot, verdade: x.verdade, previsto: "incerta", det: d.det }); }
    else if (d.tipo === "tabela") { if (ehTab) m.vp++; else { m.fp++; erros.push({ n: x.n, rot: x.rot, verdade: x.verdade, previsto: "tabela", det: d.det }); } }
    else if (ehTab) { m.fn++; erros.push({ n: x.n, rot: x.rot, verdade: x.verdade, previsto: d.tipo, det: d.det }); }
    else m.vn++;
  }
  const tabelas = m.vp + m.fn + m.incertaTabela;
  return { ...m, total: rot.length, tabelasReais: tabelas, precisao: m.vp + m.fp ? +(m.vp / (m.vp + m.fp)).toFixed(4) : null, cobertura: tabelas ? +(m.vp / tabelas).toFixed(4) : null, erros };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rot = ler("saida/rotulos.json");
  let previsto, saida;
  if (process.argv.includes("--leitura1")) {
    const todos = ler("saida/_probe/todos.json");
    previsto = (x) => todos[x.arq] && { ...decidir(todos[x.arq].termos, todos[x.arq].px), det: todos[x.arq].termos };
    saida = "saida/acerto-leitura1.json";
  } else {
    const cat = ler("saida/catalogo.json");
    const img = ler("estado/imagens.json");
    const porId = new Map(cat.permitidos.map((p) => [p.id, p]));
    previsto = (x) => { const r = img[baseDe(porId.get(x.prod).imagens[x.i])]; return r && { ...r, det: r.medidas }; };
    saida = "saida/acerto.json";
  }
  const a = avaliar(rot, previsto);
  fs.writeFileSync(path.join(AQUI, saida), JSON.stringify(a, null, 1));
  const { erros, ...resumo } = a;
  console.log(JSON.stringify(resumo));
  for (const e of erros) console.log(e.n, e.rot, e.verdade, "->", e.previsto, JSON.stringify(e.det));
}
