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
14. **Equipo más caro.** Fibra $750, mochila $850 y carbono $1,700 (los primeros precios, $850, $1,100 y $2,400, le resultaron lentos a Gabriel). Con $600 iniciales la caña se compraba antes de pescar; bajar el dinero inicial habría cambiado el modelo de cría.
15. **Un pez raro casi no pica fuera de su horario.** `offHours` lo define por especie.
16. **Resolución adaptable.** Si el equipo baja de 50 cuadros por segundo, se reduce la resolución antes que el detalle.
17. **`?prueba` entrega el reloj a las pruebas.** Sin ese parámetro el juego no expone nada en `window`.
18. **La granja avanza en pasos de media hora de juego.** Alcanza para que el oxígeno caiga de madrugada y dormir una noche cuesta 48 pasos, no miles.
19. **Los peces tienen estómago.** Comen de lo que flota hasta llenarse, digieren durante el día y lo que sobra se pudre. Así, alimentar bien, poco o de más da resultados distintos sin reglas especiales, y basta una comida diaria.
20. **Se dibujan hasta 70 peces por estanque.** Por debajo de 70 se ve el número real; por encima, una muestra. La cantidad exacta está en la hoja del estanque.
21. **El suelo se excava de verdad.** `setDug` cambia `groundHeight`, y con ella la malla, los choques y la cámara. El pasto del terreno se quita y se devuelve al cambiar de partida.
22. **La granja no se refleja en el lago.** Está tierra adentro; omitirla ahorra unas 25 llamadas de dibujo.
23. **El acopiador llega a la granja y paga 88 % del mayoreo.** Deja un motivo para la ciudad de la Fase 3. Tiene su propia saturación, aparte de la del puesto.
24. **Alimento más barato: $200 en el pueblo y $170 en la ciudad; ciclos de 9 a 13 días en agua ideal.** Con los valores anteriores el bagre perdía dinero y la carpa apenas empataba al jugarlos con la simulación completa.
25. **Guardado versión 2.** Las partidas de la Fase 1 se abren y reciben una granja vacía.
26. **La distancia está comprimida.** El camino mide unos 710 metros y cuenta como 9 km para combustible y desgaste. A escala real el viaje sería aburrido; más corto, la carga no importaría.
27. **El cliente mueve, las reglas cobran.** `Drive` calcula el movimiento sin Three.js y reporta kilómetros; el simulador decide combustible, desgaste y fallas. Migrar de motor solo reemplaza el movimiento.
28. **Nadie se queda varado.** La grúa trae el vehículo a casa y cobra lo que haya; el autobús pasa por los dos lados; sin gasolina se puede empujar despacio.
29. **Motocicleta a $3,600 y camioneta a $14,500.** Gabriel sintió lentas las mejoras. En la simulación, quien cumple a diario compra la camioneta hacia el día 57.
30. **La ciudad paga y vende mejor.** Alimento a $170 ($150 desde ocho costales), equipo con 12 % menos y cosecha al mayoreo completo. El valle sigue sirviendo: ahorra el viaje.
31. **Cuatro luces reales para todos los faroles.** Saltan a los más cercanos cuando están apagadas. El número de luces no cambia, así que los materiales no se recompilan.
32. **Guardado versión 3.** Recuerda dónde quedó el jugador y si iba manejando. Las versiones 1 y 2 se abren.
33. **El valle no se dibuja desde la ciudad ni el lago refleja desde la carretera.** Es lo que mantiene la ciudad por debajo de 110 llamadas.
34. **Cada comprador se llena por su cuenta.** La saturación se guarda por comprador y especie, así que repartir la carga paga más que descargarla en un solo lugar. Es la regla que vuelve decisión el «dónde».
35. **Cinco compradores que se distinguen por lo que exigen, no solo por el precio.** Don Chuy no pide viaje; La Perla acepta casi todo; la Central compra desde 80 kg y casi no baja; El Portal paga 32 % más, pero solo poco, fresco y de talla; el puesto propio cobra menudeo y vende despacio.
36. **La renta del puesto ($45) se cobra solo los días que abre con mercancía.** Cobrarla a diario frenaba a quien apenas empieza.
37. **La competencia se anuncia.** La libreta avisa días antes cuándo venderá otra granja o empieza una temporada. Sin aviso, el «cuándo» sería suerte.
38. **El cuarto frío conserva doce veces más que el hielo.** Con cinco veces, esperar pagaba menos que vender de inmediato y la obra no servía de nada.
39. **Un pedido fija precio, no mercado.** Paga lo pactado aunque el precio baje; fallar cuesta 25 % de esa entrega y confianza, y a la segunda se cancela. Ningún fallo puede quebrar una partida.
40. **La cosecha se vende por especie y por partes.** Se elige nada, un cuarto, la mitad, tres cuartos o todo. Con kilos exactos la hoja se volvía un formulario.
41. **Guardado versión 4.** Añade comercio y cuentas por día. Las versiones 1 a 3 se abren.
42. **Mapa en dos escalas.** Con ocho locales, los números se encimaban en el mapa del valle; la ciudad tiene su propio plano.

43. **El personal usa las mismas reglas que el jugador.** Sirve, cosecha, vende y maneja con las funciones que ya existían; no hay una «producción automática» aparte. Por eso sus errores se ven en el agua y en los peces.
44. **La simulación decide y el cliente actúa.** Un trabajo dura minutos de juego y termina aunque nadie lo mire. Los cuerpos caminan hacia donde ese trabajo ocurre. Con la granja lejos, al dormir o al cargar, aparecen ya en su sitio.
45. **Cuatro puestos, no tres.** El diseño no tenía quién transportara la mercancía, que el documento original sí pide. Se añadió el chofer.
46. **Salarios más bajos que en el diseño inicial.** Ayudante 100, técnico 160, chofer 150 y encargado 240 pesos (antes 120, 240 y 450). Con los anteriores, un equipo completo perdía dinero con tres estanques.
47. **Supervisar es una visita al día.** Orientar divide los errores entre cuatro durante 24 horas. Un encargado lo hace por ti: es la razón para contratarlo.
48. **El equipo obedece instrucciones, no planes.** Dónde vender, cuánto alimento guardar, qué dinero no tocar y qué resembrar. Un editor de rutinas sería más potente y casi nadie lo usaría.
49. **Una reserva que nadie toca.** El equipo no compra nada si el dinero baja de ella. Evita que la automatización quiebre una partida mientras el jugador pesca.
50. **Renunciar tiene aviso.** Piden aumento varios días antes, el ánimo se ve en la libreta y solo se van si ganan menos del 72 % de lo que valen o si no cobran.
51. **Caminos sobre una cuadrícula de 70 cm.** Se recalcula cada cuatro segundos cuando alguien necesita ruta, así rodean estanques recién excavados y vehículos mal estacionados.
52. **El vehículo que lleva el chofer no se puede usar ni remolcar.** Anda de verdad en la carretera, con su carga, y se le puede ver pasar.
53. **Guardado versión 5.** Añade al personal. Las versiones 1 a 4 se abren.

54. **La sierra es otra granja, no otro mapa.** Comparte terreno, carretera y reglas con el valle. Cada región guarda sus estanques, bodega, cosecha y equipo, y por eso mover cosas entre las dos cuesta un viaje.
55. **Los canales se manejan con caudal.** El arroyo trae una cantidad que cambia con la estación y la lluvia, y las compuertas la reparten. Es una decisión distinta de recambiar agua en un estanque.
56. **Camiones más baratos que en el diseño.** Carga $20,000, refrigerado $34,000 y peces vivos $38,000 (antes 95,000, 165,000 y 210,000), con menos capacidad. Con los precios anteriores ninguno se pagaba en una partida de 300 días.
57. **A la capital se viaja sin manejar los 135 km.** Se llega manejando hasta el letrero y el resto pasa en un fundido de unas cinco horas de juego. Conducirlo entero sería repetir la misma carretera varios minutos.
58. **Cada presentación tiene su propio mercado.** Vender filete no baja el precio del pescado entero. Procesar abre mercado en vez de solo multiplicar el precio.
59. **Crecer trae obligaciones.** Los niveles de empresa abren más gente, pedidos y crédito, y desde el tercero se pagan impuestos cada estación. El sello paga más, pero se pierde con dos revisiones malas.
60. **El dinero del tramo final se frena con mercado e inversión, no con castigos.** La demanda por especie tiene un tope, así que ganar más exige otra especie, otra presentación u otra plaza.
61. **La sierra contrata desde su propio tablón.** Quien se contrata en la sierra trabaja ahí; desde la libreta se le puede cambiar de granja.
62. **Guardado versión 6.** Añade la segunda granja, su equipo, los niveles de empresa y dónde duerme cada vehículo. Las versiones 1 a 5 se abren.

63. **Barra de cinco espacios, y vacío significa manos libres.** La caña se guarda con la misma tecla que la saca o pasando a un espacio vacío. Sin caña en la mano no se puede lanzar.
64. **El límite de la mochila sigue siendo el peso.** Las casillas ordenan, no limitan. Un tope de casillas habría cambiado la economía ya equilibrada.
65. **Las cañas se conservan.** Antes, comprar una borraba la anterior. No se venden cañas peores que la mejor que se tiene.
66. **La carnada va al anzuelo, no a la mano.** Su tecla la pone o la quita sin guardar la caña.
67. **La velocidad del tiempo pasa a la tecla T.** Los números quedaron para la barra.
68. **Lo personal va junto en `bag`.** Pescado, cañas, carnada, barra y mochila salieron del estado general para que en cooperativo cada quien tenga lo suyo. Guardado versión 7; las versiones 1 a 6 se abren.

## Fase 7: pulido

69. **El acabado viaja en el alfa del color de vértice.** Madera, metal, piedra, hoja y pintura comparten un solo material y una textura de ruido de 256 × 256. No hay más llamadas de dibujo ni mapas que descargar. `finish.ts` lo decide por el color y `surface.ts` lo dibuja.
70. **Un solo camino de imagen.** Todas las calidades dibujan en alta gama de luz y pasan por el mismo revelado, para que la escena no cambie de color al bajar la calidad. La ligera solo pierde el resplandor y parte del suavizado.
71. **Zonas grandes para árboles (58 m) y pasto (26 m).** Con zonas pequeñas había menos triángulos pero más de 200 llamadas; este tamaño cumple los dos límites.
72. **Calidad automática de fábrica.** Primero baja la resolución y, si no alcanza, el nivel. Recuerda el resultado. Quien elige un nivel a mano lo conserva.
73. **Música compuesta en el momento.** Cada pieza define acordes, compás y ritmos; la melodía sale de una frase que se repite para que se recuerde. Entre piezas hay silencio a propósito.
74. **El respaldo va cuatro minutos atrás.** Si se renovara en cada guardado, un daño llegaría a los dos. Sin espacio, el respaldo se sacrifica antes que la partida.
75. **Al cambiar una tecla ocupada, las dos acciones se intercambian.** Así ninguna se queda sin tecla. Esc, Espacio, números y flechas son fijos.
76. **Asfixia aparte del estrés.** Por debajo del mínimo de la especie muere hasta 90 % del lote al día, según lo que falte. Entre el mínimo y lo cómodo todo sigue igual.
77. **Los legendarios son datos aparte de las especies.** Viven en `legends.json`: no se crían, no se venden y no alteran la economía ni las probabilidades de la pesca normal.
78. **Su aparición depende de la partida y del día, no del azar general.** Así no cambia el resto de la simulación. La vista dice junto a cuál cayó el lance; las reglas deciden si pica.
79. **Un vehículo solo se detiene si el movimiento empeora su situación.** Antes se anulaba todo movimiento con una punta mal puesta, y no se podía ni salir. Los taludes cuentan igual de subida que de bajada.
80. **Volver al camino con F es gratis; la grúa se sigue cobrando.** Atorarse es culpa del juego, quedarse sin gasolina es del jugador.
81. **El claro del monte y la fila de camiones son datos distintos.** Mover la fila no cambia de lugar el resto de la vegetación.
82. **La laguna tapa más el fondo.** Las sombras de los pinos parecían peces y confundían con la del legendario.
83. **La partida de prueba es una partida normal con otro comienzo.** Usa las mismas reglas y el mismo formato de guardado, así que lo que se prueba ahí vale para el juego. Solo adelanta lo que se gana con días de trabajo; el dinero hace el resto. El monto está en `economy.json` (`trialMoney`).
84. **Los escalones se calculan con el terreno.** La casa cuenta cuántos hacen falta desde el porche hasta el suelo. Si cambia el terreno, la escalera sigue llegando.
85. **El aspecto vive en el simulador, no en la pantalla.** `player/look.ts` valida cada campo contra `wardrobe.json`; un dato dañado vuelve a su valor inicial y la partida abre. Cambiarse es gratis y no da ventajas.
86. **La ropa se corta sobre el cuerpo.** Cada prenda es una superficie separada unos milímetros de las medidas de la persona. Por eso una sola prenda sirve para cualquier complexión, y añadir otra no pide modelos nuevos por talla.
87. **Una persona, una llamada de dibujo.** Cuerpo, rostro, cabello y ropa terminan en una malla. El tejido (mezclilla, punto, cuadros, cuero) lo dibuja el material según un código por vértice, y se apaga con la distancia para que no vibre.
88. **Dos niveles de detalle.** El jugador lleva entre 13,000 y 16,000 triángulos; vecinos y trabajadores, entre 6,000 y 8,000.
89. **Las fotos de las opciones se toman con el mismo cuerpo del juego,** una por cuadro, y se guardan. No hay imágenes que mantener aparte.
90. **La partida anterior se borra al confirmar el personaje, no al abrir el creador.**
