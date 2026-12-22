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
11. **Modelos por código en vez de glTF.** Personaje, peces, edificios y vegetación se generan al cargar: el juego pesa 1 MB y todo es propio. Al migrar de motor habrá que exportarlos.
12. **Animación por procedimiento con cinemática inversa.** El pie apoyado no patina a ninguna velocidad y la caña sigue a la línea. Animar gestos complejos, como remar o conducir, puede requerir clips.
13. **Sonido sintetizado con Web Audio.** Sin archivos ni licencias. Si la guitarra o las aves no convencen, se sustituyen por grabaciones en `audio/` sin tocar el resto.
14. **Equipo más caro.** Fibra $850, mochila $1,100 y carbono $2,400. Con $600 iniciales la caña se compraba antes de pescar; bajar el dinero inicial habría cambiado el modelo de cría.
15. **Un pez raro casi no pica fuera de su horario.** `offHours` lo define por especie.
16. **Resolución adaptable.** Si el equipo baja de 50 cuadros por segundo, se reduce la resolución antes que el detalle.
17. **`?prueba` entrega el reloj a las pruebas.** Sin ese parámetro el juego no expone nada en `window`.
