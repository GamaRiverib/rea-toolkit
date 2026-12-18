/** Contratos de los guiones YAML y de la línea de tiempo que consume el animador. */

export interface Sfx {
  /** Palabra (o frase corta) de la narración que dispara el efecto. */
  en_palabra: string;
  efecto: string;
  volumen?: number;
}

export interface Escena {
  id: string;
  objetivo?: string;
  duracion_ref_seg?: number;
  audio_texto: string;
  texto_en_pantalla?: { principal?: string; secundario?: string };
  sfx?: Sfx[];
  /** Silencio después de esta escena (ms); reemplaza a formato.pausa_entre_escenas_ms. Da tiempo a que se dibuje algo. */
  pausa_despues_ms?: number;
  coreografia_visual?: { momento: string; elementos_svg_html?: string; animacion_css?: string }[];
}

export interface GuionVideo {
  video_id: string;
  modulo: number;
  titulo: string;
  duracion_objetivo_seg?: number;
  hook_frame_0?: string;
  /** Silencio antes de la primera escena (ms), p. ej. la entrada del video. */
  entrada_ms?: number;
  /** Silencio después de la última escena (ms), p. ej. el sello de cierre. */
  cola_ms?: number;
  escenas: Escena[];
}

export interface ConfigVideo {
  formato: { width: number; height: number; fps: number; pausa_entre_escenas_ms: number; loudness_lufs: number };
  voz: {
    idioma: string;
    velocidad: number;
    estilo: string;
    elevenlabs?: { modelo: string };
    gemini?: { modelo: string; voz: string; estilo?: string; temperatura?: number };
  };
}

/** Marca de tiempo de un carácter, relativa al inicio del audio de la escena. */
export interface MarcaCaracter {
  c: string;
  inicio: number;
  fin: number;
}

export interface Palabra {
  texto: string;
  inicio: number;
  fin: number;
}

/** Resultado de un proveedor de voz para una escena. */
export interface AudioEscena {
  /** Ruta a un WAV PCM 16 bits mono. */
  wav: string;
  duracion: number;
  /** "exactas" si el proveedor devolvió marcas por carácter; "estimadas" si se repartieron por longitud. */
  marcas: "exactas" | "estimadas";
  caracteres: MarcaCaracter[];
}

export interface ProveedorVoz {
  nombre: string;
  /** Identifica voz y parámetros; forma parte de la llave de caché. */
  firma(): string;
  sintetizar(texto: string, contexto: { anterior?: string; siguiente?: string }, salidaBase: string): Promise<AudioEscena>;
}

export interface EscenaTimeline {
  id: string;
  inicio: number;
  fin: number;
  duracion: number;
  texto: string;
  texto_en_pantalla?: Escena["texto_en_pantalla"];
  palabras: Palabra[];
  sfx: { efecto: string; t: number; volumen: number; en_palabra: string; encontrada: boolean }[];
  coreografia_visual?: Escena["coreografia_visual"];
}

export interface Timeline {
  video_id: string;
  titulo: string;
  proveedor: string;
  marcas: "exactas" | "estimadas";
  fps: number;
  width: number;
  height: number;
  duracion: number;
  audio: string;
  escenas: EscenaTimeline[];
}
