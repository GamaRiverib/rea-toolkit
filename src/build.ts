#!/usr/bin/env tsx
/**
 * rea-pdf · Markdown (fuentes-editables/) → HTML con estilo gamarivera.dev → PDF
 *
 * Uso:
 *   npx tsx src/build.ts --repo ../rea-bajo-el-cofre-de-la-ia [--solo m01] [--sin-serie]
 *
 * Genera en <repo>/dist/:
 *   pdf-lectura/<slug>-v<version>.pdf          (a color, con portada)
 *   pdf-actividades-bn/actividad-<actividad>.pdf (solo sección 6, blanco y negro)
 *   pdf-lectura/serie-completa-<serie>-v<version>.pdf
 *   html/<slug>.html                            (para revisión y reutilización web)
 *
 * Navegador: usa CHROME_PATH si existe; si no, Chrome o Edge instalados
 * (en Windows, Edge siempre está disponible).
 */
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import YAML from "yaml";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkFrontmatter from "remark-frontmatter";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import { chromium, type Browser } from "playwright-core";
import { rehypeRea } from "./rehype-rea.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMA = path.resolve(__dirname, "../plantillas/tema-gamarivera");

interface Serie {
  titulo: string;
  subtitulo: string;
  version: string;
  fecha: string;
  concept_doi: string;
  publico: string;
  autor: string;
  autoria: string;
  orcid?: string;
  sitio: string;
  repositorio: string;
  licencia: string;
  licencia_url: string;
  total_modulos: number;
  /** Carpeta de fuentes Markdown dentro del repositorio (por omisión "fuentes-editables"). */
  fuentes?: string;
}

interface Doc {
  id: string;
  tipo: "modulo" | "guia";
  numero: number;
  titulo: string;
  slug: string;
  /** Nombre del PDF de actividad, p. ej. "m1-tarjetas-clasificacion" (opcional). */
  actividad?: string;
  cuerpo: string; // markdown sin frontmatter
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function leerDocs(repo: string, carpeta: string): Promise<Doc[]> {
  const dir = path.join(repo, carpeta);
  const archivos = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  const docs: Doc[] = [];
  for (const f of archivos) {
    const raw = (await readFile(path.join(dir, f), "utf8")).replace(/\r\n/g, "\n");
    const m = raw.match(/^---\n([\s\S]*?)\n---\n/);
    if (!m) throw new Error(`Falta frontmatter en ${f}`);
    const fm = YAML.parse(m[1]);
    docs.push({ ...fm, cuerpo: raw.slice(m[0].length) });
  }
  return docs;
}

async function mdAHtml(md: string, opciones: { soloSeccion?: number } = {}): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkFrontmatter)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSlug)
    .use(rehypeRea, opciones)
    .use(rehypeStringify)
    .process(md);
  return String(file);
}

function etiquetaModulo(doc: Doc, serie: Serie) {
  return doc.tipo === "guia" ? "Guía +1" : `Módulo ${doc.numero} de ${serie.total_modulos}`;
}

function portada(doc: Doc, serie: Serie): string {
  const doi = serie.concept_doi.includes("X") ? "DOI pendiente de asignación" : `doi.org/${serie.concept_doi}`;
  return `
<section class="portada">
  <div class="logo" aria-label="gamarivera.dev"><span>gama</span><span class="caja">rivera</span><span>.dev</span><span class="cursor">|</span></div>
  <div class="eyebrow">Recurso Educativo Abierto · ${esc(etiquetaModulo(doc, serie))}</div>
  <p class="serie">${esc(serie.titulo)}</p>
  <h1>${esc(doc.titulo)}</h1>
  <p class="subtitulo">${esc(serie.subtitulo)}</p>
  <div class="chips">
    <span class="chip acento">${esc(serie.publico.split("·")[0].trim())}</span>
    <span class="chip">45–50 min</span>
    <span class="chip">Sin computadora</span>
    <span class="chip">v${esc(serie.version)}</span>
  </div>
  <div class="pie">
    <div>
      <strong>${esc(serie.autor)}</strong><br>
      ${esc(serie.autoria)} · ${esc(serie.sitio)}<br>
      <span class="doi">${esc(doi)}</span> · ${esc(serie.fecha)}
    </div>
    <span class="cc">${esc(serie.licencia)}</span>
  </div>
</section>`;
}

function colofon(serie: Serie): string {
  return `
<section class="colofon">
  <h2>Acerca de esta obra</h2>
  <p><strong>${esc(serie.titulo)}</strong> — ${esc(serie.subtitulo)}. Versión ${esc(serie.version)}, ${esc(serie.fecha)}.</p>
  <p>Autor: ${esc(serie.autor)} (${esc(serie.autoria)}, ${esc(serie.sitio)}).</p>
  <p>Licencia <a href="${esc(serie.licencia_url)}">${esc(serie.licencia)}</a>: puedes copiar, adaptar y redistribuir esta obra citando la autoría y compartiendo tus adaptaciones con la misma licencia.</p>
  <p>Fuente editable: <a href="${esc(serie.repositorio)}">${esc(serie.repositorio.replace("https://", ""))}</a>. Descarga oficial y cita: <a href="https://doi.org/${esc(serie.concept_doi)}">doi.org/${esc(serie.concept_doi)}</a>.</p>
  <p>Tipografías Inter y JetBrains Mono (SIL Open Font License 1.1).</p>
</section>`;
}

function pagina(cuerpo: string, serie: Serie, titulo: string, bn = false): string {
  const css = [pathToFileURL(path.join(TEMA, "print.css")).href];
  if (bn) css.push(pathToFileURL(path.join(TEMA, "bn.css")).href);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${esc(titulo)}</title>
<meta name="author" content="${esc(serie.autor)}">
${css.map((h) => `<link rel="stylesheet" href="${h}">`).join("\n")}
</head>
<body>
${cuerpo}
</body>
</html>`;
}

/**
 * Chrome no soporta string-set/string(): los encabezados de página se generan
 * como una página con nombre por documento (@page m-<id>) con texto literal.
 */
function cssStr(s: string): string {
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function metaStrings(doc: Doc, serie: Serie, bn = false): string {
  const izq = `${serie.titulo} · ${etiquetaModulo(doc, serie)}${bn ? " · Actividad imprimible" : ""}`;
  const der = bn ? "" : `@top-right { content: ${cssStr("v" + serie.version)}; }`;
  return `<style>@page m-${doc.id} { @top-left { content: ${cssStr(izq)}; } ${der} }
.pag-${doc.id} { page: m-${doc.id}; }</style>`;
}

function envolver(doc: Doc, html: string): string {
  return `<main class="pag-${doc.id}">${html}</main>`;
}

async function abrirNavegador(): Promise<Browser> {
  const ruta = process.env.CHROME_PATH;
  if (ruta && existsSync(ruta)) return chromium.launch({ executablePath: ruta });
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel });
    } catch {
      /* probar el siguiente */
    }
  }
  throw new Error("No encontré Chrome ni Edge. Define CHROME_PATH con la ruta del navegador.");
}

async function aPdf(browser: Browser, html: string, salida: string, titulo: string) {
  const tmp = salida.replace(/\.pdf$/, ".html");
  await writeFile(tmp, html, "utf8");
  const page = await browser.newPage();
  await page.goto(pathToFileURL(tmp).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: salida,
    preferCSSPageSize: true,
    printBackground: true,
    tagged: true, // PDF etiquetado (accesibilidad)
    outline: true, // marcadores a partir de los encabezados
  });
  await page.close();
  console.log(`  ✓ ${path.relative(process.cwd(), salida)}  (${titulo})`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      repo: { type: "string", default: "." },
      solo: { type: "string" },
      "sin-serie": { type: "boolean", default: false },
    },
  });
  const repo = path.resolve(values.repo!);
  const serie: Serie = YAML.parse(await readFile(path.join(repo, "series.yaml"), "utf8")).serie;
  let docs = await leerDocs(repo, serie.fuentes ?? "fuentes-editables");
  if (values.solo) docs = docs.filter((d) => d.id === values.solo);

  const dist = path.join(repo, "dist");
  const dirLectura = path.join(dist, "pdf-lectura");
  const dirBn = path.join(dist, "pdf-actividades-bn");
  const dirHtml = path.join(dist, "html");
  await Promise.all([dirLectura, dirBn, dirHtml].map((d) => mkdir(d, { recursive: true })));

  const browser = await abrirNavegador();
  const partesSerie: string[] = [];
  try {
    for (const doc of docs) {
      const html = await mdAHtml(doc.cuerpo);
      const cuerpo = `${portada(doc, serie)}\n${metaStrings(doc, serie)}\n${envolver(doc, html)}`;
      partesSerie.push(cuerpo);
      const titulo = `${doc.titulo} · ${serie.titulo}`;
      await writeFile(path.join(dirHtml, `${doc.slug}.html`), pagina(cuerpo, serie, titulo), "utf8");
      await aPdf(
        browser,
        pagina(cuerpo + colofon(serie), serie, titulo),
        path.join(dirLectura, `${doc.slug}-v${serie.version}.pdf`),
        titulo
      );

      if (doc.tipo === "modulo") {
        const act = await mdAHtml(doc.cuerpo, { soloSeccion: 6 });
        const cuerpoBn = `${metaStrings(doc, serie, true)}${envolver(doc, act)}`;
        await aPdf(
          browser,
          pagina(cuerpoBn, serie, `Actividad · ${titulo}`, true),
          path.join(dirBn, `actividad-${doc.actividad ?? doc.id}.pdf`),
          `Actividad ${doc.id}`
        );
      }
    }

    if (!values.solo && !values["sin-serie"]) {
      const slugSerie = serie.titulo
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      await aPdf(
        browser,
        pagina(partesSerie.join("\n") + colofon(serie), serie, `${serie.titulo} · Serie completa`),
        path.join(dirLectura, `serie-completa-${slugSerie}-v${serie.version}.pdf`),
        "Serie completa"
      );
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
