type Child = Node | string | null | false;
type Props = Readonly<Record<string, string | number | boolean | ((event: Event) => void) | undefined>>;

/** Crea un elemento. Las claves `onX` son eventos; el texto siempre entra como texto, nunca como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "style") el.style.cssText = String(value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return el;
}

/** Icono de trazo propio del juego. `paths` es siempre una constante del código. */
export function icon(paths: string, label?: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon");
  if (label === undefined) svg.setAttribute("aria-hidden", "true");
  else { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
  for (const d of paths.split("|")) { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); svg.append(p); }
  return svg;
}

export const ICONS = {
  clear: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9|M12 2v2.6M12 19.4V22M2 12h2.6M19.4 12H22M4.9 4.9l1.9 1.9M17.2 17.2l1.9 1.9M4.9 19.1l1.9-1.9M17.2 6.8l1.9-1.9",
  night: "M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z",
  cloudy: "M7 18.5h10a4 4 0 0 0 .6-7.95A5.6 5.6 0 0 0 6.9 9.6 4.5 4.5 0 0 0 7 18.5Z",
  rain: "M7 14.5h10a4 4 0 0 0 .6-7.95A5.6 5.6 0 0 0 6.9 5.6 4.5 4.5 0 0 0 7 14.5Z|M8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3",
  storm: "M7 13.5h10a4 4 0 0 0 .6-7.95A5.6 5.6 0 0 0 6.9 4.6 4.5 4.5 0 0 0 7 13.5Z|M12.8 12.5l-2.6 4.4h3.4L11 21.5",
  fog: "M4 8h13M7 12h14M3 16h12M9 20h9",
  hand: "M7.5 12.5V7.2a1.3 1.3 0 0 1 2.6 0V11|M10.1 10.5V5.3a1.3 1.3 0 0 1 2.6 0V11|M12.7 10.5V6.3a1.3 1.3 0 0 1 2.6 0V12|M15.3 11.5V8.6a1.25 1.25 0 0 1 2.5 0v6.2c0 3.6-2 5.7-5.2 5.7-2.7 0-4.1-1.1-5.3-3.2L4.7 13.3c.7-1.3 1.9-1.3 2.8-.2l.8 1.1",
  pack: "M6.5 9.5a5.5 5.5 0 0 1 11 0V20h-11Z|M9.5 4.6V3.2h5v1.4M9 14.5h6V20H9Z|M6.5 12.5H4.8V18h1.7M17.5 12.5h1.7V18h-1.7",
} as const;

const pesos = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
export const money = (cents: number): string => `$${pesos.format(Math.floor(cents / 100))}`;
export const weight = (kg: number): string => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg < 100 ? kg.toFixed(kg < 10 ? 2 : 1) : Math.round(kg).toLocaleString("es-MX")} kg`);
export const clock = (hour: number, minute: number): string => `${hour}:${String(minute).padStart(2, "0")}`;
