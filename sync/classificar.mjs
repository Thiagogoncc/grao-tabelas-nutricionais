// classificar.mjs: decide se uma imagem da galeria e a TABELA NUTRICIONAL, a FOTO do produto ou INCERTA.
// Tudo offline e gratis: sinais de pixel (sharp) + OCR em portugues (tesseract.js), sem nenhuma API paga.
// Regra de ouro: errar para o lado seguro. Na duvida, "incerta" (nunca vira tabela sozinha).
// A regra esta descrita em RELATORIO.md, secao "Regra do classificador".
import sharp from "sharp";
import { semAcento } from "./catalogo.mjs";

export const VERSAO = 2; // sobe quando a regra muda: imagens.json com versao antiga e reclassificado

// ---------- Sinais de pixel (baratos, cerca de 30 ms) ----------
export async function medirPixels(buf) {
  const L = 256;
  const { data } = await sharp(buf).flatten({ background: "#ffffff" }).resize(L, L, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let branco = 0, escuro = 0, satSoma = 0, borda = 0;
  const cinza = new Float32Array(L * L);
  const cores = new Map();
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx ? (mx - mn) / mx : 0;
    satSoma += sat;
    if (mn > 215 && sat < 0.12) branco++;
    if (mx < 90) escuro++;
    cinza[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    const k = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    cores.set(k, (cores.get(k) || 0) + 1);
  }
  // Densidade de borda vertical (texto) e linhas horizontais longas (grade da tabela).
  let linhas = 0;
  for (let y = 1; y < L - 1; y++) {
    let corrida = 0, maior = 0;
    for (let x = 0; x < L; x++) {
      const p = y * L + x;
      if (x > 0 && Math.abs(cinza[p] - cinza[p - 1]) > 60) borda++;
      // pixel de linha: bem mais escuro que o de cima ou o de baixo
      const escLinha = cinza[p] < 140 && (cinza[p - L] - cinza[p] > 50 || cinza[p + L] - cinza[p] > 50);
      corrida = escLinha ? corrida + 1 : 0;
      if (corrida > maior) maior = corrida;
    }
    if (maior > L * 0.45) linhas++;
  }
  const n = L * L;
  const ordenadas = [...cores.values()].sort((a, b) => b - a);
  const top4 = ordenadas.slice(0, 4).reduce((a, b) => a + b, 0) / n;
  return {
    branco: +(branco / n).toFixed(3),
    escuro: +(escuro / n).toFixed(3),
    saturacao: +(satSoma / n).toFixed(3),
    borda: +(borda / n).toFixed(3),
    linhas,
    cores4: +top4.toFixed(3),
  };
}

// Fracao das 4 cores dominantes a partir da qual a imagem e "arte" (cartao desenhado) e nao foto.
// Medido no conjunto rotulado: tabelas 0,38 a 0,81 (mediana 0,64); fotos de produto mediana 0,35.
export const ARTE_CORES4 = 0.38;

// ---------- OCR ----------
// Um agendador com N trabalhadores (OCR em paralelo nos nucleos da maquina), aberto so quando ha imagem nova
// (a rodada sem imagem nova nem baixa o idioma do OCR).
const opcoesOcr = { cachePath: undefined, n: 2 };
export const configurarOcr = (o) => Object.assign(opcoesOcr, o);
let worker = null;
export function abrirOcr() {
  worker ||= (async () => {
    const { createWorker, createScheduler } = await import("tesseract.js");
    const s = createScheduler();
    for (let i = 0; i < opcoesOcr.n; i++) s.addWorker(await createWorker("por", 1, { cachePath: opcoesOcr.cachePath, logger: () => {} }));
    return { recognize: (img) => s.addJob("recognize", img), terminate: () => s.terminate() };
  })();
  return worker;
}
export async function fecharOcr() { if (worker) { const w = await worker; worker = null; await w.terminate(); } }

// Termos da tabela (texto sem acento, minusculo). Tolerantes a erro tipico de OCR.
const TITULO = [/informac[ao]o nutricional/, /informa\w{0,4}o nutri/, /nutrition facts/];
const ENERGIA = [/valor energ[eé]tico/, /valor energ/, /\bkcal\b/, /\bkj\b/];
const NUTRIENTES = {
  carboidrato: /carboidrat/,
  proteina: /prote[il]na/,
  gordura: /gordura/,
  sodio: /s[oó]dio/,
  fibra: /fibra/,
  acucar: /a[cç][uú]car/,
  porcao: /por[cç][aã]o|por[cç][oõ]es/,
  vd: /%\s*v\.?\s*d|valores? di[aá]rio/,
  trans: /\btrans\b/,
  saturada: /saturad/,
};

export function lerTermos(texto) {
  const t = semAcento(texto).replace(/[|]/g, " ");
  const achados = Object.entries(NUTRIENTES).filter(([, re]) => re.test(t)).map(([k]) => k);
  return {
    titulo: TITULO.some((re) => re.test(t)),
    energia: ENERGIA.some((re) => re.test(t)),
    nutrientes: achados,
  };
}

// Decisao a partir dos termos do OCR e dos pixels. Documentada no RELATORIO.md.
export function decidir(termos, px) {
  const n = termos.nutrientes.length;
  const essenciais = ["carboidrato", "proteina", "gordura", "sodio"].filter((k) => termos.nutrientes.includes(k)).length;
  const cabecalho = termos.titulo || termos.energia;
  const tem = (k) => termos.nutrientes.includes(k);
  // Arte de tabela (cartao desenhado, poucas cores chapadas) x foto (embalagem fotografada, muitas cores).
  const arte = px.cores4 >= ARTE_CORES4;
  if (arte) {
    // (A) cabecalho + os 4 essenciais + 6 termos; (B) titulo E energia + 3 essenciais + 6 termos
    // (o OCR as vezes perde uma linha); (C) sem cabecalho legivel, 3 essenciais + porcao + %VD + 9 termos.
    const a = cabecalho && essenciais === 4 && n >= 6;
    const b = termos.titulo && termos.energia && essenciais >= 3 && n >= 6;
    const c = essenciais >= 3 && tem("porcao") && tem("vd") && n >= 9;
    if (a || b || c) {
      const conf = Math.min(0.99, (a ? 0.9 : 0.85) + 0.01 * (n - 6) + (termos.titulo ? 0.03 : 0));
      return { tipo: "tabela", confianca: +conf.toFixed(2), metodo: "pixel+ocr" };
    }
  } else if (termos.titulo && termos.energia && essenciais === 4 && n >= 8) {
    // Foto (verso da embalagem): so com a tabela inteira lida, titulo, energia, os 4 essenciais e 8 termos.
    return { tipo: "tabela", confianca: +Math.min(0.95, 0.85 + 0.01 * (n - 8)).toFixed(2), metodo: "ocr-foto-embalagem" };
  }
  // Algum sinal de tabela, mas sem leitura completa: duvida, vai para revisao.
  if (cabecalho || essenciais >= 2 || n >= 4) {
    return { tipo: "incerta", confianca: 0.5, metodo: "ocr-parcial" };
  }
  return { tipo: "produto", confianca: n === 0 ? 0.95 : 0.85, metodo: "ocr-sem-tabela" };
}

// Junta os termos de duas leituras (o que uma perdeu a outra pode ter lido).
export const juntarTermos = (a, b) => ({ titulo: a.titulo || b.titulo, energia: a.energia || b.energia, nutrientes: [...new Set([...a.nutrientes, ...b.nutrientes])] });
const algumTermo = (t) => t.titulo || t.energia || t.nutrientes.length > 0;

// Leitura 2 (reforcada): 2x maior, contraste esticado e, com fundo escuro, cores invertidas (texto preto no branco).
async function imagemReforcada(buf) {
  const { width } = await sharp(buf).metadata();
  const media = (await sharp(buf).flatten({ background: "#ffffff" }).grayscale().stats()).channels[0].mean;
  let img = sharp(buf).flatten({ background: "#ffffff" }).grayscale().resize(Math.round(width * 2)).normalise();
  if (media < 128) img = img.negate({ alpha: false });
  return img.png().toBuffer();
}

// Classifica um buffer de imagem (versao 1024). Leitura 1 em toda imagem; leitura 2 so quando a 1 achou
// algum termo de tabela sem fechar a decisao. Os pixels decidem arte x foto (regra mais dura para foto).
export async function classificarBuffer(buf, { ocr } = {}) {
  const px = await medirPixels(buf);
  const w = ocr || (await abrirOcr());
  const { data } = await w.recognize(await sharp(buf).flatten({ background: "#ffffff" }).grayscale().png().toBuffer());
  let termos = lerTermos(data.text || "");
  let d = decidir(termos, px), leituras = 1;
  if (d.tipo !== "tabela" && algumTermo(termos)) {
    const r2 = await w.recognize(await imagemReforcada(buf));
    termos = juntarTermos(termos, lerTermos(r2.data.text || ""));
    d = decidir(termos, px);
    leituras = 2;
  }
  return { ...d, medidas: { ...px, leituras, termos: termos.nutrientes.length, titulo: termos.titulo, energia: termos.energia } };
}
