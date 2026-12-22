import "@fontsource/alegreya/latin-700.css";
import "@fontsource/alegreya/latin-800.css";
import "@fontsource/alegreya-sans/latin-500.css";
import "@fontsource/alegreya-sans/latin-700.css";
import "./ui/style.css";
import { Game } from "./app/game.ts";
import { h } from "./ui/dom.ts";

const canvas = document.querySelector<HTMLCanvasElement>("#view"), ui = document.querySelector<HTMLElement>("#ui");
if (canvas === null || ui === null) throw new Error("Falta el lienzo del juego");

try {
  // Los letreros del pueblo se pintan con estas letras: tienen que estar listas antes
  await Promise.all(['800 40px Alegreya', '700 40px "Alegreya Sans"'].map((font) => document.fonts.load(font))).catch(() => undefined);
  const game = new Game(canvas, ui);
  // Las pruebas automáticas avanzan los cuadros a mano; el juego normal no expone nada
  const manual = new URLSearchParams(location.search).has("prueba");
  if (manual) Object.assign(window, { aqua: game });
  await game.start();
  let last = performance.now();
  const frame = (now: number): void => {
    // El primer cuadro puede traer una hora anterior al arranque: un tiempo negativo dispararía las luces
    const seconds = Math.max(0, now - last) / 1000;
    last = now;
    game.stage.govern(seconds);
    game.measure(seconds);
    game.update(Math.min(0.1, seconds));
    game.render();
    requestAnimationFrame(frame);
  };
  if (!manual) requestAnimationFrame(frame);
} catch (error) {
  console.error(error);
  ui.replaceChildren(h("div", { class: "cover" }, h("h1", {}, "Aqua Life"), h("p", { role: "alert" }, "No se pudo iniciar el mundo 3D. Actualiza el navegador o activa la aceleración por hardware y vuelve a cargar la página.")));
}
