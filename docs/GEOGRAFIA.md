# Cartografía de Piura

Los mapas de ONG, Brigada y Defensa Civil utilizan Leaflet y teselas HTTPS de [OpenStreetMap](https://www.openstreetmap.org/copyright). Calles, carreteras, centros poblados, ríos y límites de la base proceden de esa cartografía. No se utiliza el anterior fondo esquemático.

## Referencias verificables

Coordenadas en WGS84, orden latitud/longitud. Las capturas OSM y sus URL están en [geography/osm-places-source.json](geography/osm-places-source.json).

| Referencia | Latitud | Longitud | Fuente |
|---|---:|---:|---|
| Piura | -5.1971052 | -80.6266607 | [Nodo 272379571](https://www.openstreetmap.org/node/272379571) |
| Catacaos | -5.2654817 | -80.6760774 | [Nodo 320109749](https://www.openstreetmap.org/node/320109749) |
| La Arena | -5.3466201 | -80.7108590 | [Nodo 2610809562](https://www.openstreetmap.org/node/2610809562) |
| Cura Mori: Cucungará | -5.3202649 | -80.6636591 | [Nodo 3285241339](https://www.openstreetmap.org/node/3285241339) |
| La Unión | -5.4043679 | -80.7439051 | [Nodo 2610809567](https://www.openstreetmap.org/node/2610809567) |
| Bernal, provincia de Sechura | -5.4628508 | -80.7423694 | [Nodo 2611314855](https://www.openstreetmap.org/node/2611314855) |
| Monte Castillo | -5.2791699 | -80.7130669 | [Nodo 10279069262](https://www.openstreetmap.org/node/10279069262) |
| Castilla | -5.2016348 | -80.6224752 | [Nodo 3285242971](https://www.openstreetmap.org/node/3285242971) |
| San Martín, Piura | -5.1819614 | -80.6692399 | [Nodo 7573595458](https://www.openstreetmap.org/node/7573595458) |

Los tres acopios del escenario se refieren ahora a **sedes físicas documentadas**: UDEP (acceso por Ramón Mugica), COER Piura (acceso a la sede) y Pinacoteca Municipal / Museo Vicús (referencia histórica de 2017). Los dos primeros completan `CEN-UDEP-ACO` y `CEN-COER-PIU` de los CSV. La ubicación del acceso o sede no determina un almacén interno ni acredita actividad actual. La asociación de estas sedes con las tres ONG del demo, sus existencias y operaciones permanece simulada. Cura Mori conserva la referencia de Cucungará y Monte Castillo su ubicación al oeste de Catacaos.

## Comunidad, distrito y afectación

Una **comunidad** es un núcleo poblado o sector habitado identificable por nombre, distrito y provincia. Para vincular un registro al censo se exige coincidencia exacta de los tres campos, normalizando tildes y mayúsculas, con un único resultado. El código INEI se conserva cuando existe esa coincidencia. Un punto identifica una referencia; no determina el área habitada. Un nombre compuesto, una homonimia o una equivalencia no acreditada quedan pendientes.

Un **distrito** es la unidad administrativa de contexto. La capa opcional, oculta por defecto, conserva seis límites OSM: [Bernal](https://www.openstreetmap.org/relation/1986170), [Catacaos](https://www.openstreetmap.org/relation/1986174), [Cura Mori](https://www.openstreetmap.org/relation/1986179), [La Arena](https://www.openstreetmap.org/relation/1986188), [La Unión](https://www.openstreetmap.org/relation/1986192) y [Piura](https://www.openstreetmap.org/relation/1986208). Se dibuja con contorno gris discontinuo, sin asignarle el riesgo simulado ni utilizarlo como huella comunitaria. La [captura original](geography/osm-boundaries-source.json) y `scripts/prepare-boundaries.py` permiten reconstruirla.

Un **área afectada** requiere geometría del fenómeno y fecha acreditadas. En esta entrega se incorpora la inundación de 2017; no se atribuye todo un distrito a esa afectación. No hay perímetros propios verificados de las 36 localidades, incluido Monte Castillo. Para calcular cuánto de una comunidad se inundó se necesita su huella habitada verificable y su correspondencia temporal con 2017. No se crean círculos, envolventes o límites manuales a partir de los puntos.

## Catálogo incorporado desde los CSV

Los 36 nombres de `centros_poblados.csv` se contrastaron individualmente en Google Maps. La [revisión](geography/territory/google-maps-review.json) conserva consultas, nombres observados y excepciones; no se extrajeron coordenadas ni límites de Google Maps. El contraste oficial utiliza [Centros poblados, Censo INEI 2017, publicados en SIGRID](https://sig.cenepred.gob.pe/sigrid/rest/services/S06_ICO/MapServer/2110002), cuya captura de Piura contiene 2 803 registros.

| Resultado | Tratamiento |
|---|---|
| 20 coincidencias exactas con INEI | Punto censal y código INEI, con la referencia original CSV conservada. No acredita población actual. |
| 6 referencias CSV sin coincidencia oficial exacta | Coordenadas originales y fuente del CSV; se identifican como referencias, sin elevar su nivel de verificación. |
| 10 identidades pendientes | Registro consultable sin pin; no se asigna la posición de otra localidad por cercanía o similitud. |
| 8 instalaciones cartografiadas | Sedes físicas de referencia CSV, sin acreditar uso humanitario actual. |
| 20 centros logísticos y 34 albergues | Sin ubicación exacta acreditada; no se colocan en el mapa ni se convierten en almacenes activos. |

El catálogo está en `server/data/piura-territory.json`; conserva atributos, fuentes, fechas y hashes de los CSV utilizados. Los registros duplicados por función del segundo paquete logístico no se convierten en centros adicionales. No se importan como stock o cobertura las brechas de información. No se proporcionó un padrón verificable de ONG con sedes operativas actuales.

Las siete entidades del simulacro y sus solicitudes conservan sus IDs y se rotulan como **áreas de reporte del simulacro**. El catálogo geográfico no crea cuentas ni reasigna solicitudes históricas a una localidad nueva. Para activar esas entidades faltan responsables, correspondencia operativa y datos actuales.

## Inundación histórica de 2017

Fuente: [INDECI · GeoSINPAD, Áreas inundadas Piura 2017](https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM/SDE_areasInundadasPiura2017/MapServer/0). Captura del 10/10/2026 en hora de Perú: **40 457 polígonos**, con todos sus vértices y huecos originales. Las [capturas paginadas](geography/territory/indeci-2017) se conservan y las pruebas cotejan cada geometría con la versión preparada. No hay simplificación, recorte de polígonos ni ampliación artificial de su contorno.

El mapa solicita la geometría completa que intersecta su extensión visible. Cuando supera 6 000 polígonos, usa una vista general rasterizada de toda la capa en EPSG:3857 y solicita acercar para consultar los polígonos. El raster es solo su representación visual; no sustituye los datos vectoriales originales. La lectura de geometría y catálogo requiere una sesión, igual que el resto del sistema.

El popup muestra área y perímetro **aproximados del polígono completo**, calculados en metros sobre una esfera de radio 6 371 008,8 m y descontando huecos. No se usa `AREA_KM2`, cuya unidad no está acreditada en los metadatos. Un polígono puede extenderse por varios distritos; esa medida no se atribuye al área de una comunidad ni al fragmento visible.

La huella histórica no representa peligro vigente, transitabilidad actual ni todas las comunidades afectadas. Ausencia de polígono no acredita una zona segura. No se usa para modificar el semáforo simulado o bloquear rutas actuales.

Para reconstruir el catálogo y derivados desde los CSV y las capturas conservadas:

```bash
python3 scripts/prepare-territory.py --csv-dir /ruta/al/paquete/geoespacial
```

La regeneración del raster requiere Pillow. La aplicación y la suite usan los derivados conservados. Reutiliza capturas existentes; solo consulta las fuentes si faltan. El uso de la aplicación no depende de esos servicios de geometría externos.

## Recorridos terrestres

Se conservan los trazados entre localidades de la captura original y **36 recorridos estáticos** entre las tres sedes y los siete destinos, 21 normales y 15 alternativas. `server/data/piura-operations.json` guarda coordenadas WGS84, URLs de consulta OSRM, fecha, vías, distancia, geometría completa y puntos ajustados a la vía. `scripts/prepare-geography.py` prepara el archivo de la captura original, `server/data/piura-geography.json`, y `scripts/prepare-operational-geography.py` prepara los recorridos operativos precargados.

La Brigada puede solicitar un cálculo vial durante el uso si la instalación configura `RETO21_ROUTING_URL`. El resultado funciona como referencia y la comprobación de acceso se registra por separado. [Configuración e inicio](CONFIGURACION.md)

| Sede de referencia | Latitud, longitud | Uso documentado |
| --- | --- | --- |
| [UDEP · acceso por Ramón Mugica](https://www.openstreetmap.org/node/5029556005) | -5.1773764, -80.639293 | [2023-03-16](https://www.udep.edu.pe/hoy/2023/03/reinicia-todos-somos-piura-para-ayudar-a-los-damnificados-de-la-region/) |
| [COER Piura · acceso a la sede](https://www.openstreetmap.org/node/11053482014) | -5.1676514, -80.6903167 | [2026-08-08](https://www.gob.pe/institucion/mpfn/noticias/1427392-fiscalia-de-prevencion-del-delito-de-piura-verifico-condiciones-de-almacenes-del-coer-para-garantizar-atencion-humanitaria) |
| [Pinacoteca Municipal · Museo Vicús](https://www.openstreetmap.org/node/5177275421) | -5.1924288, -80.6297923 | [2017-05-31](https://cdn.www.gob.pe/uploads/document/file/3286638/ACTA_SESION_31-05-17.pdf?v=1655917477) |

Los vértices de acceso se comprueban con las [capturas OSM](geography/operations), que conservan la licencia, los nodos y sus posiciones. Se omitieron los nombres e identificadores de cuentas editoras en los tres XML. Todos los extremos de los recorridos quedan a menos de 50 m de los puntos de referencia. No se añaden conectores rectos. Las geometrías de conducción no certifican capacidad para camiones, estado de puentes, transitabilidad actual ni recorrido efectivo durante 2017.

El **cierre simulado en Av. Guillermo Gullman** afecta las rutas normales que pasan por ese tramo. Se selecciona una alternativa precargada que lo evita por vías de Castilla; hacia Monte Castillo el recorrido pasa también por Catacaos. Los recorridos normales del COER que evitan el cierre permanecen disponibles. El **acceso final de Cucungará** demuestra un cierre sin alternativa precargada, con retiro impedido; no afirma que toda Cura Mori esté aislada. Ninguno de estos cierres es un incidente confirmado de 2017 ni una alerta vigente. El selector cambia la comparación visual, sin modificar las condiciones del despacho.

## Riesgo y prioridad de atención

Referencia conceptual: [Manual CENEPRED, versión 2](https://sigrid.cenepred.gob.pe/docs/PARA%20PUBLICAR/CENEPRED/Manual-Evaluacion-de-Riesgos_v2.pdf), riesgo como función de peligro y vulnerabilidad. Para necesidades y daños: [EDAN de INDECI](https://portal.indeci.gob.pe/respuesta/edan/). Las reglas exactas siguientes son **propias del MVP**, sin pretender reproducir un EVAR o un EDAN oficial.

- **Riesgo**: peligro y vulnerabilidad precargados de 1 a 3; producto 1–2 bajo, 3–5 medio, 6–9 alto. CENEPRED contempla cuatro niveles; este demo mantiene los tres del semáforo documentado. Sin datos se muestra sin evaluar. La entrega de ayuda no cambia este riesgo. La huella histórica de 2017 se consulta como evidencia histórica independiente.
- **Prioridad alta**: agua o refugio pendientes de recepción conforme; alimentos pendientes en un escenario con desplazados; o necesidades pendientes con aislamiento y población vulnerable. **Media**: otras necesidades pendientes. **Baja**: necesidades registradas satisfechas. Sin solicitudes se indica que deben confirmarse necesidades, sin concluir que la zona está atendida.
- **Orden del matching**. Primero se considera la prioridad de atención, luego la antigüedad de la solicitud y finalmente su identificador. Se conservan FEFO, topes, reservas y permisos. Las poblaciones de solicitudes distintas se tratan por separado. Los perfiles simulados de afectación, vulnerabilidad y acceso muestran sus motivos en los paneles.

Los datos y las reglas están en `server/assessments.mjs`. La prioridad se recalcula con los saldos actuales, conserva el valor registrado al crear la solicitud y no reescribe informes finales existentes. PDF y Excel incluyen el carácter estimado/simulado de estos datos y la comparación de recorridos.

Defensa Civil consulta recorridos consolidados y Brigada únicamente los de sus despachos. Los informes antiguos sin geometría archivada siguen indicando esa ausencia; no reciben rutas actuales como si correspondieran al corte.

## Uso de la base

Se mantiene atribución visible, HTTPS y las solicitudes normales del navegador. No se descargan teselas en bloque ni para un modo offline. Ante errores de teselas se muestra aviso y opción de reintento; los datos y recorridos locales siguen consultables.

El servicio estándar OSM tiene [política de uso y disponibilidad sin garantía](https://operations.osmfoundation.org/policies/tiles/). Para un despliegue que requiera disponibilidad garantizada, configura una fuente compatible con Leaflet mediante `MAP_TILE_URL` y `MAP_TILE_ATTRIBUTION`, respetando su licencia. Los datos geográficos se atribuyen a OpenStreetMap contributors, ODbL 1.0.
