/**
 * Lista las voces de ElevenLabs que tu cuenta puede usar por la API.
 *   npm run voces            → solo las predefinidas (las que sirven en el plan gratuito)
 *   npm run voces -- --todas → todas las de tu cuenta, con su categoría
 * Lee ELEVENLABS_API_KEY del archivo .env del toolkit.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

interface Voz {
  voice_id: string;
  name: string;
  category?: string;
  labels?: Record<string, string>;
}

async function main() {
  const { values } = parseArgs({ options: { todas: { type: "boolean", default: false } } });
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const env = path.join(raiz, ".env");
  if (existsSync(env)) process.loadEnvFile(env);
  const clave = process.env.ELEVENLABS_API_KEY;
  if (!clave) throw new Error("Define ELEVENLABS_API_KEY en el archivo .env.");

  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": clave } });
  if (!r.ok) throw new Error(`ElevenLabs HTTP ${r.status}: ${await r.text()}`);
  const { voices } = (await r.json()) as { voices: Voz[] };
  const lista = values.todas ? voices : voices.filter((v) => v.category === "premade");
  if (!lista.length) {
    console.log("No hay voces predefinidas en tu cuenta. Prueba con --todas.");
    return;
  }
  for (const v of lista) {
    const l = v.labels ?? {};
    const desc = [l.gender, l.age, l.accent, l.description ?? l.descriptive, l.use_case ?? l.use_cases].filter(Boolean).join(", ");
    console.log(`${v.voice_id}  ${v.name.padEnd(12)} ${values.todas ? `[${v.category}] ` : ""}${desc}`);
  }
  console.log(`\n${lista.length} voces. Prueba una con: npm run audio -- --repo ..\\rea-bajo-el-cofre-de-la-ia --video 01 --proveedor elevenlabs --voz <ID>`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
