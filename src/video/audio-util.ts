/** Utilidades de audio con ffmpeg (ffmpeg-static si no hay FFMPEG_PATH). */
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";
import type { MarcaCaracter, Palabra } from "./tipos.js";

const run = promisify(execFile);
export const TASA = 44100;

function ffmpeg(): string {
  const ruta = process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null);
  if (!ruta) throw new Error("No encontré ffmpeg: instala ffmpeg-static o define FFMPEG_PATH.");
  return ruta;
}

async function ff(args: string[]): Promise<string> {
  const { stderr } = await run(ffmpeg(), ["-hide_banner", "-y", ...args], { maxBuffer: 64 * 1024 * 1024 });
  return stderr;
}

/** Convierte cualquier audio a WAV PCM 16 bits, mono, 44.1 kHz. */
export async function aWav(entrada: string, salida: string, formatoCrudo?: { tasa: number }): Promise<void> {
  const pre = formatoCrudo ? ["-f", "s16le", "-ar", String(formatoCrudo.tasa), "-ac", "1"] : [];
  await ff([...pre, "-i", entrada, "-ac", "1", "-ar", String(TASA), "-c:a", "pcm_s16le", salida]);
}

export async function silencio(segundos: number, salida: string): Promise<void> {
  await ff(["-f", "lavfi", "-i", `anullsrc=r=${TASA}:cl=mono`, "-t", segundos.toFixed(3), "-c:a", "pcm_s16le", salida]);
}

/** Duración exacta leyendo el encabezado WAV (busca el bloque "data"). */
export async function duracionWav(ruta: string): Promise<number> {
  const b = await readFile(ruta);
  const canales = b.readUInt16LE(22);
  const tasa = b.readUInt32LE(24);
  const bits = b.readUInt16LE(34);
  let i = 12;
  while (i < b.length - 8) {
    const id = b.toString("ascii", i, i + 4);
    const tam = b.readUInt32LE(i + 4);
    if (id === "data") return tam / (tasa * canales * (bits / 8));
    i += 8 + tam + (tam % 2);
  }
  throw new Error(`WAV sin bloque data: ${ruta}`);
}

/** Une WAVs en orden con pausas fijas y normaliza a la sonoridad indicada. */
/**
 * Une los audios con un silencio distinto en cada hueco: pausas[i] va después de wavs[i]
 * (la última posición es la cola). `entrada` es el silencio antes del primero. Todo en segundos.
 */
export async function concatenar(wavs: string[], pausas: number[], lufs: number, salida: string, tmp: string, entrada = 0) {
  const silencios = new Map<number, string>();
  const sil = async (s: number) => {
    const k = Math.round(s * 1000);
    if (!silencios.has(k)) {
      const ruta = `${tmp}/sil-${k}.wav`;
      await silencio(k / 1000, ruta);
      silencios.set(k, ruta);
    }
    return silencios.get(k)!;
  };
  const lista: string[] = [];
  if (entrada > 0) lista.push(await sil(entrada));
  for (let i = 0; i < wavs.length; i++) {
    lista.push(wavs[i]);
    if ((pausas[i] ?? 0) > 0) lista.push(await sil(pausas[i]));
  }
  const listaTxt = `${tmp}/lista.txt`;
  await writeFile(listaTxt, lista.map((w) => `file '${w.replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
  const unido = `${tmp}/unido.wav`;
  await ff(["-f", "concat", "-safe", "0", "-i", listaTxt, "-c:a", "pcm_s16le", unido]);
  // loudnorm de una pasada; -ar devuelve la tasa original (loudnorm sobremuestrea a 192 kHz)
  await ff(["-i", unido, "-af", `loudnorm=I=${lufs}:TP=-1.5:LRA=11`, "-ar", String(TASA), "-c:a", "pcm_s16le", salida]);
}

/** Reparte la duración entre los caracteres (para proveedores sin marcas de tiempo). */
export function marcasEstimadas(texto: string, duracion: number): MarcaCaracter[] {
  const chars = [...texto];
  // las pausas de puntuación pesan más que una letra
  const peso = (c: string) => (/[.,;:!?…—]/.test(c) ? 4 : /\s/.test(c) ? 1.2 : 1);
  const total = chars.reduce((s, c) => s + peso(c), 0);
  const margen = Math.min(0.15, duracion * 0.05);
  const util = Math.max(0.01, duracion - 2 * margen);
  let t = margen;
  return chars.map((c) => {
    const d = (peso(c) / total) * util;
    const m = { c, inicio: t, fin: t + d };
    t += d;
    return m;
  });
}

export function aPalabras(marcas: MarcaCaracter[]): Palabra[] {
  const out: Palabra[] = [];
  let actual: Palabra | null = null;
  for (const m of marcas) {
    if (/\s/.test(m.c)) {
      if (actual) out.push(actual);
      actual = null;
      continue;
    }
    if (!actual) actual = { texto: m.c, inicio: m.inicio, fin: m.fin };
    else {
      actual.texto += m.c;
      actual.fin = m.fin;
    }
  }
  if (actual) out.push(actual);
  return out;
}

export const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, "")
    .trim();

/** Busca la palabra o frase disparadora; devuelve el índice de la primera palabra o -1. */
export function buscarDisparador(palabras: Palabra[], disparador: string): number {
  const objetivo = normalizar(disparador).split(/\s+/);
  const norm = palabras.map((p) => normalizar(p.texto));
  for (let i = 0; i + objetivo.length <= norm.length; i++) {
    if (objetivo.every((o, k) => (k === objetivo.length - 1 ? norm[i + k].startsWith(o) : norm[i + k] === o))) return i;
  }
  return -1;
}
