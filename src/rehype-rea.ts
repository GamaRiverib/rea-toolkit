/**
 * Plugin rehype con las convenciones de los REA:
 *  - Limpia párrafos vacíos y <br> repetidos que dejan los editores Markdown.
 *  - Agrupa el contenido por <h2> "N. Título" en <section class="s-N">.
 *  - Convierte el número del h2 en una insignia (<span class="num">).
 *  - Envuelve "Ruta Exploración" / "Ruta Laboratorio" (h3 y lo que sigue) en tarjetas.
 *  - Marca la sección 6 como imprimible y sus tablas de tarjetas como recortables.
 *  - Opción soloSeccion: devuelve únicamente esa sección (PDF de actividades).
 */
import type { Root, Element, ElementContent, RootContent, Text } from "hast";

type Nodo = RootContent | ElementContent;

const esElemento = (n: Nodo | undefined, tag?: string): n is Element =>
  !!n && n.type === "element" && (!tag || n.tagName === tag);

function texto(n: Nodo): string {
  if (n.type === "text") return n.value;
  if (n.type === "element") return n.children.map(texto).join("");
  return "";
}

const vacio = (s: string) => s.replace(/[\s\u00a0\u200b]/g, "") === "";

function limpiar(hijos: Nodo[]): Nodo[] {
  const out: Nodo[] = [];
  for (const n of hijos) {
    if (n.type === "element") {
      n.children = limpiar(n.children) as ElementContent[];
      // párrafos que solo contienen espacios o &nbsp;
      if (n.tagName === "p" && vacio(texto(n)) && !n.children.some((c) => esElemento(c, "img"))) continue;
      // <br> consecutivos → uno solo
      if (n.tagName === "br") {
        let j = out.length - 1;
        while (j >= 0 && out[j].type === "text" && vacio((out[j] as Text).value)) j--;
        if (j >= 0 && esElemento(out[j], "br")) continue;
      }
    }
    out.push(n);
  }
  // quitar <br> al inicio/fin de un contenedor
  while (out.length && (esElemento(out[0], "br") || (out[0].type === "text" && vacio((out[0] as Text).value) && out.length > 1 && esElemento(out[1], "br")))) out.shift();
  while (out.length && esElemento(out[out.length - 1], "br")) out.pop();
  return out;
}

function h(tag: string, clase: string | undefined, children: Nodo[]): Element {
  return {
    type: "element",
    tagName: tag,
    properties: clase ? { className: clase.split(" ") } : {},
    children: children as ElementContent[],
  };
}

function rutas(hijos: Nodo[]): Nodo[] {
  const out: Nodo[] = [];
  let actual: Element | null = null;
  for (const n of hijos) {
    if (esElemento(n, "h3")) {
      const t = texto(n).toLowerCase();
      const tipo = t.startsWith("ruta exploración") ? "exploracion" : t.startsWith("ruta laboratorio") ? "laboratorio" : null;
      if (tipo) {
        const etiqueta = h("span", "etiqueta", [
          { type: "text", value: tipo === "exploracion" ? "Ruta Exploración · 9 a 12 años" : "Ruta Laboratorio · 13 a 16 años" },
        ]);
        actual = h("div", `ruta ${tipo}`, [etiqueta]);
        out.push(actual);
        continue; // el h3 se sustituye por la etiqueta; el subtítulo (párrafo en negritas) queda como encabezado visual
      }
      actual = null;
    }
    if (actual) actual.children.push(n as ElementContent);
    else out.push(n);
  }
  return out;
}

export function rehypeRea(opciones: { soloSeccion?: number } = {}) {
  return (tree: Root) => {
    const hijos = limpiar(tree.children);
    const secciones: Element[] = [];
    const antes: Nodo[] = [];
    let actual: Element | null = null;

    for (const n of hijos) {
      if (esElemento(n, "h2")) {
        const m = texto(n).match(/^\s*(\d+)\.\s*(.*)$/);
        const num = m ? Number(m[1]) : 0;
        if (m) {
          n.children = [h("span", "num", [{ type: "text", value: String(num) }]), { type: "text", value: m[2] }];
        }
        if (num === 6) {
          n.children.push(h("span", "tag", [{ type: "text", value: "Imprimible" }]));
        }
        actual = h("section", `s-${num}`, [n]);
        secciones.push(actual);
        continue;
      }
      if (actual) actual.children.push(n as ElementContent);
      else antes.push(n);
    }

    for (const s of secciones) {
      s.children = rutas(s.children) as ElementContent[];
      if ((s.properties.className as string[]).includes("s-6")) {
        for (const c of s.children) {
          if (esElemento(c, "table") && /tarjeta\s*1/i.test(texto(c).slice(0, 200))) {
            const i = s.children.indexOf(c);
            const bloque = aTarjetas(c);
            // El título "Tarjetas recortables…" viaja con la rejilla para no quedar huérfano.
            let j = i - 1;
            while (j >= 0 && s.children[j].type === "text") j--;
            const previo = s.children[j];
            if (j >= 0 && esElemento(previo) && /tarjetas\s+recortables/i.test(texto(previo))) {
              bloque.children.unshift(previo);
              s.children.splice(j, i - j + 1, bloque);
            } else {
              s.children[i] = bloque;
            }
          }
        }
      }
    }

    const seleccion = opciones.soloSeccion
      ? secciones.filter((s) => (s.properties.className as string[]).includes(`s-${opciones.soloSeccion}`))
      : secciones;
    tree.children = (opciones.soloSeccion ? seleccion : [...antes, ...seleccion]) as RootContent[];
  };
}

/**
 * Tabla de tarjetas recortables → rejilla de tarjetas.
 * Las filas que solo dicen "Tarjeta N" son etiquetas de la fila siguiente;
 * cada etiqueta queda dentro de su tarjeta para que nada quede fuera del recorte.
 */
function aTarjetas(tabla: Element): Element {
  const filas: Element[] = [];
  const recorrer = (n: Element) => {
    for (const h of n.children) {
      if (!esElemento(h)) continue;
      if (h.tagName === "tr") filas.push(h);
      else recorrer(h);
    }
  };
  recorrer(tabla);
  const celdas = (tr: Element) => tr.children.filter((c): c is Element => esElemento(c, "td") || esElemento(c, "th"));
  const esEtiqueta = (tr: Element) => celdas(tr).every((c) => /^\s*tarjeta\s*\d+\s*$/i.test(texto(c)));

  const tarjetas: Element[] = [];
  let etiquetas: string[] = [];
  for (const tr of filas) {
    if (esEtiqueta(tr)) {
      etiquetas = celdas(tr).map((c) => texto(c).trim());
      continue;
    }
    celdas(tr).forEach((c, k) => {
      const contenido = c.children.filter((h) => !(esElemento(h, "br")));
      tarjetas.push({
        type: "element",
        tagName: "div",
        properties: { className: ["tarjeta"] },
        children: [
          { type: "element", tagName: "span", properties: { className: ["tarjeta-num"] }, children: [{ type: "text", value: etiquetas[k] ?? "" }] },
          { type: "element", tagName: "div", properties: { className: ["tarjeta-cuerpo"] }, children: contenido },
        ],
      });
    });
    etiquetas = [];
  }
  const rejilla: Element = { type: "element", tagName: "div", properties: { className: ["tarjetas"] }, children: tarjetas };
  return { type: "element", tagName: "div", properties: { className: ["bloque-tarjetas"] }, children: [rejilla] };
}
