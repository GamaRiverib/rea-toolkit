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
            c.properties = { ...c.properties, className: ["recortable"] };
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
