# rea-toolkit

Herramientas compartidas para producir **Recursos Educativos Abiertos (REA)** con el enfoque *Content-as-Code*: los módulos se escriben en Markdown dentro del repositorio de cada REA y este toolkit genera los entregables con el estilo de [gamarivera.dev](https://gamarivera.dev).

## Qué genera

A partir de `series.yaml` y la carpeta `fuentes-editables/` de un repositorio REA:

| Salida | Contenido |
| --- | --- |
| `dist/pdf-lectura/<slug>-v<versión>.pdf` | Cuadernillo a color: portada, secciones numeradas, rutas Exploración/Laboratorio, colofón con licencia y DOI. |
| `dist/pdf-actividades-bn/actividad-<actividad>.pdf` | Solo la sección 6 (actividad desconectada), en blanco y negro para fotocopiar, con tarjetas recortables. |
| `dist/pdf-lectura/serie-completa-<serie>-v<versión>.pdf` | Todos los documentos en un solo archivo. |
| `dist/html/<slug>.html` | HTML intermedio (útil para revisar o para el sitio web). |

Los PDF salen etiquetados (accesibles) y con marcadores de navegación.

## Requisitos

- Node.js 22 o superior.
- Google Chrome o Microsoft Edge instalado (se usa para imprimir el PDF). Para otra ruta, define `CHROME_PATH`.

## Uso

```bash
npm ci
npm run pdf -- --repo ../rea-bajo-el-cofre-de-la-ia            # todo
npm run pdf -- --repo ../rea-bajo-el-cofre-de-la-ia --solo m01  # un documento
npm run pdf -- --repo ../rea-bajo-el-cofre-de-la-ia --sin-serie # sin el PDF integrado
```

## Convenciones del repositorio REA

`series.yaml` (metadatos comunes):

```yaml
serie:
  titulo: "Bajo el cofre de la IA"
  subtitulo: "…"
  version: "1.0.0"
  fecha: "Diciembre de 2026"
  concept_doi: "10.5281/zenodo.XXXXXXX"
  publico: "9 a 16 años"
  autor: "Nombre Apellido"
  autoria: "Investigador independiente"
  orcid: ""
  sitio: "gamarivera.dev"
  repositorio: "https://github.com/…"
  licencia: "CC BY-SA 4.0"
  licencia_url: "https://creativecommons.org/licenses/by-sa/4.0/deed.es"
  total_modulos: 6
  fuentes: "fuentes-editables"   # opcional
```

Cada archivo de `fuentes-editables/` abre con un frontmatter:

```yaml
---
id: "m01"                 # guia | m01…m06
tipo: "modulo"            # modulo | guia
numero: 1
titulo: "¿Receta o aprendizaje? El mapa de la IA"
slug: "01-receta-o-aprendizaje"
actividad: "m1-tarjetas-clasificacion"   # opcional, nombre del PDF B/N
---
```

El cuerpo usa secciones `## N. Título`. La sección 6 es la actividad imprimible; los subtítulos `### Ruta Exploración` y `### Ruta Laboratorio` se convierten en tarjetas; la tabla de la sección 6 que contiene "Tarjeta" se marca como recortable.

## Estructura

```
src/build.ts               CLI: Markdown → HTML → PDF (Playwright + Chrome)
src/rehype-rea.ts          Transformaciones de estructura (secciones, rutas, tarjetas)
plantillas/tema-gamarivera print.css (color), bn.css (actividades B/N), fuentes
```

## Licencias

- Código: MIT ([LICENSE](LICENSE)).
- Tipografías Inter y JetBrains Mono: SIL Open Font License 1.1 (ver `plantillas/tema-gamarivera/fonts/`).
