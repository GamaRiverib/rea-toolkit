/** Proveedores de voz intercambiables: borrador (sin red), ElevenLabs y Gemini-TTS. */
import { writeFile } from "node:fs/promises";
import { aWav, duracionWav, marcasEstimadas, silencio } from "./audio-util.js";
import type { AudioEscena, ConfigVideo, ProveedorVoz } from "./tipos.js";

/** Silencio con la duración aproximada de la locución: sirve para coreografiar sin gastar créditos. */
export class Borrador implements ProveedorVoz {
  nombre = "borrador";
  constructor(private velocidad: number) {}
  firma() {
    return `borrador:15cps:${this.velocidad}`;
  }
  async sintetizar(texto: string, _ctx: object, base: string): Promise<AudioEscena> {
    const dur = Math.max(1, [...texto].length / (15 * this.velocidad));
    const wav = `${base}.wav`;
    await silencio(dur, wav);
    const duracion = await duracionWav(wav);
    return { wav, duracion, marcas: "estimadas", caracteres: marcasEstimadas(texto, duracion) };
  }
}

export class ElevenLabs implements ProveedorVoz {
  nombre = "elevenlabs";
  private clave = process.env.ELEVENLABS_API_KEY ?? "";
  private voz = process.env.ELEVENLABS_VOICE_ID ?? "";
  constructor(private modelo: string, private velocidad: number) {
    if (!this.clave || !this.voz) throw new Error("Define ELEVENLABS_API_KEY y ELEVENLABS_VOICE_ID en el archivo .env.");
  }
  firma() {
    return `elevenlabs:${this.voz}:${this.modelo}:${this.velocidad}`;
  }
  async sintetizar(texto: string, ctx: { anterior?: string; siguiente?: string }, base: string): Promise<AudioEscena> {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${this.voz}/with-timestamps?output_format=mp3_44100_128`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "xi-api-key": this.clave, "Content-Type": "application/json" },
      body: JSON.stringify({
        text: texto,
        model_id: this.modelo,
        previous_text: ctx.anterior,
        next_text: ctx.siguiente,
        voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: this.velocidad },
      }),
    });
    if (!r.ok) throw new Error(`ElevenLabs HTTP ${r.status}: ${await r.text()}`);
    const d = (await r.json()) as {
      audio_base64: string;
      alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
    };
    const mp3 = `${base}.mp3`;
    await writeFile(mp3, Buffer.from(d.audio_base64, "base64"));
    const wav = `${base}.wav`;
    await aWav(mp3, wav);
    const duracion = await duracionWav(wav);
    const a = d.alignment;
    if (!a) return { wav, duracion, marcas: "estimadas", caracteres: marcasEstimadas(texto, duracion) };
    return {
      wav,
      duracion,
      marcas: "exactas",
      caracteres: a.characters.map((c, i) => ({ c, inicio: a.character_start_times_seconds[i], fin: a.character_end_times_seconds[i] })),
    };
  }
}

/**
 * Gemini-TTS (misma petición que AI Studio): voz predefinida (Kore, Puck…) o voz clonada (voice_…),
 * más un estilo en lenguaje natural. No devuelve marcas de tiempo: se estiman.
 */
export class GeminiTts implements ProveedorVoz {
  nombre = "gemini";
  private clave = process.env.GEMINI_API_KEY ?? "";
  constructor(private modelo: string, private voz: string, private estilo: string, private temperatura = 1) {
    if (!this.clave) throw new Error("Define GEMINI_API_KEY en el archivo .env.");
  }
  firma() {
    return `gemini:${this.modelo}:${this.voz}:${this.temperatura}:${this.estilo}`;
  }
  async sintetizar(texto: string, _ctx: object, base: string): Promise<AudioEscena> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelo}:generateContent`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "x-goog-api-key": this.clave, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: `## Transcript:\n${texto}`, speechMetadata: { style: this.estilo } }] }],
        generationConfig: {
          temperature: this.temperatura,
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { voice: this.voz } },
        },
      }),
    });
    if (!r.ok) throw new Error(`Gemini HTTP ${r.status}: ${await r.text()}`);
    type Parte = { inlineData?: { data?: string; mimeType?: string } };
    const d = (await r.json()) as { candidates?: { content?: { parts?: Parte[] } }[] };
    const partes = (d.candidates?.[0]?.content?.parts ?? []).filter((p) => p.inlineData?.data);
    if (!partes.length) throw new Error(`Gemini no devolvió audio: ${JSON.stringify(d).slice(0, 300)}`);
    const mime = partes[0].inlineData!.mimeType ?? "audio/L16;rate=24000";
    const datos = Buffer.concat(partes.map((p) => Buffer.from(p.inlineData!.data!, "base64")));
    const wav = `${base}.wav`;
    if (/wav/i.test(mime)) {
      await writeFile(`${base}.src.wav`, datos);
      await aWav(`${base}.src.wav`, wav);
    } else {
      // PCM 16 bits mono; la tasa viene en el mimeType (p. ej. "audio/L16;codec=pcm;rate=24000").
      const tasa = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
      await writeFile(`${base}.pcm`, datos);
      await aWav(`${base}.pcm`, wav, { tasa });
    }
    const duracion = await duracionWav(wav);
    return { wav, duracion, marcas: "estimadas", caracteres: marcasEstimadas(texto, duracion) };
  }
}

export function crearProveedor(nombre: string, cfg: ConfigVideo): ProveedorVoz {
  const v = cfg.voz;
  switch (nombre) {
    case "borrador":
      return new Borrador(v.velocidad);
    case "elevenlabs":
      return new ElevenLabs(v.elevenlabs?.modelo ?? "eleven_multilingual_v2", v.velocidad);
    case "gemini":
      return new GeminiTts(v.gemini?.modelo ?? "gemini-3.8-flash-tts", v.gemini?.voz ?? "Kore", v.gemini?.estilo ?? v.estilo, v.gemini?.temperatura ?? 1);
    default:
      throw new Error(`Proveedor desconocido: ${nombre} (usa borrador, elevenlabs o gemini)`);
  }
}
