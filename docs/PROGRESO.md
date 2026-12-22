# Progreso

## Fase 3: ciudad y transporte (terminada, pendiente de validación)

1. **Desarrollado:** carretera de montaña de 9 km de juego (terracería, asfalto, puente, mirador); la ciudad de San Jacinto con plaza, iglesia, gente, forrajera, ferretería, pescadería, gasolinera y agencia con taller; bicicleta, motocicleta y camioneta que se manejan en 3D; combustible, desgaste, servicio, fallas de motor y grúa; carga visible y con límite de peso; autobús; mapa y hoja de vehículos en la libreta; tablero al manejar; sonido de motores, llantas, claxon y ciudad.
2. **Operativo:** ir, comprar, cargar, volver, descargar, vender la cosecha en la ciudad, cargar gasolina, dar servicio, guardar a medio camino y retomar al volante. Las partidas de las Fases 1 y 2 se abren y reciben la bicicleta.
3. **Pruebas:** 94 automáticas y tres recorridos en Chrome con la interfaz real: pesca, un lote completo y los viajes (cinco tramos conducidos con el teclado, incluido quedarse sin gasolina), sin avisos de consola.
4. **Errores encontrados y corregidos:** dos vehículos comprados seguidos se entregaban encimados; la agencia estaba a oscuras; los faros no alumbraban el camino; el equipo pesado atravesaba la caja de la camioneta; el autobús dejaba al jugador detrás de un poste; la zona para cargar gasolina era muy corta.
5. **Pendiente:**
   - Medir cuadros por segundo en la computadora de Gabriel, en la ciudad y en la carretera.
   - Confirmar con una persona que manejar se siente bien. El conductor de las pruebas solo comprueba que se puede.
   - El sonido se comprobó por código, no de oído.
   - No hay tráfico: solo circula el jugador.
   - Los camiones grandes están en los datos; llegan con la comercialización y la expansión.
6. **Criterio de aceptación:** «El viaje de ida y vuelta se disfruta y la carga limita de verdad». La carga limita (un costal en bicicleta, tres en moto, 28 en camioneta) y cambia arranque, frenado y consumo. Que se disfrute lo decide la prueba de Gabriel.
7. **Siguiente:** ajustes de esa prueba y, con su visto bueno, Fase 4: economía y comercialización.

| Viaje de ida | Bicicleta | Motocicleta | Camioneta |
| --- | --- | --- | --- |
| Tiempo real | 90 s | 37 s | 40 s |
| Costales que caben | 1 | 3 | 28 |

| Presupuesto | Límite | Valle | Carretera | Ciudad |
| --- | --- | --- | --- | --- |
| Triángulos dibujados, con sombras y reflejo | 600,000 visibles | 852,000 (unos 450,000 visibles) | 322,000 | 435,000 |
| Llamadas de dibujo | 200 | 159 | 84 | 106 |

## Fase 2: acuicultura (validada por Gabriel el 2026-12-22)

1. **Desarrollado:** cuatro terrenos que se excavan en el mundo; alevines de tilapia, bagre y carpa; alimento que se compra, se carga o se manda llevar, se guarda y se sirve; agua con temperatura, oxígeno y limpieza; hambre, estrés, enfermedad y muertes; crecimiento por etapas; aireador, comedero automático y estuche de medición; cosecha total o parcial; venta al acopiador; crédito de la cooperativa. Además, el equipo de pesca cuesta entre 12 y 29 % menos.
2. **Operativo:** el ciclo completo de restaurar, sembrar, criar, cosechar, vender y volver a sembrar, con guardado. Las partidas de la Fase 1 se abren.
3. **Pruebas:** 70 automáticas; dos recorridos en Chrome con la interfaz real, uno de pesca y otro de un lote completo (11 noches), sin avisos de consola.
4. **Errores encontrados y corregidos:** el alimento se pudría antes de que lo comieran y el lote pasaba hambre; la ración recomendada se quedaba corta con los alevines; el bagre perdía dinero; las hojas largas se salían de la pantalla; al estar entre dos estanques se abría el equivocado; tras servir seguía el aviso de hambre.
5. **Pendiente:**
   - Medir cuadros por segundo con la granja llena en la computadora de Gabriel.
   - Confirmar con una persona el ritmo de un lote y si las señales del agua y de los peces se entienden sin abrir la hoja.
   - El sonido nuevo se comprobó por código, no de oído.
   - Solo hay cuatro terrenos. El estanque grande de 500 m² llega con la expansión.
   - Por encima de 70 peces se dibuja una muestra.
6. **Criterio de aceptación:** «Un lote completo se cría y vende; el descuido se nota y se puede corregir». Cumplido en las pruebas; falta la de Gabriel.
7. **Siguiente:** ajustes de esa prueba y, con su visto bueno, Fase 3: ciudad y transporte.

| Presupuesto | Límite | Medido con dos estanques llenos y uno en obra |
| --- | --- | --- |
| Triángulos visibles | 600,000 | 453,000 (850,000 con sombras y reflejo) |
| Llamadas de dibujo | 200 | 171 |
| Descarga inicial | 25 MB | 1 MB |

## Fase 1: vertical slice (validada por Gabriel el 2026-12-22)

1. **Desarrollado:** juego web en tercera persona con lago, casa, muelle y puesto; personaje animado; pesca de seis especies; mochila con frescura; venta con precios que bajan al saturar; dos cañas, una mochila y tres carnadas a la venta; ciclo de día y noche, cinco climas, sonido sintetizado, libreta, opciones y guardado automático.
2. **Operativo:** el ciclo completo de pescar, guardar o soltar, vender, comprar, dormir, salir y continuar.
3. **Pruebas:** 50 automáticas; recorrido completo con ratón y teclado en Chrome (`npm run playtest`), sin avisos de consola; versión de un solo archivo dentro de un marco aislado y sin almacenamiento; jugador simulado con distintos reflejos.
4. **Errores encontrados y corregidos:** en lo hondo casi todo eran carpas y podía salir un pejelagarto a primera hora; la caña de fibra se podía comprar sin pescar; nunca se rompía la línea; la cámara quedaba dentro de la casa al despertar; la noche era demasiado oscura; encender las lámparas obligaba a recompilar materiales.
5. **Pendiente:**
   - Medir cuadros por segundo en la computadora de Gabriel: el contenedor no tiene tarjeta gráfica. Opciones > Cuadros por segundo los muestra.
   - Confirmar con personas la dificultad y el ingreso por hora. El jugador simulado gana cerca de $310 en 12 minutos, más que el supuesto del modelo económico.
   - El sonido se comprobó por código, no de oído.
   - No hay controles táctiles ni de mando.
   - El follaje cercano puede tapar la cámara un momento.
6. **Criterios de aceptación:** cumplidos el ciclo, el guardado, la consola limpia y las pruebas. Los de diversión y 60 cuadros por segundo dependen de la prueba de Gabriel.
7. **Siguiente:** ajustes de esa prueba y, con su visto bueno, Fase 2.

| Presupuesto | Límite | Medido |
| --- | --- | --- |
| Triángulos visibles | 600,000 | 377,000 (718,000 con sombras y reflejo) |
| Llamadas de dibujo | 200 | 130 |
| Descarga inicial | 25 MB | 1 MB |
| Paso del simulador | 2 ms | 0.001 ms |

## Fase 0: preproducción (validada por Gabriel el 2026-12-22)

1. **Desarrollado:** documento de diseño, estructura, contratos, datos iniciales, reglas de crecimiento y mercado, simulador de economía y cuadro de estilo.
2. **Operativo:** `npm run check` y `npm run balance`. No hay juego ejecutable en esta fase.
3. **Pruebas:** 30 automáticas; 200 partidas simuladas de 300 días para cada uno de cinco perfiles; intento deliberado de cruzar la frontera del simulador, rechazado.
4. **Errores encontrados y corregidos:** pescar rendía más que criar; quedarse sin alimento era irreversible; el negocio se estancaba tras cinco estanques; los árboles lejanos flotaban en el cuadro de estilo.
5. **Pendiente:**
   - El tiempo por lance y el porcentaje de capturas son supuestos.
   - El dinero crece demasiado rápido después de la segunda región.
   - El perfil casual cae en números rojos en 11 de 200 partidas hasta que exista el crédito de la cooperativa.
   - El cuadro de estilo supera el presupuesto de triángulos (1.07 millones frente a 600,000).
6. **Criterios de aceptación:** cumplidos.
7. **Siguiente:** Fase 1, vertical slice.
