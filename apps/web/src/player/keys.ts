/** Lo que el jugador puede cambiar de tecla. Los números, Esc, Espacio y las flechas son fijos. */
export const DEFAULT_KEYS = {
  forward: "KeyW", left: "KeyA", back: "KeyS", right: "KeyD", run: "ShiftLeft", interact: "KeyE", feed: "KeyF", cancel: "KeyQ", release: "KeyR", cargo: "KeyC", bag: "KeyI", notebook: "Tab", speed: "KeyT", horn: "KeyH",
} as const;
export type KeyName = keyof typeof DEFAULT_KEYS;
export type KeyMap = Readonly<Record<KeyName, string>>;
export const KEY_NAMES = Object.keys(DEFAULT_KEYS) as KeyName[];

const NAMED: Readonly<Record<string, string>> = { ShiftLeft: "Mayús", ShiftRight: "Mayús der.", Tab: "Tab", CapsLock: "Bloq Mayús", Backquote: "º", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backspace: "Borrar", Enter: "Intro" };
/** Una tecla se puede asignar si no la usa ya el juego para algo fijo. */
export const assignable = (code: string): boolean => /^Key[A-Z]$/.test(code) || code in NAMED && code !== "Enter";
export const keyLabel = (code: string): string => NAMED[code] ?? code.replace(/^Key/, "");

/** Pone `code` en `name`. Si otra acción la tenía, se intercambian: nunca queda una acción sin tecla. */
export function rebind(keys: KeyMap, name: KeyName, code: string): KeyMap {
  const other = KEY_NAMES.find((k) => keys[k] === code);
  return { ...keys, ...(other ? { [other]: keys[name] } : {}), [name]: code };
}

/** Descarta un mapa guardado con teclas repetidas, ausentes o prohibidas. */
export function parseKeys(raw: unknown): KeyMap {
  if (typeof raw !== "object" || raw === null) return DEFAULT_KEYS;
  const map = raw as Record<string, unknown>, codes = KEY_NAMES.map((k) => map[k]);
  return codes.every((c): c is string => typeof c === "string" && assignable(c)) && new Set(codes).size === codes.length ? (Object.fromEntries(KEY_NAMES.map((k, i) => [k, codes[i]])) as unknown as KeyMap) : DEFAULT_KEYS;
}

/** Botones del mando estándar, con los nombres de Xbox. */
export const PAD_LABELS: Readonly<Partial<Record<KeyName, string>>> = { interact: "A", cancel: "B", feed: "X", bag: "Y", notebook: "Vista", run: "L3", speed: "Cruceta ↑", cargo: "Cruceta ↓", horn: "Cruceta ←", release: "B" };

/** Con qué se está jugando ahora. Lo escribe `Input`; la interfaz solo lo lee para nombrar bien cada tecla. */
export const device: { keys: KeyMap; pad: boolean } = { keys: DEFAULT_KEYS, pad: false };

/** Traduce el nombre de fábrica de una tecla al que el jugador debe apretar. */
export function keyShown(label: string): string {
  const { keys, pad } = device;
  if (label === "Clic") return pad ? "RT" : label;
  if (label === "W A S D") return pad ? "Palanca" : [keys.forward, keys.left, keys.back, keys.right].map(keyLabel).join(" ");
  if (/^[1-5]$/.test(label)) return pad ? "LB / RB" : label;
  const name = KEY_NAMES.find((k) => keyLabel(DEFAULT_KEYS[k]) === label);
  return name ? (pad ? PAD_LABELS[name] ?? label : keyLabel(keys[name])) : label;
}
/** Lo mismo dentro de una frase: "Acércate y presiona F". */
export const withKeys = (text: string): string => text.replace(/\b(presiona|pulsa) ([A-Z])\b/g, (_, verb: string, label: string) => `${verb} ${keyShown(label)}`);
