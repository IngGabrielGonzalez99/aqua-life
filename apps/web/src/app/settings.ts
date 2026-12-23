import { DEFAULT_KEYS, parseKeys } from "../player/keys.ts";
import type { KeyMap } from "../player/keys.ts";
import type { Quality } from "../render/stage.ts";

export interface Settings {
  /** "auto" empieza en alta y baja sola hasta donde el equipo va fluido. */
  readonly quality: Quality | "auto";
  /** Nivel al que llegó el modo automático en este equipo. */
  readonly autoQuality: Quality;
  readonly sensitivity: number;
  readonly textSize: number;
  readonly master: number;
  readonly effects: number;
  readonly ambient: number;
  readonly music: number;
  readonly showFps: boolean;
  readonly keys: KeyMap;
}

const KEY = "aqua-life/opciones";
export const DEFAULTS: Settings = { quality: "auto", autoQuality: "high", sensitivity: 1, textSize: 1, master: 0.8, effects: 1, ambient: 0.8, music: 0.45, showFps: false, keys: DEFAULT_KEYS };
const RANGES = { sensitivity: [0.3, 2.5], textSize: [0.85, 1.4], master: [0, 1], effects: [0, 1], ambient: [0, 1], music: [0, 1] } as const;

const isQuality = (v: unknown): v is Quality => v === "low" || v === "medium" || v === "high";

/** Lee las opciones guardadas y descarta cualquier valor fuera de rango. */
export function parseSettings(text: string | null): Settings {
  if (text === null) return DEFAULTS;
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null, out: Record<string, unknown> = { ...DEFAULTS };
    if (raw === null || typeof raw !== "object") return DEFAULTS;
    for (const [key, [min, max]] of Object.entries(RANGES)) { const v = raw[key]; if (typeof v === "number" && v >= min && v <= max) out[key] = v; }
    if (isQuality(raw["quality"]) || raw["quality"] === "auto") out["quality"] = raw["quality"];
    if (isQuality(raw["autoQuality"])) out["autoQuality"] = raw["autoQuality"];
    if (typeof raw["showFps"] === "boolean") out["showFps"] = raw["showFps"];
    out["keys"] = parseKeys(raw["keys"]);
    return out as unknown as Settings;
  } catch { return DEFAULTS; }
}

export function loadSettings(): Settings { try { return parseSettings(localStorage.getItem(KEY)); } catch { return DEFAULTS; } }
export function saveSettings(settings: Settings): void { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* sin almacenamiento, valen solo esta sesión */ } }
