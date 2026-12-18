/**
 * rea-audio · Guion YAML → locución por escena → master.wav + timeline.json (audio-first)
 *
 *   npm run audio -- --repo ../rea-bajo-el-cofre-de-la-ia --video 01 --proveedor borrador
 *   npm run audio -- --repo ../rea-bajo-el-cofre-de-la-ia --video 01 --proveedor elevenlabs
 *   npm run audio -- --repo ../rea-bajo-el-cofre-de-la-ia --video 01 --proveedor gemini --voz Puck
 *
 * Cada escena se sintetiza por separado y se guarda en caché por hash de
 * (texto + contexto vecino + voz). Cambiar una frase solo regenera esa escena.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import YAML from "yaml";
import { aPalabras, buscarDisparador, concatenar, duracionWav } from "./audio-util.js";
import { crearProveedor } from "./proveedores.js";
import type { AudioEscena, ConfigVideo, EscenaTimeline, GuionVideo, Timeline } from "./tipos.js";

const limpiar = (s: string) => s.replace(/\s+/g, " ").trim();

async function main() {
  const { values } = parseArgs({
    options: {
      repo: { type: "string", default: "." },
      video: { type: "string" },
      proveedor: { type: "string", default: "borrador" },
      // Prueba otra voz sin editar archivos: nombre de Gemini (Kore, Puck…) o Voice ID de ElevenLabs.
      voz: { type: "string" },
    },
  });
  const raizToolkit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const env = path.join(raizToolkit, ".env");
  if (existsSync(env)) process.loadEnvFile(env);

  const dirVideos = path.join(path.resolve(values.repo!), "videos");
  const cfg: ConfigVideo = YAML.parse(await readFile(path.join(dirVideos, "configuracion.yaml"), "utf8"));
  const archivos = (await readdir(dirVideos)).filter((f) => /^video_.*\.ya?ml$/.test(f)).sort();
  const elegidos = values.video ? archivos.filter((f) => f.includes(values.video!)) : archivos;
  if (!elegidos.length) throw new Error(`No hay guiones que coincidan con "${values.video}" en ${dirVideos}`);

  if (values.voz) {
    if (values.proveedor === "gemini") cfg.voz.gemini = { ...cfg.voz.gemini, voz: values.voz } as typeof cfg.voz.gemini;
    if (values.proveedor === "elevenlabs") process.env.ELEVENLABS_VOICE_ID = values.voz;
  }
  const prov = crearProveedor(values.proveedor!, cfg);
  const cache = path.join(dirVideos, ".cache", "tts");
  await mkdir(cache, { recursive: true });

  for (const archivo of elegidos) {
    const guion: GuionVideo = YAML.parse(await readFile(path.join(dirVideos, archivo), "utf8"));
    console.log(`\n▶ ${guion.video_id} · ${prov.nombre}`);
    const textos = guion.escenas.map((e) => limpiar(e.audio_texto));
    const audios: AudioEscena[] = [];

    for (const [i, e] of guion.escenas.entries()) {
      const ctx = { anterior: textos[i - 1], siguiente: textos[i + 1] };
      const hash = createHash("sha256").update(JSON.stringify([prov.firma(), textos[i], ctx])).digest("hex").slice(0, 16);
      const base = path.join(cache, `${e.id}-${hash}`);
      const meta = `${base}.json`;
      let a: AudioEscena;
      if (existsSync(meta) && existsSync(`${base}.wav`)) {
        a = JSON.parse(await readFile(meta, "utf8"));
        console.log(`  · ${e.id}: caché (${a.duracion.toFixed(2)} s)`);
      } else {
        a = await prov.sintetizar(textos[i], ctx, base);
        await writeFile(meta, JSON.stringify(a), "utf8");
        console.log(`  ✓ ${e.id}: ${a.duracion.toFixed(2)} s (referencia ${e.duracion_ref_seg ?? "?"} s)`);
      }
      audios.push(a);
    }

    const salida = path.join(dirVideos, "dist", `${guion.video_id}-${prov.nombre}${values.voz ? "-" + values.voz.replace(/[^\w-]/g, "") : ""}`);
    await mkdir(salida, { recursive: true });
    const tmp = await mkdtemp(path.join(tmpdir(), "rea-audio-"));
    const n = guion.escenas.length;
    const pausas = guion.escenas.map((e, i) =>
      i < n - 1 ? (e.pausa_despues_ms ?? cfg.formato.pausa_entre_escenas_ms) / 1000 : (guion.cola_ms ?? e.pausa_despues_ms ?? 0) / 1000,
    );
    const entrada = (guion.entrada_ms ?? 0) / 1000;
    const master = path.join(salida, "master.wav");
    try {
      await concatenar(audios.map((a) => a.wav), pausas, cfg.formato.loudness_lufs, master, tmp, entrada);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }

    let t = entrada;
    const escenas: EscenaTimeline[] = guion.escenas.map((e, i) => {
      const a = audios[i];
      const inicio = t;
      const palabras = aPalabras(a.caracteres).map((p) => ({ texto: p.texto, inicio: inicio + p.inicio, fin: inicio + p.fin }));
      const sfx = (e.sfx ?? []).map((s) => {
        const k = buscarDisparador(palabras, s.en_palabra);
        if (k < 0) console.warn(`  ! ${e.id}: no encontré "${s.en_palabra}" en la narración; SFX al inicio de la escena`);
        return { efecto: s.efecto, volumen: s.volumen ?? 0.5, en_palabra: s.en_palabra, encontrada: k >= 0, t: k >= 0 ? palabras[k].inicio : inicio };
      });
      t += a.duracion + pausas[i];
      return {
        id: e.id,
        inicio,
        fin: inicio + a.duracion,
        duracion: a.duracion,
        texto: textos[i],
        texto_en_pantalla: e.texto_en_pantalla,
        palabras,
        sfx,
        coreografia_visual: e.coreografia_visual,
      };
    });

    const duracion = await duracionWav(master);
    const timeline: Timeline = {
      video_id: guion.video_id,
      titulo: guion.titulo,
      proveedor: prov.nombre,
      marcas: audios.every((a) => a.marcas === "exactas") ? "exactas" : "estimadas",
      fps: cfg.formato.fps,
      width: cfg.formato.width,
      height: cfg.formato.height,
      duracion,
      audio: "master.wav",
      escenas,
    };
    await writeFile(path.join(salida, "timeline.json"), JSON.stringify(timeline, null, 2), "utf8");
    // Para animaciones que se abren con file:// (sin fetch): <script src="timeline.js"> expone window.VOZ_TIMELINE.
    await writeFile(path.join(salida, "timeline.js"), `window.VOZ_TIMELINE = ${JSON.stringify(timeline)};\n`, "utf8");
    await copyFile(path.join(dirVideos, archivo), path.join(salida, "guion.yaml"));
    const objetivo = guion.duracion_objetivo_seg;
    console.log(`  = ${duracion.toFixed(1)} s${objetivo ? ` (objetivo ${objetivo} s)` : ""} · marcas ${timeline.marcas}`);
    console.log(`  → ${path.relative(process.cwd(), salida)}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1; // sin process.exit: en Windows corta handles abiertos y Node aborta (libuv)
});
