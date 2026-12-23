# Progreso

## Corrección: pino a media carretera (reportado por Gabriel el 2026-12-23)

- **Falla:** un pino del bosque lejano, que es solo decorado, cayó en el arranque de la carretera a la ciudad. No tenía choque: los vehículos lo atravesaban y por eso las pruebas de rutas no lo vieron.
- **Arreglo:** esos pinos ya no se dibujan donde se puede llegar a pie. El resto del monte queda en su sitio.
- **Prueba nueva:** `tools/playtest/clear.mjs` revisa todo lo que se dibuja sobre la carretera y la terracería, tenga choque o no.

## Mejora: creador de personaje (pedida por Gabriel el 2026-12-23, pendiente de su opinión)

- **Qué es:** al empezar una partida se elige quién llega al lago, en el estudio de un fotógrafo de pueblo con telón pintado a mano. Ocho personajes listos (Mateo, Lucía, Don Julián, Inés, Amaru, Tomás, Nadia y Beto) o uno propio: 8 tonos de piel, complexión, silueta, 5 rostros, ojos, 12 peinados, colores de cabello, barbas, lentes, pecas, 7 sombreros, 7 prendas de arriba, 3 para encima, 5 de abajo y 3 calzados, cada una con sus colores.
- **Cómo se usa:** cada opción se ve en foto con la persona que se está armando. Se gira arrastrando, con los botones o con la palanca derecha; la rueda acerca. Hay «Al azar» y «Deshacer». Funciona con ratón, teclado, mando y ventana angosta.
- **Después:** F en la puerta de la casa o de la cabaña, y el botón de la pestaña Mochila. No cuesta ni gasta tiempo.
- **Modelo nuevo para todos:** jugador, vecinos y trabajadores comparten cuerpo, rostro y ropa rehechos. Parpadean, mueven los ojos y descansan el peso en una pierna. Mochila nueva, cortada a la medida de quien la lleva.
- **Guardado:** versión 9. Las partidas anteriores abren con el pescador de siempre. Entrar al creador y salir no borra ni escribe nada.
- **Corregido al probar:** cabello que atravesaba las gorras por detrás, pantalón que asomaba bajo el impermeable, botones de la camisa sobre el vadeador, sombra del ala que tapaba los ojos.
- **Pruebas:** `look.test.ts` y `tools/playtest/wardrobe.mjs` (88 opciones con la interfaz, cancelar, guardar, casa, mochila, teclado, mando y ventana angosta). Repetidos 15 recorridos anteriores.
- **Rendimiento:** hasta 373,000 triángulos a la vista y 181 llamadas de dibujo. Armar un cuerpo toma la mitad que al principio de esta mejora.

## Corrección: entrada a la casa (reportada por Gabriel el 2026-12-23)

- **Falla:** el terreno baja hacia el lago y el único escalón quedaba flotando a 70 cm. No se podía subir y el jugador se metía debajo del porche.
- **Arreglo:** escalera completa que llega al suelo que haya, faldón de tablas, barandal en los costados y cimiento hasta abajo. Ya no se puede pasar debajo de una tarima baja, en ningún lugar.
- **Encontrado al revisar lo demás:** al muelle de la laguna de la sierra tampoco se podía subir a pie. Ahora arranca en tierra firme.
- **Por qué no salió antes:** las pruebas ponían al jugador directamente en la puerta y en el muelle. `tools/playtest/steps.mjs` llega caminando a la casa, la cabaña y cada tarima.

## Partida de prueba con $10,000,000 (pedida por Gabriel el 2026-12-23)

- **Qué es:** botón «Partida de prueba» en la portada. Empieza con $10,000,000, con el pescado vendido y las entregas que piden los niveles de la empresa, todos los clientes disponibles y las pistas de los cinco legendarios en la libreta. Comprar, contratar y construir le toca al jugador.
- **Se guarda aparte**, con su propio respaldo. La partida del jugador no se lee ni se escribe mientras tanto. Se regresa con Esc, «Ir a la portada», «Volver a tu partida».
- **Corregido de paso:** al recargar una partida guardada manejando, el vehículo salía encima del muelle en la portada; y al cambiar de partida podían pasar avisos y cobros de la anterior.
- **Pruebas:** `trial.test.ts` compra todo hasta el último nivel; `tools/playtest/trial.mjs` lo repite con la interfaz y comprueba que la partida propia queda idéntica. Rutas repetidas con los seis vehículos, choferes, autobús y capital.
- **Antes de vender el juego:** decidir si el botón se queda.

## Mejora: peces legendarios y revisión de rutas (pedida por Gabriel el 2026-12-23, pendiente de su opinión)

- **Legendarios:** La Abuela, Don Goyo y El Machete en el lago; La Catrina y Tonatiuh en la laguna de la sierra. Cada uno tiene quien cuenta su historia, hora, clima y carnada. Se ve su sombra, asoma el lomo, desprecia la carnada equivocada, pelea hasta el final, se suelta, deja premio y vuelve más pesado a los doce días.
- **Fallas de rutas encontradas y corregidas:**
  - A pie se caía y se atoraba al entrar al puente desde la ciudad: el terreno no llegaba al borde.
  - Un vehículo que metía la punta en el agua o en un talud podía quedar atrapado sin remedio. Pasaba en 4 a 12 de cada 100 recorridos sin cuidado.
  - En el valle, los camiones salían de su lugar con varias maniobras y el refrigerado casi no cabía de regreso. La fila se movió y se abrió.
  - Los choferes atravesaban el tablón de personal en las dos granjas y, en el valle, la orilla del lago.
  - Al bajar de un camión, la cámara quedaba pegada a la cabeza.
- **Red de seguridad:** si un vehículo lleva unos segundos acelerando sin moverse, F lo devuelve gratis al camino.
- **Pruebas:** `legends.mjs`, `routes.mjs` (a pie, seis vehículos, autobús, capital y choferes) y `traps.mjs` (cientos de recorridos sin cuidado por vehículo). Los 22 recorridos anteriores siguen pasando.
- **Límite conocido:** menos de 1 de cada 100 recorridos sin cuidado termina en un rincón del que cuesta salir a pura maniobra. Para eso está F.

## Fase 7: pulido profesional (entregada el 2026-12-23, pendiente de validar)

1. **Desarrollado**
   - **Luz y materiales:** madera con veta, metal y pintura que reflejan el cielo, piedra con poros, suelo con grano fino, sombra de contacto bajo personas y vehículos, luz de rebote en lo que queda en sombra, bruma que se enciende hacia el sol, resplandor en lámparas y destellos, y piso que se moja y se seca con la lluvia.
   - **Animación:** la caña sale de la espalda y vuelve a ella, el cuerpo se inclina al arrancar, frenar y girar, los comerciantes siguen al jugador con la mirada y asienten, los árboles se mecen, y los pasos levantan polvo o salpican.
   - **Sonido:** siete piezas musicales según lugar, hora y clima, con guitarra, flauta, marimba y sonaja; tambores durante la pelea con un pez; eco distinto en campo, pueblo y sierra.
   - **Rendimiento y carga:** pasto y árboles repartidos por zonas, pantalla de carga, preparación de materiales antes de empezar y calidad automática que baja sola hasta que el juego va fluido.
   - **Guardado:** respaldo cada cuatro minutos y recuperación automática si la última partida se daña. Si la tarjeta gráfica se reinicia o algo falla, el juego guarda y ofrece volver a cargar.
   - **Controles:** mando de consola y teclas configurables, los dos prometidos en el documento de diseño.
   - **Economía:** un lote por debajo de su oxígeno mínimo ahora se asfixia. Se avisa en pantalla.
2. **Operativo:** todo lo anterior. Las partidas de todas las fases se abren.
3. **Pruebas:** 182 automáticas, 22 recorridos en Chrome (el nuevo juega con un mando simulado), diez partidas de un jugador al azar que aprieta de todo (`tools/playtest/monkey.mjs`) y medición de la música (`tools/playtest/music.mjs`). Simulación económica antes y después: sin cambios apreciables para quien cuida su granja.
4. **Errores encontrados y corregidos:** las sombras de la mañana y el atardecer quedaban casi negras; las notas agudas de la guitarra desafinaban; la notificación de asfixia no existía; un error al dibujar dejaba la pantalla congelada sin aviso; el primer trazo de los charcos parecía nieve.
5. **Pendiente:**
   - Medir cuadros por segundo en la computadora de Gabriel (Esc, Opciones, Cuadros por segundo). Aquí no hay tarjeta gráfica.
   - Oír la música: se midió volumen, saturación, escala y silencios, no gusto.
   - Probar con un mando de verdad.
   - En el patio de la sierra, con otros camiones estacionados, la vuelta se da en tres tiempos.
6. **Criterio de aceptación:** «Sin errores graves y dentro del presupuesto de rendimiento». Sin errores en ninguna prueba. Dentro del presupuesto: como máximo 355,000 triángulos visibles (límite 600,000) y 182 llamadas de dibujo (límite 200). Falta confirmar los 60 cuadros por segundo en su equipo.
7. **Siguiente:** ajustes de esa prueba y, con su visto bueno, Fase 8: guía y pruebas de migración a Unity o Unreal.

## Mejora: inventario y barra rápida (pedida por Gabriel el 2026-12-22; la dio por buena al autorizar la Fase 7)

- **Desarrollado:** barra de cinco espacios (teclas 1 a 5), caña que se guarda y se saca, manos libres, estuche del agua en la mano, cañas que se conservan y mochila en casillas con arrastrar, clic o teclas.
- **Controles:** I abre la mochila, Tab la libreta y T cambia la velocidad del tiempo.
- **Pruebas:** `packages/sim/test/inventory.test.ts` y `tools/playtest/inventory.mjs`.
- **Sigue:** cooperativo para dos, con un jugador de anfitrión. Lo personal ya está separado en el guardado; falta repartir pesca, manos y vehículo por jugador, y la conexión.

## Fase 6: expansión y profundidad (entregada el 2026-12-22; Gabriel autorizó seguir esa noche)

1. **Desarrollado:** una segunda granja en la sierra con cuatro canales de agua corriente, arroyo repartido con compuertas, laguna, cabaña, bodega y personal propio; tres especies nuevas (trucha de cría, matalote y trucha dorada); tres camiones (carga, refrigerado y peces vivos); viaje a la capital; filete, ahumado y pez vivo, cada uno con su mercado; sala de fileteado, ahumadero, cuarto frío de la sierra y un estanque grande en el llano; Caja Popular con cuatro niveles de empresa, préstamos, impuestos, concesión de agua y Sello Agua Limpia; Fonda El Encinal; autobús de tres paradas; pestaña Empresa, comparación de vehículos y mapa de la sierra.
2. **Operativo:** todo lo anterior se compra, se construye, se ve en el mundo y se administra desde la interfaz. Las partidas de las Fases 1 a 5 se abren.
3. **Pruebas:** 161 automáticas, 15 de ellas de la expansión; siete recorridos nuevos en Chrome (papeles, sierra, proceso, capital, laguna, camino y equipos) y los trece de las fases anteriores, sin avisos de consola; partidas simuladas de 300 días por tres caminos de crecimiento.
4. **Errores encontrados y corregidos:** la capital compraba sin exigir los papeles que la interfaz anunciaba; la tabla de precios no mostraba la trucha; la cosecha viva se anunciaba «en hielo»; las metas insistían en el puesto y la mochila cuando la partida ya iba en otra cosa; un pedido a don Chuy se podía elegir en la sierra, donde él no sube; las piedras de los cerros parecían flotar; caminar por el arroyo no frenaba; los avisos de dinero de dos granjas llenaban la pantalla.
5. **Pendiente:**
   - Confirmar con una persona que manejar un camión se siente bien y que los trámites se entienden.
   - Medir cuadros por segundo en la sierra en la computadora de Gabriel.
   - El sonido se comprobó por código, no de oído.
   - Un canal sin oxígeno castiga poco: pierde cerca de 9 % de los peces en dos días y medio.
   - En el patio de la sierra, con otros camiones estacionados, la vuelta se da en tres tiempos.
6. **Criterio de aceptación:** «El tramo final mantiene decisiones interesantes». Cumplido en la simulación: empezar por el valle, la sierra o el comercio llega a resultados parecidos al día 300 con inversiones distintas, y el patrimonio baja de $1.22 millones a menos de $400,000. Que se sienta interesante lo decide la prueba de Gabriel.
7. **Siguiente:** ajustes de esa prueba y, con su visto bueno, Fase 7: pulido.

| Camino (patrimonio mediano) | Día 120 | Día 180 | Día 240 | Día 300 |
| --- | --- | --- | --- | --- |
| Primero el valle | $30,178 | $105,910 | $147,902 | $396,427 |
| Primero la sierra | $28,454 | $63,210 | $196,543 | $389,224 |
| Primero el comercio | $26,900 | $89,835 | $172,564 | $344,298 |

| Con todo delegado al personal | Invertido | Ganancia por día |
| --- | --- | --- |
| Valle, 4 estanques y camioneta | $31,700 | $562 |
| Valle con estanque grande | $48,700 | $1,350 |
| Valle con refrigerado | $82,700 | $1,584 |
| Valle con fileteado | $59,700 | $1,865 |
| Sierra con camioneta | $52,500 | $839 |
| Sierra con ahumadero | $61,500 | $1,273 |
| Las dos granjas con todo | $198,700 | $3,079 |

| Presupuesto | Límite | Granja del valle | Patio de la sierra | Canales | Calle |
| --- | --- | --- | --- | --- | --- |
| Triángulos visibles | 600,000 | 467,000 | 112,000 | 74,000 | 245,000 |
| Llamadas de dibujo | 200 | 166 | 66 | 51 | 100 |

## Fase 5: personal y automatización (validada por Gabriel el 2026-12-22)

1. **Desarrollado:** cuatro puestos (ayudante, técnico, chofer y encargado) y nueve tareas; candidatos con habilidades, ritmo, responsabilidad y manera de ser; tablón de avisos junto al puesto; tres turnos; salario, ánimo, aumentos y renuncias; errores que se notan en los peces, el agua y el dinero; orientación en persona o por el encargado; instrucciones para vender, surtir, cosechar y resembrar; bitácora. Todos se ven: llegan a pie, caminan a cada estanque y usan cubeta, red, sonda, tablilla o bolsa de alevines. El chofer maneja tu vehículo hasta San Jacinto y regresa.
2. **Operativo:** contratar, orientar, cambiar turno, orden de tareas y salario, dar descanso, despedir, dar instrucciones y dejar que el negocio siga solo mientras pescas, viajas o duermes. Las partidas de las Fases 1 a 4 se abren.
3. **Pruebas:** 144 automáticas, 26 de ellas del personal; recorridos en Chrome de pesca, un lote completo, los viajes, el mercado y el nuevo del personal (equipo, viaje del chofer y una semana sin jugador), sin avisos de consola; 40 granjas simuladas por cada combinación de equipo.
4. **Errores encontrados y corregidos:** la gente aprendía más rápido de lo que se le podía pagar y renunciaba; el chofer salía con la caja vacía; el encargado compraba alimento caro mientras el chofer lo traía barato; un equipo novato ganaba igual que uno experto; los salarios del diseño hacían perder dinero con tres estanques; las metas pedían tareas que el equipo ya hacía; los avisos de pago se encimaban al amanecer.
5. **Pendiente:**
   - Confirmar con una persona que el ritmo de contratar se siente bien y que los errores se entienden.
   - Medir cuadros por segundo con seis trabajadores en la computadora de Gabriel.
   - Al cruzarse, dos trabajadores pueden rozarse un instante.
   - Con dos estanques un equipo completo cuesta más de lo que produce. Es intencional y el tablón lo advierte para el encargado.
   - El tramo final todavía acumula dinero demasiado rápido. Se corrige en la Fase 6.
6. **Criterio de aceptación:** «La granja opera una semana sin el jugador». Cumplido: en el juego pasó siete días sola, cosechó y resembró tres veces, vendió en la ciudad, nadie renunció y ganó dinero. La misma semana sin personal se pierde.
7. **Siguiente:** ajustes de la prueba de Gabriel y, con su visto bueno, Fase 6: expansión.

| Granja sin jugador, por día | Ventas | Salarios | Otros gastos | Ganancia |
| --- | --- | --- | --- | --- |
| 2 estanques, ayudante y encargado | $380 | $331 | $261 | −$203 |
| 3 estanques, ayudante y chofer con camioneta | $835 | $262 | $486 | $95 |
| 4 estanques, ayudante y chofer | $1,681 | $262 | $900 | $527 |
| 4 estanques, los cuatro puestos | $2,084 | $683 | $876 | $544 |

| Presupuesto | Límite | Granja sin personal | Granja con seis personas |
| --- | --- | --- | --- |
| Llamadas de dibujo | 200 | 166 | unas 180 |
| Triángulos dibujados, con sombras y reflejo | 600,000 visibles | 846,000 (unos 450,000 visibles) | unos 870,000 |

## Fase 4: economía y comercialización (validada por Gabriel el 2026-12-22)

1. **Desarrollado:** cinco formas de vender (don Chuy en la granja, La Perla, Central de Abastos, El Portal y un puesto propio en el mercado municipal), cada una con su precio, su horario, sus exigencias y lo que aguanta comprar; pedidos con contrato y reputación; dos granjas que compiten; cuatro temporadas de venta al año e imprevistos; cuarto frío y silo; tres lugares nuevos en San Jacinto; libreta con precios de dos semanas, pedidos, cuentas y plano de la ciudad; sonido del mercado.
2. **Operativo:** vender por especie y por partes en cada comprador, rentar y surtir el puesto y elegir su precio, firmar y entregar pedidos, encargar las obras y guardar cosecha en frío, subir y bajar la carga por especie. Las partidas de las Fases 1 a 3 se abren.
3. **Pruebas:** 118 automáticas, 24 de ellas de comercio; recorridos en Chrome con la interfaz real de pesca, un lote completo, los viajes y el nuevo de ventas (compradores, puesto y almacén), sin avisos de consola; 200 partidas simuladas de 300 días por cada forma de jugar.
4. **Errores encontrados y corregidos:** esperar un mejor precio con el cuarto frío pagaba menos que vender de inmediato; la renta diaria del puesto frenaba a quien empieza, y ahora solo se cobra cuando abre; al vender varias especies el total quedaba escondido; la Central no decía cuánto pagaba por un montón chico; un árbol atravesaba el cuarto frío; la Central y El Portal estaban oscuros; la barra de caldos tapaba el puesto; en equipos muy lentos el primer cuadro podía traer un tiempo negativo y la escena salía quemada.
5. **Pendiente:**
   - Confirmar con una persona que las decisiones de venta se entienden sin explicación y que el ritmo se siente bien.
   - Medir cuadros por segundo en la computadora de Gabriel, sobre todo dentro del mercado.
   - El sonido se comprobó por código, no de oído.
   - El tramo final todavía acumula dinero demasiado rápido. Se corrige al diseñar la expansión de la Fase 6.
6. **Criterio de aceptación:** «Elegir dónde y cuándo vender cambia el resultado». Cumplido en las pruebas: repartir 200 kg entre compradores paga al menos 35 % más que dejarlos en la granja, y 130 kg de tilapia valen en promedio $5,482 antes de que venda la competencia, $3,677 el mismo día y $4,400 cuatro días después con cuarto frío.
7. **Siguiente:** ajustes de la prueba de Gabriel y, con su visto bueno, Fase 5: personal.

| Ritmo simulado (día mediano) | Motocicleta | Camioneta | Segunda región |
| --- | --- | --- | --- |
| Jugador constante | 15 | 58 | 157 |
| Jugador casual | 29 | 89 | 208 |

| Presupuesto | Límite | Granja | Calle | Mercado | Central |
| --- | --- | --- | --- | --- | --- |
| Triángulos dibujados, con sombras y reflejo | 600,000 visibles | 845,000 (unos 450,000 visibles) | 488,000 | 418,000 | 387,000 |
| Llamadas de dibujo | 200 | 159 | 82 | 63 | 62 |

## Fase 3: ciudad y transporte (validada por Gabriel el 2026-12-22)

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
