import type { Quality } from "../render/stage.ts";

export interface Settings {
  readonly quality: Quality;
  readonly sensitivity: number;
  readonly textSize: number;
  readonly master: number;
  readonly effects: number;
  readonly ambient: number;
  readonly music: number;
  readonly showFps: boolean;
}

const KEY = "aqua-life/opciones";
export const DEFAULTS: Settings = { quality: "high", sensitivity: 1, textSize: 1, master: 0.8, effects: 1, ambient: 0.8, music: 0.45, showFps: false };
const RANGES = { sensitivity: [0.3, 2.5], textSize: [0.85, 1.4], master: [0, 1], effects: [0, 1], ambient: [0, 1], music: [0, 1] } as const;

/** Lee las opciones guardadas y descarta cualquier valor fuera de rango. */
export function parseSettings(text: string | null): Settings {
  if (text === null) return DEFAULTS;
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null, out: Record<string, unknown> = { ...DEFAULTS };
    if (raw === null || typeof raw !== "object") return DEFAULTS;
    for (const [key, [min, max]] of Object.entries(RANGES)) { const v = raw[key]; if (typeof v === "number" && v >= min && v <= max) out[key] = v; }
    if (raw["quality"] === "low" || raw["quality"] === "medium" || raw["quality"] === "high") out["quality"] = raw["quality"];
    if (typeof raw["showFps"] === "boolean") out["showFps"] = raw["showFps"];
    return out as unknown as Settings;
  } catch { return DEFAULTS; }
}

export function loadSettings(): Settings { try { return parseSettings(localStorage.getItem(KEY)); } catch { return DEFAULTS; } }
export function saveSettings(settings: Settings): void { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* sin almacenamiento, valen solo esta sesión */ } }
