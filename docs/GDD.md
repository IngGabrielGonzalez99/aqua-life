# Aqua Life: documento de preproducción (Fase 0)

22 de diciembre de 2026 · Gabriel

Copia del [documento de diseño](https://claude.ai/artifact/KoxuFtifWxP4GN6adNSWPJ), donde se ven los diagramas.

Aqua Life es un simulador en 3D donde empiezas con $600, una caña y un estanque abandonado, y terminas dirigiendo una empresa acuícola en varias regiones. Este documento define qué juego vamos a hacer, cómo se verá, con qué arquitectura y en qué orden.

**Validar la Fase 0 significa aprobar cuatro cosas:**

1. La identidad y el loop del juego.
2. La dirección artística, representada por el cuadro de estilo.
3. La economía inicial, ya comprobada con partidas simuladas.
4. La arquitectura y los criterios de aceptación de la Fase 1.

## Identidad y experiencia

El jugador debe sentir que **cada peso que tiene lo ganó y cada estanque que ve lo construyó**. El tono es tranquilo pero con consecuencias: un descuido cuesta un lote, no la partida.

| Aspecto | Definición |
| --- | --- |
| Género | Simulación de vida y negocio, con pesca y mundo semiabierto |
| Ambientación | Valle rural ficticio de inspiración latinoamericana, con lago, pueblo y ciudad a 9 km |
| Cámara | Tercera persona a pie y al volante; vista elevada para planear la granja |
| Público | Jugadores de simuladores de granja y gestión que buscan sistemas creíbles |
| Plataforma | Navegador de escritorio con teclado y ratón, o con mando |
| Duración objetivo | Unas 35 a 50 horas hasta abrir la segunda región |
| Moneda | Peso ficticio ($) |

### Pilares

Toda función nueva debe reforzar al menos uno. Si contradice alguno, no entra.

- **Se construye de verdad.** Lo que compras existe en el mundo: los costales ocupan la caja de la camioneta y los estanques cambian el terreno.
- **El agua manda.** Temperatura, oxígeno y limpieza explican por qué un lote crece o muere. El jugador puede leerlo en los peces y en el color del agua antes que en un panel.
- **Cada etapa libera de la anterior.** La moto acaba con los viajes en bicicleta, el ayudante con alimentar a mano y los contratos con el regateo diario.
- **Decidir pesa más que repetir.** Las tareas manuales son agradables al principio y delegables después.

### Qué no será

No hay combate, compras dentro del juego, temporizadores para esperar en tiempo real ni multijugador en este plan.

## Loop principal y mecánicas

*Diagram: Cada vuelta del ciclo deja capacidad para una vuelta mayor (loop principal · 6 pasos)*

Revisar · agua, peces, clima, precios\
Producir · pescar, sembrar, alimentar\
Cosechar · decidir talla y momento\
Transportar · carga, frescura, combustible\
Vender · dónde, cuánto y a quién\
Invertir · estanques, vehículos, gente

El mismo ciclo funciona a tres escalas: un lance de pesca dura menos de un minuto, un día de trabajo unos 12 minutos y un lote de tilapia unos 10 días de juego.

### Pesca

1. **Lanzar.** Mantener pulsado carga la fuerza. La distancia y el lugar cambian qué especies pican.
2. **Esperar.** El flotador da toques falsos antes de la picada real. Tirar antes de tiempo espanta al pez.
3. **Clavar.** La picada abre una ventana de 0.6 a 1.4 segundos según la especie.
4. **Recoger.** Se controla la tensión: si se tira siempre, la línea se rompe; si se afloja demasiado, el pez escapa.
5. **Decidir.** Guardar, soltar o vender. La mochila limita los kilos y la frescura baja con las horas.

La lluvia, la hora y la estación cambian la actividad y las especies presentes.

### Tiempo

Una hora de juego dura 45 segundos. Dormir salta la noche, así que un día activo ocupa unos 12 minutos. Las velocidades 3× y 6× se desactivan al pescar y conducir. Hay cuatro estaciones de 12 días.

### Vehículos

| Vehículo | Precio ($) | Carga (kg) | Velocidad (km/h) | Rendimiento (km/L) | Qué desbloquea |
| --- | --- | --- | --- | --- | --- |
| Bicicleta | Inicial | 25 | 25 | Sin combustible | Un costal por viaje |
| Motocicleta | 3,600 | 75 | 65 | 28 | Compra de alimento y primeras entregas |
| Camioneta | 14,500 | 700 | 85 | 8 | Contratos comerciales |
| Camión de carga | 20,000 | 2,500 | 70 | 4.5 | Mayoreo y viajes a la capital |
| Camión refrigerado | 34,000 | 2,200 | 70 | 4 | Frescura en rutas largas |
| Camión de peces vivos | 38,000 | 1,500 | 65 | 3.8 | Venta en vivo |

Todos se conducen en 3D. El peso de la carga cambia aceleración y frenado, y el desgaste aumenta el riesgo de avería.

### Personal

| Puesto | Salario por día ($) | Tareas |
| --- | --- | --- |
| Ayudante | 100 | Alimentar, cosechar, resembrar, limpiar, empacar |
| Técnico | 160 | Vigilar agua, detectar y tratar enfermedades, clasificar y empacar |
| Chofer | 150 | Llevar la cosecha a la ciudad, entregar pedidos, traer alimento |
| Encargado | 240 | Orientar al equipo, pedir alimento, vender en la granja |

Cada persona tiene habilidad, experiencia, productividad y responsabilidad. La probabilidad de error baja con la experiencia y sube con la sobrecarga. Los errores son visibles: un estanque sin alimentar o una ración doble.

Se contrata en el tablón junto al puesto de doña Meche. Hay tres turnos (mañana, tarde y noche, que paga 25 % más) y de seis a catorce personas, según el nivel de la empresa. La granja de la sierra tiene su propio tablón y su propio equipo. Orientar a alguien, en persona o por medio del encargado, divide sus errores entre cuatro durante un día. El salario se paga al amanecer; quien gana mucho menos de lo que sabe, o no cobra, termina por irse.

## Especies y simulación acuícola

El juego tiene nueve especies: cuatro se crían y cinco solo se pescan. Los rangos de agua toman como referencia guías reales; los tiempos están comprimidos para que se jueguen bien.

Además hay cinco peces legendarios, únicos y con nombre: La Abuela, Don Goyo y El Machete en el lago, La Catrina y Tonatiuh en la laguna de la sierra. La gente cuenta dónde, a qué hora, con qué clima y con qué carnada salen. No se venden: se sueltan, dejan un premio de $1,200 a $5,500 y vuelven más pesados.

| Especie de cría | Días a cosecha | Talla (g) | Mayoreo ($/kg) | Menudeo ($/kg) | Alimento por kg ganado (kg) | Temperatura ideal (°C) | Oxígeno cómodo (mg/L) | Densidad máxima (peces/m²) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tilapia | 9 | 500 | 48 | 66 | 1.6 | 26 a 32 | 4 | 3 |
| Bagre | 11 | 800 | 44 | 60 | 1.6 | 24 a 30 | 3 | 3 |
| Carpa | 13 | 1,200 | 38 | 52 | 1.6 | 20 a 27 | 4 | 2 |
| Trucha (segunda región) | 13 | 350 | 98 | 135 | 1.2 | 10 a 17 | 7 | 6 |

Solo se pescan la mojarra (común), la lobina (poco común) y el pejelagarto (raro, hasta 6 kg) en el lago, y el matalote y la trucha dorada en la laguna de la sierra. Los datos también incluyen tamaño máximo, reproducción y resistencia a enfermedades.

### Cómo vive un lote

Un lote pasa por alevín, juvenil, engorde y talla comercial. Cada etapa tiene su propio modelo y comportamiento en el agua.

- **Crecimiento.** Depende del peso actual, la ración, la temperatura, el oxígeno y la limpieza. Nunca salta de etapa.
- **Falta de alimento.** Con menos de un cuarto de la ración ideal, los peces adelgazan. El estrés se acumula y dispara la mortalidad.
- **Exceso de alimento.** El sobrante no engorda. Se pudre, ensucia el agua y baja el oxígeno.
- **Densidad.** Más peces consumen más oxígeno. El calor empeora el problema porque el agua caliente retiene menos. Por debajo del oxígeno mínimo de la especie, el lote empieza a morir el mismo día.
- **Enfermedades.** Aparecen con estrés prolongado y se contagian dentro del estanque. Se tratan, se aíslan o se cosecha antes.

### Red de seguridad

La primera versión de la economía tenía una trampa: quien se quedaba sin dinero para alimento perdía todos sus lotes sin poder reaccionar. Se resuelve con dos reglas.

- **Cosecha de emergencia.** Se puede vender un lote pequeño a menor precio.
- **Crédito de la cooperativa.** Costales a crédito que se pagan al cosechar. Se implementa en la Fase 2.

### Referencias

- [Calidad de agua por especie](https://freshwater-aquaculture.extension.org/water-quality-in-aquaculture), Extension Foundation
- [Engorde de tilapia](https://thefishsite.com/articles/a-guide-to-farming-tilapia-ongrowing-techniques), The Fish Site
- [Cultivo de bagre africano](https://www.fao.org/3/t8389e/T8389E12.htm), FAO

## Economía y progresión

La economía ya se probó con un jugador automático que usa las mismas fórmulas y datos que tendrá el juego. Todas las partidas de los dos perfiles alcanzan todos los hitos.

*Chart: La primera cosecha llega en el día 14 y la segunda región cerca del 176 (simulación de equilibrio del proyecto · 200 partidas por perfil, 300 días)*

Día de juego en que se alcanza cada hito. Punto: mediana. Barra: 80 % central de 200 partidas.\
Jugador constante\
Jugador casual

A 12 minutos por día activo y sin acelerar, la primera cosecha llega en unas 3 horas y la segunda región en unas 35. Un año tiene 48 días.

### Lo que la simulación confirma

Patrimonio mediano al día 120, contando dinero e inversiones a precio de compra:

| Forma de jugar | Patrimonio ($) | Peces perdidos en 300 días |
| --- | --- | --- |
| Constante, alimenta bien | 244,309 | 3.6 % |
| Casual, juega con menos esmero | 74,558 | 5.2 % |
| Solo pesca, nunca invierte | 24,744 | No cría |
| Alimenta 50 % de más | 30,909 | 15.1 % |
| Da una quinta parte del alimento | 14,795 | 87.8 % |

Pescar siempre permite volver a empezar, invertir compensa y alimentar mal sale caro en ambos sentidos.

### Mercado

- **Saturación.** Cada kilo vendido baja el precio del siguiente. El mercado absorbe cerca de un tercio del excedente por día.
- **Canales.** El menudeo paga más y absorbe poco; el mayoreo, al revés. Cada comprador se satura por su cuenta, así que conviene repartir.
- **Temporada.** Cada especie sube 15 % en su mejor estación.
- **Pedidos.** Fijan especie, kilos, talla, fechas y precio. Fallar una entrega cuesta 25 % de su valor y confianza; cumplir trae mejores ofertas. Caben de cuatro a ocho a la vez, según el nivel de la empresa.
- **Competencia.** Granja Los Sauces y la Cooperativa La Esperanza venden grandes lotes y bajan el precio. La libreta lo avisa con días de anticipación.
- **Fechas.** Cuaresma, vacaciones de verano, la fiesta de San Jacinto y las posadas suben la demanda. Un norte, una veda o el exceso de pescado de mar la mueven sin calendario.
- **Almacén.** El cuarto frío ($5,200) guarda 400 kg y permite esperar un mejor precio. El silo ($1,900) guarda 900 kg más de alimento.

| Dónde vender | Horario | Precio frente al mayoreo | Qué exige |
| --- | --- | --- | --- |
| Don Chuy, en la granja | 8 a 18 h | 12 % menos | Nada, ni viaje |
| Pescadería La Perla | 8 a 19 h | Igual | Llevarlo a la ciudad |
| Central de Abastos | 6 a 14 h | 4 % menos, casi sin bajar por volumen | Al menos 80 kg y sin enfermedad |
| Restaurante El Portal | 11 a 21 h | 32 % más, solo pocos kilos | Fresco y de talla comercial |
| Puesto propio | 7 a 15 h | Menudeo, menos 12 % de comisión | Renta de $45 por día abierto; vende poco a poco |

Sin pedidos, el crecimiento se estancaba después de cinco estanques. Por eso son la puerta de la segunda mitad del juego.

### Expansión

La segunda mitad ofrece tres caminos: crecer en el valle, abrir la sierra o vender mejor. Ninguno hace inútiles a los demás.

| Nivel de empresa | Trámite ($) | Qué pide | Qué abre |
| --- | --- | --- | --- |
| Productor | Inicial | Nada | 6 personas y 4 pedidos |
| Granja registrada | 1,800 | 400 kg vendidos | Préstamos de hasta $15,000, estanque del llano y sala de fileteado |
| Empresa acuícola | 4,500 | 2,000 kg, 6 entregas y 2 personas | La capital, la sierra, el sello y préstamos de $40,000. Paga 12 % de impuesto |
| Grupo Aqua Life | 18,000 | 8,000 kg, 18 entregas y 2 canales | 14 personas, 8 pedidos y préstamos de $90,000. Paga 16 % de impuesto |

- **La sierra ($14,000).** Cuatro canales de agua corriente para trucha. El arroyo es uno solo y se reparte con compuertas.
- **Presentaciones.** De 100 kg enteros salen 45 de filete (2.85 veces el precio por kilo) o 62 de ahumado (2.35 veces). El pez vivo vale 1.32 veces, pero solo viaja en su camión. Cada una tiene su propio mercado.
- **La capital.** A 135 km, solo con camión y desde 60 kg. Compra mucho y toma unas cinco horas.
- **Sello Agua Limpia ($4,500).** Paga 8 % más; se pierde con dos revisiones malas.

### Límites de esta prueba

El tiempo por lance y el porcentaje de capturas son supuestos, y se medirán con personas en la Fase 1. La Fase 6 corrigió el tramo final, que acumulaba unos $1.22 millones al día 300. Ahora los tres caminos de crecimiento llegan a entre $344,000 y $396,000.

## Dirección artística, interfaz y sonido

El estilo es low poly semirrealista: **siluetas y proporciones reales, facetas visibles y luz creíble**. El cuadro de estilo fija ese objetivo y está renderizado con Three.js, la misma tecnología del juego.

![Cuadro de estilo: lago al atardecer con muelle, pescador, casa iluminada, estanques y bosque en la niebla](arte/cuadro-de-estilo.jpg)

Es un estudio de luz, paleta y formas, no arte final. En la Fase 1 mejoran el modelo del personaje, los bordes de los estanques, la variedad de vegetación y las texturas.

### Personajes

Al empezar se elige quién llega al lago: ocho personajes listos o uno propio, con piel, complexión, silueta, rostro, ojos, cabello, barba, lentes, pecas, sombrero y ropa. La pantalla es el estudio de un fotógrafo de pueblo. Después se cambia en la puerta de la casa, en la cabaña o desde la mochila, gratis y sin ventajas de pesca. Vecinos y trabajadores usan el mismo cuerpo y la misma ropa, así que todos pertenecen al mismo lugar.

### Reglas visuales

| Elemento | Se hace | Se evita |
| --- | --- | --- |
| Personas | 7.5 cabezas de alto, ropa de trabajo, gestos sobrios | Cabezas grandes, ojos de caricatura |
| Color | Verdes oliva, tierras y ocres; acentos en ropa, techos y maquinaria | Saturación alta uniforme |
| Terreno | Facetas irregulares, color según altura, pendiente y uso | Cuadrícula visible, planos vacíos |
| Agua | Reflejo, transparencia por profundidad, orilla suave; color según su limpieza | Plano azul opaco |
| Materiales | Rugosidad distinta por material; mapas normales en madera, metal y tela | Brillo plástico general |
| Luz | Sol cálido, sombras suaves, niebla de distancia, ciclo completo de día | Luz plana de mediodía |
| Edificios | Desgaste, reparaciones y objetos que cuentan quién vive ahí | Cajas repetidas |

### Interfaz

La interfaz toma la forma de objetos de trabajo: libreta de campo, etiquetas de costal, notas de venta y un mapa doblado. La información básica se lee en el mundo y el detalle se abre al acercarse.

- **Siempre visible:** hora, clima, dinero y lo que se lleva en la mano.
- **En la libreta:** inventario, estanques, peces, personal, vehículos, calendario y cuentas.
- **En el lugar:** tienda, mercado y contratos se usan hablando con quien atiende.
- **Accesibilidad:** teclas configurables, tamaño de texto ajustable y ninguna señal que dependa solo del color.

### Sonido

El ambiente cambia por zona, hora y clima: agua, aves, insectos, viento y lluvia. La pesca se puede jugar de oído, porque el carrete, la tensión y la picada suenan distinto. Los motores varían con las revoluciones y la carga. La música es opcional y discreta.

## Arquitectura técnica

Las reglas del juego viven en un simulador que no conoce Three.js ni el navegador. El compilador rechaza cualquier intento de cruzar esa frontera, y ya se comprobó.

*Diagram: Cambiar de motor solo reemplaza la capa superior (arquitectura por capas)*

Cliente web (Fases 1 a 7) · Render: Three.js, sombreadores, cámara · Interfaz: HTML y CSS · Entrada, física de vehículos y audio · Guardado en el navegador\
Cliente Unity o Unreal (después) · Render, interfaz y audio propios del motor · Los mismos modelos en formato glTF · El simulador se traduce a C# o C++ · y se compara con partidas grabadas\
Contratos: la única puerta de entrada y salida · comandos hacia dentro; instantáneas y eventos hacia fuera\
Simulador (TypeScript puro, sin navegador ni Three.js) · Núcleo: tiempo, azar, eventos · Pesca · Acuicultura · Inventario y carga · Economía y mercado · Personal y turnos · Vehículos: costo y desgaste · Clima y estaciones · Versiones de guardado\
Datos en JSON: especies, estanques, vehículos y economía

### Decisiones principales

| Decisión | Motivo | Costo aceptado |
| --- | --- | --- |
| Simulador separado del cliente | Permite migrar de motor y probar meses de juego en segundos | Más disciplina al añadir funciones |
| Azar con semilla y paso fijo | La misma partida se puede repetir para hallar errores y validar la migración | El azar del sistema queda prohibido |
| Datos en JSON, no en código | Se ajusta el equilibrio sin programar y otro motor los lee igual | Requieren pruebas de validez |
| WebGLRenderer de Three.js r188 | [El manual](https://threejs.org/manual/en/webgpurenderer.html) lo recomienda para WebGL 2 y aún llama experimental al de WebGPU | Migrar los sombreadores si se cambia después |
| TypeScript 6 en lugar de 7 | El revisor de código todavía [no es compatible](https://github.com/typescript-eslint/typescript-eslint/issues/12518) con la versión 7 | Compilación más lenta |
| Interfaz en HTML y CSS | Texto nítido, accesible y rápido de iterar | Se rehace en Unity o Unreal |

### Estrategia de assets

1. **Propios:** personaje, peces, vehículos, casa, estanques y herramientas. Se modelan con guiones reproducibles y se exportan a glTF.
2. **Externos de apoyo:** solo con licencia CC0 y repintados con la paleta. [Quaternius](https://quaternius.itch.io/quaternius-lowpoly-bundle) es una fuente posible.
3. **Provisionales:** permitidos durante el desarrollo, registrados en una lista y prohibidos al cerrar cada fase.
4. **Registro:** cada archivo anota origen, licencia, triángulos y estado.

### Presupuesto de rendimiento

| Medida | Objetivo a 1080p |
| --- | --- |
| Fluidez | 60 cuadros por segundo, mínimo 45 |
| Triángulos visibles | Hasta 600,000 |
| Llamadas de dibujo | Hasta 200 |
| Descarga inicial | Hasta 25 MB |
| Paso de simulación | Menos de 2 ms |

El cuadro de estilo usa 62 llamadas y 1.07 millones de triángulos. La Fase 1 debe bajar esa cifra simplificando la vegetación lejana.

## Roadmap y criterios de aceptación

Cada fase termina con algo jugable y un informe de siete puntos. No se abre la siguiente si quedan problemas importantes.

| Fase | Entrega | Se cierra cuando |
| --- | --- | --- |
| 0. Preproducción | Este documento, estructura, contratos y economía simulada | Gabriel la valida |
| 1. Vertical slice | Lago, personaje, pesca, mochila y puesto de venta | Se cumplen los criterios de abajo |
| 2. Acuicultura | Estanques, alevines, agua, alimento, enfermedades y cosecha | Un lote completo se cría y vende; el descuido se nota y se puede corregir |
| 3. Ciudad y transporte | Ciudad, tiendas, motocicleta y camioneta | El viaje de ida y vuelta se disfruta y la carga limita de verdad |
| 4. Comercialización | Compradores, precios, contratos, almacén y competencia | Elegir dónde y cuándo vender cambia el resultado |
| 5. Personal | Contratación, turnos, errores y supervisión | La granja opera una semana sin el jugador |
| 6. Expansión | Segunda región, trucha, camiones y mejoras | El tramo final mantiene decisiones interesantes |
| 7. Pulido | Animación, sonido, luz, optimización y ajuste | Sin errores graves y dentro del presupuesto de rendimiento |
| 8. Migración | Guía y pruebas para Unity o Unreal | El simulador traducido reproduce partidas grabadas |

El guardado y el sonido básico entran desde la Fase 1, aunque su pulido sea de la Fase 7. Añadirlos tarde obligaría a rehacer sistemas.

### Fase 1 en tareas

1. Aplicación web, carga de recursos y ciclo de simulación.
2. Terreno, lago, vegetación y casa con el estilo aprobado.
3. Personaje animado, movimiento, colisiones y cámara.
4. Pesca completa con cuatro especies y sonido.
5. Mochila, frescura, puesto de venta y tienda de mejoras de caña.
6. Día y noche, clima, guardado y opciones.
7. Pruebas, rendimiento y corrección.

### Criterios de aceptación de la Fase 1

- [ ] El recorrido pescar, guardar, vender y mejorar la caña funciona de principio a fin.
- [ ] Gabriel juega 15 minutos y quiere seguir.
- [ ] La imagen en movimiento iguala o supera el cuadro de estilo.
- [ ] Mantiene 60 cuadros por segundo a 1080p en la computadora de Gabriel.
- [ ] Guardar y cargar conserva dinero, inventario, hora y clima.
- [ ] No hay errores en la consola, botones sin función ni modelos provisionales.
- [ ] Las pruebas automáticas pasan.

## Riesgos y decisiones abiertas

El mayor riesgo es el arte: el código avanza más rápido que los modelos y las animaciones de calidad comercial.

| Riesgo | Respuesta |
| --- | --- |
| Personaje y animaciones por debajo del nivel esperado | Se resuelven al inicio de la Fase 1. Si no alcanzan, se evalúa comprar o encargar esa pieza |
| El alcance crece sin control | Una idea nueva entra solo si reemplaza otra o pasa a la Fase 6 |
| Rendimiento en equipos sin tarjeta dedicada | Presupuesto medido en cada entrega y tres niveles de calidad |
| Pescar cansa al repetirse | Variedad por lugar, clima y especie; se mide con la prueba de 15 minutos |
| La economía real difiere de la simulada | Se registran partidas de prueba y se recalibra el jugador automático |
| El perfil casual queda sin dinero | Ocurrió en 11 de 200 partidas simuladas. El crédito de la cooperativa lo cubre desde la Fase 2 |

### Decisiones abiertas

- ¿En qué repositorio de GitHub vivirá el código?
- ¿Se mantiene el valle ficticio latinoamericano o se prefiere un país concreto?
