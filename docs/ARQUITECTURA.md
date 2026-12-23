# Arquitectura

## Regla central

El simulador decide qué ocurre; el cliente lo muestra. Un cliente solo puede hacer cuatro cosas, definidas en `packages/sim/src/contracts/simulation.ts`:

1. `dispatch`: enviar un comando ("lanzar la caña", "vender estas piezas"). Devuelve éxito o un motivo de rechazo.
2. `advance`: entregar segundos reales. El simulador los convierte en pasos fijos.
3. `snapshot`: leer el estado como datos planos.
4. `on`: escuchar eventos ("picó un pez", "cambió el dinero").

`packages/sim/tsconfig.json` no incluye la biblioteca `DOM` y ESLint prohíbe importar Three.js, usar `Math.random` o leer el reloj. Cruzar la frontera rompe `npm run check`.

## Los doce sistemas

| Sistema | Dónde vive | Estado en Fase 0 |
| --- | --- | --- |
| Core Game Systems | `sim/src/core` | Azar, calendario, eventos y resultados implementados |
| Gameplay Logic | `sim/src/contracts` y sistemas | Contratos de la Fase 1 definidos |
| Economy | `sim/src/economy` | Precios y saturación en `market.ts`; compradores, puesto, pedidos, competencia y almacén en `commerce.ts` (Fase 4). Los valores están en `content/data/market.json` |
| Inventory | `sim/src/inventory` | Forma de los datos en el contrato; Fase 1 |
| Fishing | `sim/src/fishing` | Comandos, estados y eventos en el contrato; Fase 1 |
| Aquaculture | `sim/src/aquaculture` | Crecimiento, oxígeno y contaminación implementados; integración en Fase 2 |
| NPC and Worker | Reglas en `sim/src/crew`; cuerpos y caminos en `apps/web/src/crew` | Implementado en la Fase 5. `crew.ts` decide tareas, errores, ánimo y salarios sin saber dónde está cada quien; `host.ts` es lo único que le da acceso a la granja, el dinero y los vehículos |
| Vehicle | Reglas en `sim/src/vehicles`; física en el cliente | Implementado en la Fase 3. `apps/web/src/vehicles/drive.ts` mueve sin depender de Three.js |
| World and Environment | Clima en `sim/src/world`; terreno en el cliente | Fase 1 |
| Rendering | `apps/web/src/render` | Fase 1 |
| UI | `apps/web/src/ui` | Fase 1 |
| Persistence | Formato en `sim`; almacenamiento por el puerto `SaveStorage` | Contrato definido; Fase 1 |

## Regiones

La Fase 6 añadió una segunda granja sin duplicar reglas. El estado guarda dos `FarmState` y dos `CrewState`, y cada comando deduce la región a partir del estanque, del vehículo o de un campo `region`. En el cliente, `world/regions.ts` reúne lo que cambia de un lugar a otro (entrada, tablón, descanso, patio y zona de caminos) y `FarmScene` y `CrewScene` se crean una vez por región. La granja lejana se actualiza cada segundo y medio. Los niveles de empresa, préstamos, impuestos y sello viven en `sim/src/economy`, con sus valores en `content/data/company.json`.

## Posición y física

El simulador no calcula movimiento. Cuando una regla depende del espacio, como "¿hay agua ahí?", pregunta por el puerto `WorldQuery` y cada motor responde con su escena.

## Tiempo

La única fuente de verdad son los minutos de juego transcurridos. Los sistemas lentos (crecimiento, mercado, salarios) avanzan una vez por día; la pesca avanza en pasos cortos fijos.

## Eventos

Los eventos se encolan y se entregan al final de cada paso. Así ningún sistema observa cambios de otro a medio calcular y el orden siempre es el mismo.

## Guardado

Un archivo contiene la versión, el estado del azar y la instantánea. Cada cambio de formato sube la versión y añade una función que convierte desde la anterior. Los guardados viejos se prueban siempre.

## Migración a Unity o Unreal

1. Los JSON de `packages/content` se leen tal cual.
2. El simulador se traduce a C# o C++. Usa funciones puras, datos planos y un generador de azar de 32 bits que se porta sin diferencias.
3. Se graban partidas en TypeScript (semilla y comandos) y se comparan las instantáneas del simulador traducido, con tolerancia para decimales.
4. Los modelos se entregan en glTF.
5. Se rehacen render, interfaz, física y audio.
