# Aqua Life: Fishing & Aquaculture Simulator

Simulador 3D de pesca, acuicultura y negocio. Estado: **Fase 0 (preproducción)**. Todavía no hay juego que abrir; la aplicación web se crea en la Fase 1.

## Uso

Requiere Node.js 22.12 o posterior.

```bash
npm install
npm run check      # tipos, estilo y pruebas
npm run balance    # simula 200 partidas por perfil y muestra el ritmo de la economía
```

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
| `docs` | Diseño, arquitectura, convenciones, decisiones y progreso |
| `apps/web` | Cliente web. Se crea en la Fase 1 |

## Documentos

- [Diseño del juego](docs/GDD.md)
- [Arquitectura](docs/ARQUITECTURA.md)
- [Convenciones](docs/CONVENCIONES.md)
- [Decisiones técnicas](docs/DECISIONES.md)
- [Assets](docs/ASSETS.md)
- [Progreso](docs/PROGRESO.md)
