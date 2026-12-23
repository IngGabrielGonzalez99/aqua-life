import "@fontsource/alegreya/latin-700.css";
import "@fontsource/alegreya/latin-800.css";
import "@fontsource/alegreya-sans/latin-500.css";
import "@fontsource/alegreya-sans/latin-700.css";
import "./ui/style.css";
import { Game } from "./app/game.ts";
import { h } from "./ui/dom.ts";

const canvas = document.querySelector<HTMLCanvasElement>("#view"), ui = document.querySelector<HTMLElement>("#ui"), loading = document.querySelector<HTMLElement>("#loading");
if (canvas === null || ui === null) throw new Error("Falta el lienzo del juego");

/** Cede el turno para que el navegador pinte. No usa cuadros de animación: en una pestaña oculta no llegarían. */
const breathe = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 40); });
const say = (text: string): void => { const line = loading?.querySelector("p"); if (line) line.textContent = text; };
/** Aviso a pantalla completa cuando ya no se puede seguir dibujando. */
const stop = (text: string): void => {
  loading?.remove();
  ui.replaceChildren(h("div", { class: "cover stopped" }, h("h1", {}, "Aqua Life"), h("p", { role: "alert" }, text), h("div", { class: "choices" }, h("button", { class: "main", onclick: () => { location.reload(); } }, "Volver a cargar"))));
};

try {
  // Los letreros del pueblo se pintan con estas letras: tienen que estar listas antes
  await Promise.all(['800 40px Alegreya', '700 40px "Alegreya Sans"'].map((font) => document.fonts.load(font))).catch(() => undefined);
  await breathe();
  const game = new Game(canvas, ui);
  // Las pruebas automáticas avanzan los cuadros a mano; el juego normal no expone nada
  const manual = new URLSearchParams(location.search).has("prueba");
  if (!manual) { say("Encendiendo la luz"); await breathe(); await game.warm(); }
  if (manual) Object.assign(window, { aqua: game });
  await game.start();
  let last = performance.now(), running = true;
  const fail = (error: unknown, text: string): void => {
    if (!running) return;
    running = false;
    console.error(error);
    game.rescue();
    stop(text);
  };
  canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); fail("Se perdió el contexto gráfico", "La tarjeta gráfica se reinició. Tu partida quedó guardada."); });
  const frame = (now: number): void => {
    if (!running) return;
    // El primer cuadro puede traer una hora anterior al arranque: un tiempo negativo dispararía las luces
    const seconds = Math.max(0, now - last) / 1000;
    last = now;
    try {
      game.govern(seconds);
      game.measure(seconds);
      game.update(Math.min(0.1, seconds));
      game.render();
    } catch (error) { fail(error, "Algo falló en el juego. Guardamos tu partida: vuelve a cargar para seguir donde ibas."); return; }
    requestAnimationFrame(frame);
  };
  if (!manual) requestAnimationFrame(frame);
  loading?.remove();
} catch (error) {
  console.error(error);
  stop("No se pudo iniciar el mundo 3D. Actualiza el navegador o activa la aceleración por hardware y vuelve a cargar la página.");
}
