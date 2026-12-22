# Convenciones

## Código

- Identificadores en inglés; comentarios, documentación y textos del juego en español.
- Las unidades van en el nombre: `weightKg`, `tempC`, `moneyCents`.
- El dinero del juego se guarda en centavos enteros. Los precios de los JSON están en pesos.
- Un fallo esperable devuelve `Result`; una excepción indica un error de programación.
- Los valores de equilibrio van en `packages/content`. Una constante en el código describe una regla, no un precio.
- Un comentario explica por qué, no qué.
- Archivos en `kebab-case` o `camelCase` según su contenido principal; un tema por archivo.

## Pruebas

- Toda regla del simulador tiene prueba.
- `balance.test.ts` protege el ritmo del juego. Si falla tras un cambio de precios, se revisa el diseño antes que la prueba.
- Lo visual se comprueba en navegador: consola limpia, captura revisada y rendimiento medido.

## Trabajo por fases

- `npm run check` debe pasar antes de cada commit.
- Commits pequeños, en presente: "Añade la tensión del sedal".
- `PROGRESO.md` se actualiza al cerrar cada tarea y `DECISIONES.md` cuando se elige entre alternativas.
