# Aqua Life: Fishing & Aquaculture Simulator

Simulador 3D de pesca, acuicultura y negocio. Estado: **Fase 6 (expansión y profundidad)**, en validación.

## Uso

Requiere Node.js 22.12 o posterior.

```bash
npm install
npm run dev        # abre el juego en http://localhost:5173
npm run build      # versión para publicar en apps/web/dist
npm run build:archivo  # todo el juego en un solo HTML, en apps/web/dist-archivo
npm run check      # tipos, estilo y pruebas
npm run balance    # simula 200 partidas por perfil y granjas en manos del personal
```

Controles: WASD para caminar, Mayús para correr, ratón para mirar, clic o espacio para lanzar, clavar y recoger, Q para recoger sin pescar o soltar lo que cargas, E para interactuar y para subir o bajar de un vehículo, C para ver su carga, H para el claxon, espacio como freno de mano al manejar, F para dar la ración recomendada junto a un estanque, I para la libreta, 1 a 3 para el tiempo y Esc para el menú.

`tools/playtest/legends.mjs`, `routes.mjs` y `traps.mjs` prueban los legendarios, todas las rutas en cada transporte y los lugares donde un vehículo podría atorarse. `trial.mjs` prueba la partida de $10,000,000 que se abre desde la portada. `steps.mjs` sube a pie a cada escalera, porche y muelle. `wardrobe.mjs` prueba el creador de personaje completo. `clear.mjs` revisa que nada dibujado estorbe en los caminos.

El recorrido automático necesita la versión compilada: `npm run build && npm run playtest -- capturas` para la pesca y `node tools/playtest/farm.mjs capturas` para un lote completo. `node tools/playtest/city.mjs capturas` maneja los viajes a la ciudad, `node tools/playtest/expansion.mjs capturas` recorre la segunda granja, los camiones, la capital y los trámites, `node tools/playtest/crew.mjs capturas` contrata, orienta y deja la granja sola una semana, `node tools/playtest/market.mjs capturas` vende con cada comprador y `node tools/playtest/cost.mjs` mide lo que cuesta dibujar cada lugar. `controls.mjs` juega con un mando simulado, `music.mjs` mide las piezas y `npx tsx tools/playtest/monkey.mjs 1` es un jugador al azar que busca errores.

Para volver a generar el cuadro de estilo:

```bash
npx playwright install chromium
node tools/style-frame/render.mjs
```

Si ya tienes Chrome, puedes usarlo sin instalar nada: `CHROME_PATH=/ruta/a/chrome node tools/style-frame/render.mjs`.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `packages/content` | Datos del juego en JSON y sus tipos |
| `packages/sim` | Reglas y contratos. No conoce el navegador ni Three.js |
| `tools/balance` | Jugador automático que comprueba la economía |
| `tools/style-frame` | Estudio de dirección artística |
| `tools/playtest` | Recorrido completo en un navegador real |
| `docs` | Diseño, arquitectura, convenciones, decisiones y progreso |
| `apps/web` | Cliente web: mundo, personaje, pesca, granja, interfaz y sonido |

## Documentos

- [Diseño del juego](docs/GDD.md)
- [Arquitectura](docs/ARQUITECTURA.md)
- [Convenciones](docs/CONVENCIONES.md)
- [Decisiones técnicas](docs/DECISIONES.md)
- [Assets](docs/ASSETS.md)
- [Progreso](docs/PROGRESO.md)
