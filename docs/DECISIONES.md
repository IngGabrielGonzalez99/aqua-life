# Decisiones técnicas

Formato: decisión, motivo, consecuencia. Fecha de todas las siguientes: 2026-12-22.

1. **Simulador separado del cliente.** Permite migrar de motor y simular meses en segundos. Cada función nueva necesita comando, estado o evento.
2. **WebGLRenderer de Three.js r188.** El manual oficial lo recomienda para WebGL 2 y describe WebGPURenderer como experimental. Los sombreadores propios quedan aislados en `render/` porque `ShaderMaterial` no funciona en WebGPURenderer.
3. **TypeScript 6.0.3.** typescript-eslint 8.77 exige una versión menor que 6.1. Se revisará cuando admita TypeScript 7.
4. **npm workspaces, sin herramienta de monorepo.** Tres paquetes no justifican más.
5. **Crecimiento por raíz cúbica del peso.** Es el modelo de coeficiente térmico usado en piscicultura: pocos parámetros y curva creíble.
6. **Precio integrado sobre la curva de saturación.** Vender de golpe o en partes el mismo día paga igual, así que no hay truco que explotar.
7. **Ciclos de 10 a 16 días.** Con 14 a 22 días el progreso medio era demasiado lento en la simulación.
8. **Estanque heredado que se restaura por $600.** Adelanta la primera cosecha simulada del día 19 al 14.
9. **Cosecha de emergencia.** Sin ella, quedarse sin dinero para alimento arruinaba todos los lotes sin salida.
10. **Los contratos abren con la camioneta.** Sin ellos el patrimonio se estancaba cerca de $95,000 después de cinco estanques.
