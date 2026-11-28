# Anexo técnico de Alivía

Este anexo permite localizar la implementación de lo explicado en los manuales y revisar sus registros de verificación. Está dirigido a desarrollo, integración y mantenimiento. La descripción del recorrido de la ayuda comienza en [Funcionamiento de Alivía](../ESPECIFICACION_F1.md).

## Organización del software

La aplicación de navegador utiliza React y TypeScript, se compila con Vite y presenta mapas mediante Leaflet. El servidor utiliza Node y módulos JavaScript. SQLite conserva los registros y credenciales; ExcelJS y PDFKit generan hojas de cálculo y documentos PDF.

| Responsabilidad | Implementación |
|---|---|
| Entrada HTTP, sesión, acceso y descargas | [Servidor HTTP](../../server/index.mjs) |
| Distribución de decisiones y validación del modelo | [Modelo de negocio](../../server/model.mjs) |
| Cantidades, lotes, compromiso y custodia | [Cálculos de dominio](../../server/domain-core.mjs) |
| Estados de reserva y preparación compartidos por cliente y servidor | [Estados de aportes](../../shared/assignment-state.mjs) |
| Identidades y estado de cuenta | [Acceso personal](../../server/identity-access.mjs) y [credenciales](../../server/auth.mjs) |
| Comunidad, integrantes y lugares | [Comunidad](../../server/communities.mjs) y [permisos](../../server/community-access.mjs) |
| ONG, almacenes e integrantes | [ONG](../../server/ngos.mjs) y [permisos](../../server/ngo-access.mjs) |
| Brigadas, supervisión e integrantes | [Brigadas y supervisión](../../server/responders.mjs) y [permisos](../../server/responder-access.mjs) |
| Recomendaciones y solicitudes | [Recomendaciones](../../server/matching.mjs), [solicitudes](../../server/requests.mjs) y [evaluación orientativa](../../server/assessments.mjs) |
| Elección de apoyo, preparación y aceptación | [Decisiones de ONG y Brigada](../../server/actor-choice.mjs) |
| Retiro, recepción, incidencias y custodia | [Transporte y recepción](../../server/transport.mjs) |
| Lotes y reservas inutilizables | [Inventario](../../server/inventory.mjs) |
| Ejercicios, territorio y cierre | [Operaciones de simulacro](../../server/emergency-operations.mjs), [selección localizada](../../server/localized-exercise.mjs) y [cierre](../../server/emergencies.mjs) |
| Lecturas por organización y pantalla | [Ámbito de consulta](../../server/query-scope.mjs) y [proyección de pantalla](../../server/workspace.mjs) |
| Persistencia y recuperación | [Base de datos](../../server/database.mjs) y [recuperación](../../server/recovery.mjs) |

La implementación descrita se encuentra en el directorio `prototype` del repositorio. El directorio `backend` conserva una propuesta anterior; no es un segundo servidor migrado que se utilice junto con esta aplicación.

## Referencia de intercambio con el servidor

La API es la interfaz HTTP que utiliza el cliente para consultar y enviar decisiones. Las rutas siguientes se añaden al origen configurado de la instalación. Las partes que empiezan por dos puntos representan parámetros; no son identificadores de ejemplo ya existentes. `GET` consulta recursos; `POST` envía una operación.

### Recursos públicos y acceso

| Método | Ruta completa | Significado |
|---|---|---|
| GET | `/api/health` | Disponibilidad de SQLite, versión de esquema y estado del mantenimiento. Devuelve indisponibilidad cuando el último mantenimiento falló. |
| GET | `/api/public-status` | Registro habilitado, activación inicial y modo de práctica |
| GET | `/api/demo-accounts` | Cuentas ficticias solo cuando la configuración de demostración lo permite |
| GET | `/api/territory/departments` | Lista de departamentos y metadatos del catálogo |
| GET | `/api/territory/provinces?parent=:departmentCode` | Provincias del departamento identificado |
| GET | `/api/territory/districts?parent=:provinceCode` | Distritos de la provincia identificada |
| GET | `/api/territory/district/:districtCode` | Geometría de referencia del distrito; código de seis dígitos conservado como texto |
| POST | `/api/setup` | Activación inicial mediante código privado |
| POST | `/api/register` | Registro de identidad personal |
| POST | `/api/invitations/preview` | Consulta de la invitación presentada; no la acepta por sí sola |
| POST | `/api/login` | Inicio de sesión con tipo, usuario y contraseña; el acceso legado por correo corresponde a instalaciones anteriores |

### Consultas y operaciones autenticadas

| Método | Ruta completa | Significado |
|---|---|---|
| POST | `/api/logout` | Terminar la sesión |
| POST | `/api/sessions/revoke` | Revocar las sesiones propias |
| GET | `/api/session` | Identidad pública y contexto de la sesión |
| GET | `/api/workspace?screen=:screen` | Proyección autorizada de una pantalla. `screen` contiene su ruta y filtros. |
| GET | `/api/workspace-events?screen=:screen` | Avisos SSE de cambio en la proyección autorizada. El aviso no incluye datos operativos. |
| GET | `/api/state` | Consulta autorizada conservada por compatibilidad; no es acceso universal a la base |
| POST | `/api/action` | Decisión de negocio con tipo y contenido |
| GET | `/api/commands/:requestId` | Resultado persistido de un envío del mismo autor |
| GET | `/api/geography/catalog` | Referencias geográficas disponibles para consulta |
| GET | `/api/geography/flood-2017?bbox=:bounds&limit=:limit` | Polígonos históricos en el área pedida; el límite admitido es un entero de 100 a 6000 |
| GET | `/api/geography/route` | Recorrido autorizado actual o archivado, con sus parámetros de selección |
| POST | `/api/geography/route` | Cálculo vial a petición de Brigada: `{ dispatchId, leg: 'delivery' \| 'pickup', origin?: [latitud, longitud] }`. `origin` solo se admite para llegar al almacén. Exige permiso de traslados, propiedad del encargo y estado abierto; no escribe operaciones. |
| GET | `/api/diagnostics` | Diagnóstico protegido de supervisión |

Las consultas geográficas comprueban el acceso al recurso, también si se reutiliza una respuesta guardada. Tener una URL no concede acceso a un traslado de otra organización.

### Adjuntos y documentos: significado del identificador

Los endpoints de recepción siguientes utilizan el identificador del **traslado**. No utilizan el identificador propio de la fila de recepción. En el código, la búsqueda compara ese parámetro con `dispatchId`.

| Método | Ruta completa | Objeto que identifica el parámetro |
|---|---|---|
| GET | `/api/receipts/:dispatchId/evidence` | Traslado cuya recepción contiene el adjunto; solo comunidad destinataria autorizada |
| GET | `/api/receipts/:dispatchId/manifest.xlsx` | Traslado con recepción final de la comunidad destinataria |
| GET | `/api/receipts/:dispatchId/acta.pdf` | Traslado con recepción final de la comunidad destinataria |
| GET | `/api/defensa/reports/community/:requestId.pdf` | Solicitud, aunque el segmento del endpoint se llame community |
| GET | `/api/defensa/reports/receipt/:dispatchId.pdf` | Traslado cuya recepción se exporta |
| GET | `/api/defensa/reports/route/:dispatchId.pdf` | Traslado cuyo recorrido se exporta |
| GET | `/api/defensa/reports/final/:reportId.pdf` | Informe final conservado |
| GET | `/api/defensa/routes.xlsx` | Conjunto de rutas autorizado según filtros de consulta |

Los reportes de la familia defensa se reservan a Defensa Civil. El nombre del archivo descargado puede ser distinto del endpoint y no debe utilizarse para deducir otra ruta.

### Contrato de las decisiones de negocio

`POST /api/action` recibe un objeto con `type` y `payload`. `type` selecciona la operación y `payload` contiene sus campos. El [catálogo de operaciones y pantallas](COMANDOS.md) conserva los tipos reconocidos y sus validadores. Los tipos retirados siguen identificados como denegados, no como operaciones disponibles.

El encabezado obligatorio `X-Request-ID` identifica el envío y admite entre 8 y 100 caracteres alfanuméricos o guiones. La combinación de autor y contenido permite recuperar un resultado. Si se reutiliza el identificador con otro contenido o autor, se rechaza. Los envíos nuevos conservan una huella SHA-256 del JSON serializado sin copiar el cuerpo a la firma. Los envíos antiguos siguen verificándose con su firma original. El orden de las propiedades forma parte de la comparación.

El cliente envía además `X-Operation`, `X-Workspace` y `X-Emergency` para comprobar base de trabajo, organización y evento. Esos controles adicionales se aplican cuando el encabezado está presente; los permisos del servidor se comprueban igualmente.

Los errores distinguen entrada mal formada (400), falta de sesión (401), permiso denegado (403), recurso no accesible (404), conflicto o cambio de estado (409), enlace o autorización vencida (410), tamaño de envío (413), validación de campos (422) y límite de intentos (429).

## Persistencia y límites de configuración

El esquema actual de SQLite es la versión 7. La conexión utiliza WAL, claves foráneas, `synchronous=FULL` y transacciones `BEGIN IMMEDIATE`. El estado confirmado, auditoría y respuesta del comando se guardan dentro de la misma operación.

El arranque, el mantenimiento y el diagnóstico de Defensa Civil comprueban la integridad y las claves foráneas. La sonda pública de disponibilidad utiliza una consulta ligera y el resultado del último mantenimiento. Los índices de asignaciones, despachos y recepciones por solicitud se crean de forma aditiva sobre la base v7. El respaldo y la restauración calculan la huella del archivo por bloques.

Las contraseñas usan scrypt con una sal aleatoria. Las sesiones tienen una duración de ocho horas y cookie HttpOnly, SameSite=Strict y Secure cuando se utiliza HTTPS. Son sesiones en memoria, por lo que un reinicio exige nueva autenticación.

El acceso limita ocho fallos por dirección de conexión, tipo y usuario durante quince minutos. En el acceso legado la clave incluye el correo. También limita sesenta fallos por dirección de conexión durante un minuto, sumando los distintos usuarios. Los accesos correctos no consumen cupo. Si muchas personas llegan por el mismo proxy, comparten ese límite agregado. El registro y la activación públicos tienen doce intentos por dirección y operación en quince minutos. La vista previa de invitaciones tiene su propio límite de treinta. Las respuestas limitadas indican los segundos restantes en `Retry-After`.

El cuerpo de envío se limita con `content.length` a 2 000 000 unidades de cadena JavaScript. El adjunto logístico se limita a 1 500 000 unidades de su representación de datos codificada. Esos límites no son una promesa de megabytes de archivo binario: la codificación y Unicode pueden cambiar la correspondencia.

Las respuestas por pantalla y geografía utilizan validación de cambios y compresión. Los presupuestos de contenido serializado son 16 MiB para respuestas operativas, 24 MiB para geografía y 16 MiB para activos del servidor; el cliente limita su caché a 24 entradas y 16 MiB. No se identifican esos valores con el consumo total de memoria del proceso.

El cliente revisa cambios cada quince segundos y al recuperar foco o visibilidad. El mantenimiento del servidor se programa cada sesenta segundos por defecto. Las copias periódicas requieren configurar un directorio de respaldo; su intervalo predeterminado es sesenta minutos, con rango de uno a diez mil ochenta.

Los lotes se consideran utilizables si están aptos y no tienen vencimiento o este es igual o posterior al día siguiente de la fecha UTC actual. UTC es la referencia horaria universal usada por ese cálculo; no debe confundirse el corte con la hora local de presentación de la interfaz.

## Estilos y componentes

La tipografía es Inter, con sustitución por la fuente del sistema si es necesario. Los valores siguientes proceden de [los estilos compartidos](../../src/alivia-theme.css), y los tamaños efectivos dependen de las reglas adaptables de cada componente.

| Uso | Valor |
|---|---|
| Color principal y principal oscuro | `#087f9c` y `#0a5266` |
| Color secundario | `#29a9c1` |
| Fondo de página y superficie | `#f0f7f8` y `#ffffff` |
| Texto y texto secundario | `#183540` y `#526c77` |
| Borde de separación y de control | `#d2e3e7` y `#719aa8` |
| Verde, ámbar y rojo semánticos | `#237458`, `#91621a` y `#a33b46` |
| Texto, fondo y borde deshabilitados | `#556b75`, `#edf2f4` y `#b4c5cc` |

El tamaño compartido de texto principal se adapta entre 14 y 16 píxeles CSS; etiquetas entre 13 y 15; texto secundario entre 12 y 14. A un ancho de hasta 760 píxeles se definen campos de 16 píxeles y controles principales de al menos 44 píxeles. Son valores de estilos, no el resultado de una auditoría completa de accesibilidad.

La navegación se define en [la aplicación](../../src/App.tsx). Los componentes compartidos de [interfaz](../../src/ui.tsx), los [estilos de trabajo](../../src/workspace.css) y los [mapas](../../src/maps.css) completan esos criterios.

## Instalación y mantenimiento

La [guía de configuración e inicio](../CONFIGURACION.md) explica el recorrido con `.env.example`, cuentas propias y práctica separada. La configuración del servidor se carga explícitamente con `node --env-file=.env server/index.mjs`; no basta con copiar la plantilla y ejecutar `npm start`. El nombre del primer administrador se reserva mediante el inicializador y su contraseña se elige al activar la cuenta, sin variables de contraseña en la plantilla.

Los comandos se ejecutan desde el directorio `prototype`. La versión mínima declarada es Node 22.16. Las pruebas documentales y cartográficas utilizan además Python y Poppler. Las rutas y nombres administrativos de los ejemplos se sustituyen por los de la instalación elegida; no describen un servicio activo.

Para preparar una instalación nueva, primero se instalan sus dependencias y se compila. Después se inicializa un directorio que todavía no exista:

```bash
npm ci
npm run build
npm run sistema:inicializar -- .local/operation usuario_admin
```

El inicializador reserva el usuario y escribe un código privado en `configuracion-inicial.txt` dentro del directorio nuevo. El código es de un uso, vence en siete días y se introduce en `/configuracion` de la instancia que use esa base. El titular elige allí nombre y contraseña; el archivo no se publica.

Para preparar un entorno separado de práctica se usa otro directorio nuevo:

```bash
npm run simulacro:preparar -- .local/practica usuario_admin
RETO21_MODE=operation RETO21_DATA_DIR=.local/practica HOST=127.0.0.1 PORT=4174 npm run serve
```

En ese ejemplo, la dirección local sería `http://127.0.0.1:4174` mientras el servidor se ejecute. La indicación es consecuencia de la configuración mostrada, no una comprobación de que ese puerto esté activo. Para servir la instalación de trabajo se elige expresamente su propio directorio.

El origen público se configura mediante `PUBLIC_ORIGIN`; la instalación de operación exige HTTPS fuera de localhost. `MAP_TILE_URL` y `MAP_TILE_ATTRIBUTION` permiten configurar una fuente de teselas HTTPS y su atribución. Su proveedor debe autorizar el uso elegido.

Para comprobar una base, respaldarla y ensayar su restauración se seleccionan origen y destinos reales. Los destinos de copia y restauración no deben existir con información previa:

```bash
RETO21_DATA_DIR="/directorio/de/la/instalacion" npm run db:check
RETO21_DATA_DIR="/directorio/de/la/instalacion" npm run db:backup -- "/directorio/nuevo/copia.sqlite"
npm run db:restore -- "/directorio/nuevo/copia.sqlite" "/directorio/nuevo/restauracion"
```

Se comprueban integridad, relaciones, invariantes de negocio y suma de verificación. La restauración utiliza otro destino para conservar el origen. La configuración de credenciales utiliza `npm run cuentas:configurar` con entrada interactiva oculta y no concede membresías ni reactiva por sí sola una cuenta.

Para la demostración con cuentas sintéticas, sigue la [guía del repositorio](../../README.md). Los inicializadores y respaldos de operación requieren rutas privadas distintas.

## Registros de verificación

Desde la raíz del repositorio, ejecuta `npm run build`, `npm test` y `node scripts/check-f1-documentation.mjs`. Las pruebas de inicio, dominio y API usan instalaciones sintéticas separadas. Las de geografía contrastan los derivados con las fuentes conservadas. La suite también verifica permisos, recuperación de envíos y avisos de cambio entre sesiones. [Pruebas](../../tests)

La comprobación documental relaciona pantallas, operaciones y casos de uso con sus fuentes. Los registros de automatización no sustituyen la aceptación en campo.

## Correspondencia de los documentos con la implementación

Los identificadores se conservan aquí para poder relacionar explicaciones con registros de desarrollo: RN significa regla de negocio, CU caso de uso, RF requisito funcional y RNF requisito no funcional. El sufijo F1 de ciertos identificadores procede del seguimiento de la primera fase. La lectura principal utiliza títulos explicativos en lugar de exigir memorizar esos códigos.

### Reglas de negocio

| Referencia | Apartado explicativo |
|---|---|
| `RN-001` | [Activación de la primera cuenta administrativa](REGLAS_NEGOCIO.md#activación-de-la-primera-cuenta-administrativa) |
| `RN-002` | [Identificación de una persona al ingresar](REGLAS_NEGOCIO.md#identificación-de-una-persona-al-ingresar) |
| `RN-003` | [Contraseñas personales](REGLAS_NEGOCIO.md#contraseñas-personales) |
| `RN-004` | [Tipos de acceso que una persona puede solicitar](REGLAS_NEGOCIO.md#tipos-de-acceso-que-una-persona-puede-solicitar) |
| `RN-005` | [Alcance de una cuenta pendiente de incorporación](REGLAS_NEGOCIO.md#alcance-de-una-cuenta-pendiente-de-incorporación) |
| `RN-006` | [Pertenencia a varias organizaciones](REGLAS_NEGOCIO.md#pertenencia-a-varias-organizaciones) |
| `RN-007` | [Permisos que se pueden delegar](REGLAS_NEGOCIO.md#permisos-que-se-pueden-delegar) |
| `RN-008` | [Vigencia de una invitación](REGLAS_NEGOCIO.md#vigencia-de-una-invitación) |
| `RN-009` | [Destinatario y permisos de la invitación](REGLAS_NEGOCIO.md#destinatario-y-permisos-de-la-invitación) |
| `RN-010` | [Efectos de suspender o dar de baja una cuenta](REGLAS_NEGOCIO.md#efectos-de-suspender-o-dar-de-baja-una-cuenta) |
| `RN-011` | [Protección de la administración del sistema](REGLAS_NEGOCIO.md#protección-de-la-administración-del-sistema) |
| `RN-012` | [Un responsable por organización](REGLAS_NEGOCIO.md#un-responsable-por-organización) |
| `RN-013` | [Límites de quien gestiona un equipo](REGLAS_NEGOCIO.md#límites-de-quien-gestiona-un-equipo) |
| `RN-014` | [Continuidad de una brigada con trabajo pendiente](REGLAS_NEGOCIO.md#continuidad-de-una-brigada-con-trabajo-pendiente) |
| `RN-015` | [Cambio de representante o responsable](REGLAS_NEGOCIO.md#cambio-de-representante-o-responsable) |
| `RN-016` | [Datos necesarios para registrar una comunidad](REGLAS_NEGOCIO.md#datos-necesarios-para-registrar-una-comunidad) |
| `RN-017` | [Ubicación declarada y límite distrital](REGLAS_NEGOCIO.md#ubicación-declarada-y-límite-distrital) |
| `RN-018` | [Detección de organizaciones posiblemente duplicadas](REGLAS_NEGOCIO.md#detección-de-organizaciones-posiblemente-duplicadas) |
| `RN-019` | [Datos de contacto de ONG y Brigada](REGLAS_NEGOCIO.md#datos-de-contacto-de-ong-y-brigada) |
| `RN-020` | [Revisión de una solicitud de incorporación](REGLAS_NEGOCIO.md#revisión-de-una-solicitud-de-incorporación) |
| `RN-021` | [Incorporación previamente invitada](REGLAS_NEGOCIO.md#incorporación-previamente-invitada) |
| `RN-022` | [Edición de datos que cambiaron mientras se revisaban](REGLAS_NEGOCIO.md#edición-de-datos-que-cambiaron-mientras-se-revisaban) |
| `RN-023` | [Guardar un perfil sin modificaciones](REGLAS_NEGOCIO.md#guardar-un-perfil-sin-modificaciones) |
| `RN-024` | [Función de los puntos de ayuda](REGLAS_NEGOCIO.md#función-de-los-puntos-de-ayuda) |
| `RN-025` | [Conservación del destino de una solicitud](REGLAS_NEGOCIO.md#conservación-del-destino-de-una-solicitud) |
| `RN-026` | [Propiedad del almacén de origen](REGLAS_NEGOCIO.md#propiedad-del-almacén-de-origen) |
| `RN-027` | [Restricciones para cambiar un almacén](REGLAS_NEGOCIO.md#restricciones-para-cambiar-un-almacén) |
| `RN-028` | [Uso de la ubicación del dispositivo](REGLAS_NEGOCIO.md#uso-de-la-ubicación-del-dispositivo) |
| `RN-029` | [Autoría de las operaciones anteriores](REGLAS_NEGOCIO.md#autoría-de-las-operaciones-anteriores) |
| `RN-030` | [Identificación de los datos de práctica](REGLAS_NEGOCIO.md#identificación-de-los-datos-de-práctica) |
| `RN-031` | [Relación entre una solicitud y una emergencia](REGLAS_NEGOCIO.md#relación-entre-una-solicitud-y-una-emergencia) |
| `RN-032` | [Control de los simulacros](REGLAS_NEGOCIO.md#control-de-los-simulacros) |
| `RN-033` | [Información mínima de un simulacro localizado](REGLAS_NEGOCIO.md#información-mínima-de-un-simulacro-localizado) |
| `RN-034` | [Selección territorial del simulacro](REGLAS_NEGOCIO.md#selección-territorial-del-simulacro) |
| `RN-035` | [Participantes elegidos expresamente](REGLAS_NEGOCIO.md#participantes-elegidos-expresamente) |
| `RN-036` | [Conservación de los eventos y destinos anteriores](REGLAS_NEGOCIO.md#conservación-de-los-eventos-y-destinos-anteriores) |
| `RN-037` | [Significado del filtro de emergencia](REGLAS_NEGOCIO.md#significado-del-filtro-de-emergencia) |
| `RN-038` | [Coherencia de listas, detalles y reportes](REGLAS_NEGOCIO.md#coherencia-de-listas-detalles-y-reportes) |
| `RN-039` | [Decisiones permitidas durante el cierre](REGLAS_NEGOCIO.md#decisiones-permitidas-durante-el-cierre) |
| `RN-040` | [Elección explícita cuando hay varios eventos](REGLAS_NEGOCIO.md#elección-explícita-cuando-hay-varios-eventos) |
| `RN-041` | [Contenido de una necesidad](REGLAS_NEGOCIO.md#contenido-de-una-necesidad) |
| `RN-042` | [Personas afectadas y población comunitaria](REGLAS_NEGOCIO.md#personas-afectadas-y-población-comunitaria) |
| `RN-043` | [Confirmación del lugar de entrega](REGLAS_NEGOCIO.md#confirmación-del-lugar-de-entrega) |
| `RN-044` | [Advertencia por una necesidad posiblemente repetida](REGLAS_NEGOCIO.md#advertencia-por-una-necesidad-posiblemente-repetida) |
| `RN-045` | [Corrección de una solicitud existente](REGLAS_NEGOCIO.md#corrección-de-una-solicitud-existente) |
| `RN-046` | [Estado de atención de una solicitud](REGLAS_NEGOCIO.md#estado-de-atención-de-una-solicitud) |
| `RN-047` | [Evaluación orientativa del riesgo](REGLAS_NEGOCIO.md#evaluación-orientativa-del-riesgo) |
| `RN-048` | [Orden orientativo de atención](REGLAS_NEGOCIO.md#orden-orientativo-de-atención) |
| `RN-049` | [Alcance de una recomendación automática](REGLAS_NEGOCIO.md#alcance-de-una-recomendación-automática) |
| `RN-050` | [Cambios en una recomendación pendiente](REGLAS_NEGOCIO.md#cambios-en-una-recomendación-pendiente) |
| `RN-051` | [Vencimiento de las recomendaciones](REGLAS_NEGOCIO.md#vencimiento-de-las-recomendaciones) |
| `RN-052` | [Aceptación de cantidades recomendadas](REGLAS_NEGOCIO.md#aceptación-de-cantidades-recomendadas) |
| `RN-053` | [Efecto de rechazar una recomendación](REGLAS_NEGOCIO.md#efecto-de-rechazar-una-recomendación) |
| `RN-054` | [Reconsideración de una recomendación](REGLAS_NEGOCIO.md#reconsideración-de-una-recomendación) |
| `RN-055` | [Elección de una necesidad por la ONG](REGLAS_NEGOCIO.md#elección-de-una-necesidad-por-la-ong) |
| `RN-056` | [Efecto de confirmar un aporte](REGLAS_NEGOCIO.md#efecto-de-confirmar-un-aporte) |
| `RN-057` | [Existencias físicas, reservadas y disponibles](REGLAS_NEGOCIO.md#existencias-físicas-reservadas-y-disponibles) |
| `RN-058` | [Selección de lotes al reservar](REGLAS_NEGOCIO.md#selección-de-lotes-al-reservar) |
| `RN-059` | [Ingreso de productos al inventario](REGLAS_NEGOCIO.md#ingreso-de-productos-al-inventario) |
| `RN-060` | [Ajuste de las cantidades de un lote](REGLAS_NEGOCIO.md#ajuste-de-las-cantidades-de-un-lote) |
| `RN-061` | [Tope de aporte de una ONG](REGLAS_NEGOCIO.md#tope-de-aporte-de-una-ong) |
| `RN-062` | [Condición y vencimiento de un lote](REGLAS_NEGOCIO.md#condición-y-vencimiento-de-un-lote) |
| `RN-063` | [Recuento físico menor que lo reservado](REGLAS_NEGOCIO.md#recuento-físico-menor-que-lo-reservado) |
| `RN-064` | [Liberación de un aporte antes del retiro](REGLAS_NEGOCIO.md#liberación-de-un-aporte-antes-del-retiro) |
| `RN-065` | [Sustitución de lotes reservados](REGLAS_NEGOCIO.md#sustitución-de-lotes-reservados) |
| `RN-066` | [Confirmación de la preparación](REGLAS_NEGOCIO.md#confirmación-de-la-preparación) |
| `RN-067` | [Aceptación de una carga disponible](REGLAS_NEGOCIO.md#aceptación-de-una-carga-disponible) |
| `RN-068` | [Asignaciones de brigada de versiones anteriores](REGLAS_NEGOCIO.md#asignaciones-de-brigada-de-versiones-anteriores) |
| `RN-069` | [Diferencia entre aceptar y retirar](REGLAS_NEGOCIO.md#diferencia-entre-aceptar-y-retirar) |
| `RN-070` | [Comprobación de acceso antes de salir](REGLAS_NEGOCIO.md#comprobación-de-acceso-antes-de-salir) |
| `RN-071` | [Condiciones para retirar productos](REGLAS_NEGOCIO.md#condiciones-para-retirar-productos) |
| `RN-072` | [Retiro completo o parcial](REGLAS_NEGOCIO.md#retiro-completo-o-parcial) |
| `RN-073` | [Retiro sin productos](REGLAS_NEGOCIO.md#retiro-sin-productos) |
| `RN-074` | [Historia conservada al retirar](REGLAS_NEGOCIO.md#historia-conservada-al-retirar) |
| `RN-075` | [Registro de una incidencia de traslado](REGLAS_NEGOCIO.md#registro-de-una-incidencia-de-traslado) |
| `RN-076` | [Reanudación de un traslado interrumpido](REGLAS_NEGOCIO.md#reanudación-de-un-traslado-interrumpido) |
| `RN-077` | [Oferta de transferencia de custodia](REGLAS_NEGOCIO.md#oferta-de-transferencia-de-custodia) |
| `RN-078` | [Aceptación de la transferencia por otra brigada](REGLAS_NEGOCIO.md#aceptación-de-la-transferencia-por-otra-brigada) |
| `RN-079` | [Registro de la llegada](REGLAS_NEGOCIO.md#registro-de-la-llegada) |
| `RN-080` | [Cálculo de la carga bajo custodia](REGLAS_NEGOCIO.md#cálculo-de-la-carga-bajo-custodia) |
| `RN-081` | [Solicitud de devolución de carga](REGLAS_NEGOCIO.md#solicitud-de-devolución-de-carga) |
| `RN-082` | [Aceptación y cuarentena de una devolución](REGLAS_NEGOCIO.md#aceptación-y-cuarentena-de-una-devolución) |
| `RN-083` | [Conciliación de una pérdida](REGLAS_NEGOCIO.md#conciliación-de-una-pérdida) |
| `RN-084` | [Devolución de bienes ya recibidos por la comunidad](REGLAS_NEGOCIO.md#devolución-de-bienes-ya-recibidos-por-la-comunidad) |
| `RN-085` | [Persona que confirma una recepción](REGLAS_NEGOCIO.md#persona-que-confirma-una-recepción) |
| `RN-086` | [Clasificación de los productos recibidos](REGLAS_NEGOCIO.md#clasificación-de-los-productos-recibidos) |
| `RN-087` | [Conteo parcial y recepción final](REGLAS_NEGOCIO.md#conteo-parcial-y-recepción-final) |
| `RN-088` | [Conservación de los conteos y de la recepción final](REGLAS_NEGOCIO.md#conservación-de-los-conteos-y-de-la-recepción-final) |
| `RN-089` | [Adjuntos de una recepción](REGLAS_NEGOCIO.md#adjuntos-de-una-recepción) |
| `RN-090` | [Necesidad pendiente y cantidad sin aporte](REGLAS_NEGOCIO.md#necesidad-pendiente-y-cantidad-sin-aporte) |
| `RN-091` | [Reposición vinculada a una diferencia](REGLAS_NEGOCIO.md#reposición-vinculada-a-una-diferencia) |
| `RN-092` | [Prevención del doble descuento de una misma unidad](REGLAS_NEGOCIO.md#prevención-del-doble-descuento-de-una-misma-unidad) |
| `RN-093` | [Pasar un evento a cierre](REGLAS_NEGOCIO.md#pasar-un-evento-a-cierre) |
| `RN-094` | [Condiciones para finalizar un ejercicio](REGLAS_NEGOCIO.md#condiciones-para-finalizar-un-ejercicio) |
| `RN-095` | [Contenido del informe final](REGLAS_NEGOCIO.md#contenido-del-informe-final) |
| `RN-096` | [Documentos que se pueden descargar](REGLAS_NEGOCIO.md#documentos-que-se-pueden-descargar) |
| `RN-097` | [Atención mostrada a Defensa Civil](REGLAS_NEGOCIO.md#atención-mostrada-a-defensa-civil) |
| `RN-098` | [Interpretación de las referencias del mapa](REGLAS_NEGOCIO.md#interpretación-de-las-referencias-del-mapa) |
| `RN-099` | [Recuperación de un envío cuya respuesta se perdió](REGLAS_NEGOCIO.md#recuperación-de-un-envío-cuya-respuesta-se-perdió) |
| `RN-100` | [Guardado completo y restauración de datos](REGLAS_NEGOCIO.md#guardado-completo-y-restauración-de-datos) |

### Casos de uso

| Referencia | Apartado explicativo |
|---|---|
| `CU-001` | [Activar la instalación](CASOS_USO.md#activar-la-instalación) |
| `CU-002` | [Crear una cuenta personal](CASOS_USO.md#crear-una-cuenta-personal) |
| `CU-003` | [Ingresar y cerrar la sesión](CASOS_USO.md#ingresar-y-cerrar-la-sesión) |
| `CU-004` | [Solicitar la incorporación de una organización](CASOS_USO.md#solicitar-la-incorporación-de-una-organización) |
| `CU-005` | [Aprobar o rechazar una incorporación](CASOS_USO.md#aprobar-o-rechazar-una-incorporación) |
| `CU-006` | [Invitar a una organización o a Defensa Civil](CASOS_USO.md#invitar-a-una-organización-o-a-defensa-civil) |
| `CU-007` | [Incorporar integrantes y gestionar sus permisos](CASOS_USO.md#incorporar-integrantes-y-gestionar-sus-permisos) |
| `CU-008` | [Cambiar al representante o responsable](CASOS_USO.md#cambiar-al-representante-o-responsable) |
| `CU-009` | [Suspender, reactivar o dar de baja una cuenta](CASOS_USO.md#suspender-reactivar-o-dar-de-baja-una-cuenta) |
| `CU-010` | [Cambiar de organización de trabajo](CASOS_USO.md#cambiar-de-organización-de-trabajo) |
| `CU-011` | [Consultar y editar la comunidad](CASOS_USO.md#consultar-y-editar-la-comunidad) |
| `CU-012` | [Registrar o actualizar un punto de ayuda](CASOS_USO.md#registrar-o-actualizar-un-punto-de-ayuda) |
| `CU-013` | [Consultar y editar la ONG o la Brigada](CASOS_USO.md#consultar-y-editar-la-ong-o-la-brigada) |
| `CU-014` | [Gestionar un almacén de la ONG](CASOS_USO.md#gestionar-un-almacén-de-la-ong) |
| `CU-015` | [Crear un simulacro localizado](CASOS_USO.md#crear-un-simulacro-localizado) |
| `CU-016` | [Corregir los datos de un simulacro](CASOS_USO.md#corregir-los-datos-de-un-simulacro) |
| `CU-017` | [Consultar un evento o solicitudes independientes](CASOS_USO.md#consultar-un-evento-o-solicitudes-independientes) |
| `CU-018` | [Presentar una solicitud de ayuda](CASOS_USO.md#presentar-una-solicitud-de-ayuda) |
| `CU-019` | [Corregir una necesidad registrada](CASOS_USO.md#corregir-una-necesidad-registrada) |
| `CU-020` | [Interpretar prioridad y cantidades de atención](CASOS_USO.md#interpretar-prioridad-y-cantidades-de-atención) |
| `CU-021` | [Elegir una necesidad y confirmar un aporte propio](CASOS_USO.md#elegir-una-necesidad-y-confirmar-un-aporte-propio) |
| `CU-022` | [Decidir sobre una recomendación de aporte](CASOS_USO.md#decidir-sobre-una-recomendación-de-aporte) |
| `CU-023` | [Retomar una recomendación anterior](CASOS_USO.md#retomar-una-recomendación-anterior) |
| `CU-024` | [Registrar un ingreso al inventario](CASOS_USO.md#registrar-un-ingreso-al-inventario) |
| `CU-025` | [Ajustar las existencias de un lote](CASOS_USO.md#ajustar-las-existencias-de-un-lote) |
| `CU-026` | [Revisar un lote y resolver una reserva inutilizable](CASOS_USO.md#revisar-un-lote-y-resolver-una-reserva-inutilizable) |
| `CU-027` | [Confirmar la preparación de la ayuda](CASOS_USO.md#confirmar-la-preparación-de-la-ayuda) |
| `CU-028` | [Asumir una carga disponible](CASOS_USO.md#asumir-una-carga-disponible) |
| `CU-029` | [Comprobar la disponibilidad del acceso](CASOS_USO.md#comprobar-la-disponibilidad-del-acceso) |
| `CU-030` | [Registrar el retiro de productos](CASOS_USO.md#registrar-el-retiro-de-productos) |
| `CU-031` | [Informar una incidencia y reanudar el traslado](CASOS_USO.md#informar-una-incidencia-y-reanudar-el-traslado) |
| `CU-032` | [Transferir la custodia a otra brigada](CASOS_USO.md#transferir-la-custodia-a-otra-brigada) |
| `CU-033` | [Registrar la llegada al destino](CASOS_USO.md#registrar-la-llegada-al-destino) |
| `CU-034` | [Registrar conteos y confirmar la recepción](CASOS_USO.md#registrar-conteos-y-confirmar-la-recepción) |
| `CU-035` | [Autorizar una reposición](CASOS_USO.md#autorizar-una-reposición) |
| `CU-036` | [Devolver productos que conserva la brigada](CASOS_USO.md#devolver-productos-que-conserva-la-brigada) |
| `CU-037` | [Conciliar una pérdida de carga](CASOS_USO.md#conciliar-una-pérdida-de-carga) |
| `CU-038` | [Consultar la atención por comunidad](CASOS_USO.md#consultar-la-atención-por-comunidad) |
| `CU-039` | [Descargar documentos de una entrega o reporte](CASOS_USO.md#descargar-documentos-de-una-entrega-o-reporte) |
| `CU-040` | [Cerrar y finalizar un simulacro](CASOS_USO.md#cerrar-y-finalizar-un-simulacro) |
| `CU-041` | [Recuperar un envío sin respuesta concluyente](CASOS_USO.md#recuperar-un-envío-sin-respuesta-concluyente) |
| `CU-042` | [Respaldar y restaurar la información](CASOS_USO.md#respaldar-y-restaurar-la-información) |
| `CU-043` | [Cambiar el tope de aporte de un producto](CASOS_USO.md#cambiar-el-tope-de-aporte-de-un-producto) |

### Requisitos funcionales

| Referencia | Apartado explicativo |
|---|---|
| `RF-F1-001` | [Activación inicial del administrador](REQUISITOS.md#activación-inicial-del-administrador) |
| `RF-F1-002` | [Registro de cuentas personales](REQUISITOS.md#registro-de-cuentas-personales) |
| `RF-F1-003` | [Inicio, cierre y revocación de sesiones](REQUISITOS.md#inicio-cierre-y-revocación-de-sesiones) |
| `RF-F1-004` | [Solicitud de incorporación de organizaciones](REQUISITOS.md#solicitud-de-incorporación-de-organizaciones) |
| `RF-F1-005` | [Decisión administrativa de incorporación](REQUISITOS.md#decisión-administrativa-de-incorporación) |
| `RF-F1-006` | [Invitaciones dirigidas](REQUISITOS.md#invitaciones-dirigidas) |
| `RF-F1-007` | [Gestión de integrantes y permisos](REQUISITOS.md#gestión-de-integrantes-y-permisos) |
| `RF-F1-008` | [Cambio de representante o responsable](REQUISITOS.md#cambio-de-representante-o-responsable) |
| `RF-F1-009` | [Estado de las cuentas y acceso de supervisión](REQUISITOS.md#estado-de-las-cuentas-y-acceso-de-supervisión) |
| `RF-F1-010` | [Selección de organización de trabajo](REQUISITOS.md#selección-de-organización-de-trabajo) |
| `RF-F1-011` | [Datos y ubicación de la comunidad](REQUISITOS.md#datos-y-ubicación-de-la-comunidad) |
| `RF-F1-012` | [Puntos de ayuda comunales](REQUISITOS.md#puntos-de-ayuda-comunales) |
| `RF-F1-013` | [Perfil de la ONG y de la Brigada](REQUISITOS.md#perfil-de-la-ong-y-de-la-brigada) |
| `RF-F1-014` | [Almacenes de la ONG](REQUISITOS.md#almacenes-de-la-ong) |
| `RF-F1-015` | [Creación de simulacros localizados](REQUISITOS.md#creación-de-simulacros-localizados) |
| `RF-F1-016` | [Corrección de simulacros](REQUISITOS.md#corrección-de-simulacros) |
| `RF-F1-017` | [Consulta de varias emergencias y solicitudes independientes](REQUISITOS.md#consulta-de-varias-emergencias-y-solicitudes-independientes) |
| `RF-F1-018` | [Presentación de solicitudes de ayuda](REQUISITOS.md#presentación-de-solicitudes-de-ayuda) |
| `RF-F1-019` | [Advertencia de posible necesidad duplicada](REQUISITOS.md#advertencia-de-posible-necesidad-duplicada) |
| `RF-F1-020` | [Corrección de necesidades](REQUISITOS.md#corrección-de-necesidades) |
| `RF-F1-021` | [Consulta de saldos y explicación de prioridad](REQUISITOS.md#consulta-de-saldos-y-explicación-de-prioridad) |
| `RF-F1-022` | [Elección directa de apoyo por la ONG](REQUISITOS.md#elección-directa-de-apoyo-por-la-ong) |
| `RF-F1-023` | [Recomendaciones de aporte sin reserva](REQUISITOS.md#recomendaciones-de-aporte-sin-reserva) |
| `RF-F1-024` | [Decisión sobre una recomendación](REQUISITOS.md#decisión-sobre-una-recomendación) |
| `RF-F1-025` | [Reconsideración de recomendaciones anteriores](REQUISITOS.md#reconsideración-de-recomendaciones-anteriores) |
| `RF-F1-026` | [Ingresos por producto, lote y almacén](REQUISITOS.md#ingresos-por-producto-lote-y-almacén) |
| `RF-F1-027` | [Ajuste de las existencias de un lote](REQUISITOS.md#ajuste-de-las-existencias-de-un-lote) |
| `RF-F1-028` | [Revisión de lotes y resolución de reservas](REQUISITOS.md#revisión-de-lotes-y-resolución-de-reservas) |
| `RF-F1-029` | [Reserva de lotes por orden de vencimiento](REQUISITOS.md#reserva-de-lotes-por-orden-de-vencimiento) |
| `RF-F1-030` | [Confirmación de preparación](REQUISITOS.md#confirmación-de-preparación) |
| `RF-F1-031` | [Aceptación exclusiva de la carga por Brigada](REQUISITOS.md#aceptación-exclusiva-de-la-carga-por-brigada) |
| `RF-F1-032` | [Bloqueo de la asignación directa por ONG](REQUISITOS.md#bloqueo-de-la-asignación-directa-por-ong) |
| `RF-F1-033` | [Registro de la comprobación de acceso](REQUISITOS.md#registro-de-la-comprobación-de-acceso) |
| `RF-F1-034` | [Retiro de cantidades reales](REQUISITOS.md#retiro-de-cantidades-reales) |
| `RF-F1-035` | [Conservación del recorrido y carga del retiro](REQUISITOS.md#conservación-del-recorrido-y-carga-del-retiro) |
| `RF-F1-036` | [Incidencias y reanudación](REQUISITOS.md#incidencias-y-reanudación) |
| `RF-F1-037` | [Transferencia de custodia aceptada](REQUISITOS.md#transferencia-de-custodia-aceptada) |
| `RF-F1-038` | [Llegada separada de recepción](REQUISITOS.md#llegada-separada-de-recepción) |
| `RF-F1-039` | [Conteos acumulativos y recepción final](REQUISITOS.md#conteos-acumulativos-y-recepción-final) |
| `RF-F1-040` | [Evidencia de recepción](REQUISITOS.md#evidencia-de-recepción) |
| `RF-F1-041` | [Reposición de diferencias de una recepción](REQUISITOS.md#reposición-de-diferencias-de-una-recepción) |
| `RF-F1-042` | [Devolución de carga a la ONG](REQUISITOS.md#devolución-de-carga-a-la-ong) |
| `RF-F1-043` | [Conciliación de pérdidas](REQUISITOS.md#conciliación-de-pérdidas) |
| `RF-F1-044` | [Supervisión de la atención](REQUISITOS.md#supervisión-de-la-atención) |
| `RF-F1-045` | [Exportación de documentos y rutas](REQUISITOS.md#exportación-de-documentos-y-rutas) |
| `RF-F1-046` | [Cierre de nuevas solicitudes y aportes por evento](REQUISITOS.md#cierre-de-nuevas-solicitudes-y-aportes-por-evento) |
| `RF-F1-047` | [Finalización después de resolver compromisos físicos](REQUISITOS.md#finalización-después-de-resolver-compromisos-físicos) |
| `RF-F1-048` | [Informe final conservado](REQUISITOS.md#informe-final-conservado) |
| `RF-F1-049` | [Recuperación de decisiones sin respuesta](REQUISITOS.md#recuperación-de-decisiones-sin-respuesta) |
| `RF-F1-050` | [Respaldo y restauración comprobables](REQUISITOS.md#respaldo-y-restauración-comprobables) |
| `RF-F1-051` | [Modificación del tope de aporte](REQUISITOS.md#modificación-del-tope-de-aporte) |

### Requisitos no funcionales

| Referencia | Apartado explicativo |
|---|---|
| `RNF-F1-001` | [Autorización comprobada en el servidor](REQUISITOS.md#autorización-comprobada-en-el-servidor) |
| `RNF-F1-002` | [Protección de credenciales y sesiones](REQUISITOS.md#protección-de-credenciales-y-sesiones) |
| `RNF-F1-003` | [Protección del origen y transporte](REQUISITOS.md#protección-del-origen-y-transporte) |
| `RNF-F1-004` | [Límites de entradas e intentos](REQUISITOS.md#límites-de-entradas-e-intentos) |
| `RNF-F1-005` | [Integridad de los cambios de negocio](REQUISITOS.md#integridad-de-los-cambios-de-negocio) |
| `RNF-F1-006` | [Reintentos sin duplicar movimientos](REQUISITOS.md#reintentos-sin-duplicar-movimientos) |
| `RNF-F1-007` | [Historia atribuible y conservada](REQUISITOS.md#historia-atribuible-y-conservada) |
| `RNF-F1-008` | [Recuperación mediante copias comprobadas](REQUISITOS.md#recuperación-mediante-copias-comprobadas) |
| `RNF-F1-009` | [Consultas sin efectos de negocio](REQUISITOS.md#consultas-sin-efectos-de-negocio) |
| `RNF-F1-010` | [Entrega de datos limitada a cada pantalla](REQUISITOS.md#entrega-de-datos-limitada-a-cada-pantalla) |
| `RNF-F1-011` | [Caché y compresión acotadas](REQUISITOS.md#caché-y-compresión-acotadas) |
| `RNF-F1-012` | [Rendimiento medido con un escenario definido](REQUISITOS.md#rendimiento-medido-con-un-escenario-definido) |
| `RNF-F1-013` | [Actualización visible y coherente](REQUISITOS.md#actualización-visible-y-coherente) |
| `RNF-F1-014` | [Conservación de borradores y envíos inciertos](REQUISITOS.md#conservación-de-borradores-y-envíos-inciertos) |
| `RNF-F1-015` | [Uso en pantallas de escritorio y móviles](REQUISITOS.md#uso-en-pantallas-de-escritorio-y-móviles) |
| `RNF-F1-016` | [Navegación accesible por teclado](REQUISITOS.md#navegación-accesible-por-teclado) |
| `RNF-F1-017` | [Legibilidad y coherencia visual](REQUISITOS.md#legibilidad-y-coherencia-visual) |
| `RNF-F1-018` | [Privacidad de datos y ubicaciones](REQUISITOS.md#privacidad-de-datos-y-ubicaciones) |
| `RNF-F1-019` | [Procedencia y significado de la geografía](REQUISITOS.md#procedencia-y-significado-de-la-geografía) |
| `RNF-F1-020` | [Fidelidad de documentos y exportaciones](REQUISITOS.md#fidelidad-de-documentos-y-exportaciones) |
| `RNF-F1-021` | [Entorno técnico compatible](REQUISITOS.md#entorno-técnico-compatible) |
| `RNF-F1-022` | [Separación entre práctica e instalación de trabajo](REQUISITOS.md#separación-entre-práctica-e-instalación-de-trabajo) |
| `RNF-F1-023` | [Documentación verificable y comprensible](REQUISITOS.md#documentación-verificable-y-comprensible) |
| `RNF-F1-024` | [Continuidad ante desconexión](REQUISITOS.md#continuidad-ante-desconexión) |

### Módulos y pruebas relacionados

Las referencias siguientes agrupan implementación y pruebas por responsabilidad. El registro estructurado se conserva en [trazabilidad.json](trazabilidad.json). Una prueba relacionada con un módulo no demuestra por sí sola todos los casos descritos.

#### Identidad y sesión

Implementación: [identity-access.mjs](../../server/identity-access.mjs), [auth.mjs](../../server/auth.mjs), [communities.mjs](../../server/communities.mjs), [index.mjs](../../server/index.mjs).

Pruebas: [identity-access.test.mjs](../../tests/identity-access.test.mjs), [identity-http.test.mjs](../../tests/identity-http.test.mjs), [operation.test.mjs](../../tests/operation.test.mjs).

#### Comunidad y equipo

Implementación: [communities.mjs](../../server/communities.mjs), [community-access.mjs](../../server/community-access.mjs), [administrative-territory.mjs](../../server/administrative-territory.mjs).

Pruebas: [community-access.test.mjs](../../tests/community-access.test.mjs), [community-http.test.mjs](../../tests/community-http.test.mjs), [community-home.test.mjs](../../tests/community-home.test.mjs), [map-location.test.mjs](../../tests/map-location.test.mjs).

#### ONG y almacenes

Implementación: [ngos.mjs](../../server/ngos.mjs), [ngo-access.mjs](../../server/ngo-access.mjs).

Pruebas: [ngo-access.test.mjs](../../tests/ngo-access.test.mjs), [ngo-http.test.mjs](../../tests/ngo-http.test.mjs), [organization-profile.test.mjs](../../tests/organization-profile.test.mjs), [ngo-ux.test.mjs](../../tests/ngo-ux.test.mjs).

#### Brigadas y supervisión

Implementación: [responders.mjs](../../server/responders.mjs), [responder-access.mjs](../../server/responder-access.mjs).

Pruebas: [responder-access.test.mjs](../../tests/responder-access.test.mjs), [responder-http.test.mjs](../../tests/responder-http.test.mjs), [organization-profile.test.mjs](../../tests/organization-profile.test.mjs).

#### Simulacros localizados

Implementación: [emergency-access.mjs](../../server/emergency-access.mjs), [emergency-operations.mjs](../../server/emergency-operations.mjs), [localized-exercise.mjs](../../server/localized-exercise.mjs), [emergencies.mjs](../../server/emergencies.mjs).

Pruebas: [f1-corrections.test.mjs](../../tests/f1-corrections.test.mjs), [localized-exercise.test.mjs](../../tests/localized-exercise.test.mjs), [emergency-management.test.mjs](../../tests/emergency-management.test.mjs), [emergency-http.test.mjs](../../tests/emergency-http.test.mjs), [practical-case.test.mjs](../../tests/practical-case.test.mjs).

#### Solicitudes y reposición

Implementación: [requests.mjs](../../server/requests.mjs), [domain-core.mjs](../../server/domain-core.mjs), [model.mjs](../../server/model.mjs), [assessments.mjs](../../server/assessments.mjs), [communities.mjs](../../server/communities.mjs).

Pruebas: [request-entry.test.mjs](../../tests/request-entry.test.mjs), [request-progress.test.mjs](../../tests/request-progress.test.mjs), [community-receipts.test.mjs](../../tests/community-receipts.test.mjs), [assessments.test.mjs](../../tests/assessments.test.mjs), [input-validation.test.mjs](../../tests/input-validation.test.mjs).

#### Recomendaciones

Implementación: [matching.mjs](../../server/matching.mjs), [model.mjs](../../server/model.mjs), [proposal-recovery.mjs](../../server/proposal-recovery.mjs), [maintenance.mjs](../../server/maintenance.mjs).

Pruebas: [domain.test.mjs](../../tests/domain.test.mjs), [stabilization.test.mjs](../../tests/stabilization.test.mjs), [recovery-stage1.test.mjs](../../tests/recovery-stage1.test.mjs).

#### Inventario

Implementación: [inventory.mjs](../../server/inventory.mjs), [domain-core.mjs](../../server/domain-core.mjs), [model.mjs](../../server/model.mjs).

Pruebas: [domain.test.mjs](../../tests/domain.test.mjs), [donation-stock.test.mjs](../../tests/donation-stock.test.mjs), [database.test.mjs](../../tests/database.test.mjs), [stabilization.test.mjs](../../tests/stabilization.test.mjs).

#### Elección, preparación y aceptación

Implementación: [actor-choice.mjs](../../server/actor-choice.mjs), [model.mjs](../../server/model.mjs), [ngo-access.mjs](../../server/ngo-access.mjs), [responder-access.mjs](../../server/responder-access.mjs).

Pruebas: [actor-choice.test.mjs](../../tests/actor-choice.test.mjs), [ngo-presentation.test.mjs](../../tests/ngo-presentation.test.mjs).

#### Traslado, recepción y custodia

Implementación: [transport.mjs](../../server/transport.mjs), [domain-core.mjs](../../server/domain-core.mjs), [requests.mjs](../../server/requests.mjs).

Pruebas: [stabilization.test.mjs](../../tests/stabilization.test.mjs), [community-receipts.test.mjs](../../tests/community-receipts.test.mjs), [receipt-input.test.mjs](../../tests/receipt-input.test.mjs), [request-progress.test.mjs](../../tests/request-progress.test.mjs), [actor-choice.test.mjs](../../tests/actor-choice.test.mjs).

#### Comandos retirados

Implementación: [model.mjs](../../server/model.mjs), [transport.mjs](../../server/transport.mjs), [emergency-operations.mjs](../../server/emergency-operations.mjs), [emergency-access.mjs](../../server/emergency-access.mjs).

Pruebas: [f1-corrections.test.mjs](../../tests/f1-corrections.test.mjs), [actor-choice.test.mjs](../../tests/actor-choice.test.mjs).

#### Lecturas, mapas, documentos e interfaces

Implementación: [workspace.mjs](../../server/workspace.mjs), [query-scope.mjs](../../server/query-scope.mjs), [presentation.mjs](../../server/presentation.mjs), [documents.mjs](../../server/documents.mjs), [report-documents.mjs](../../server/report-documents.mjs), [geography.mjs](../../server/geography.mjs), [territory.mjs](../../server/territory.mjs), [index.mjs](../../server/index.mjs).

Pruebas: [workspace.test.mjs](../../tests/workspace.test.mjs), [read-cache.test.mjs](../../tests/read-cache.test.mjs), [presentation.test.mjs](../../tests/presentation.test.mjs), [ux-coherence.test.mjs](../../tests/ux-coherence.test.mjs), [map-location.test.mjs](../../tests/map-location.test.mjs), [defensa-overview.test.mjs](../../tests/defensa-overview.test.mjs), [defensa-reports.test.mjs](../../tests/defensa-reports.test.mjs), [emergency-filter.test.mjs](../../tests/emergency-filter.test.mjs), [documents-reconciliation.test.mjs](../../tests/documents-reconciliation.test.mjs), [f1-documents.test.mjs](../../tests/f1-documents.test.mjs).

#### Persistencia, recuperación y continuidad

Implementación: [database.mjs](../../server/database.mjs), [recovery.mjs](../../server/recovery.mjs), [maintenance.mjs](../../server/maintenance.mjs), [auth.mjs](../../server/auth.mjs), [index.mjs](../../server/index.mjs).

Pruebas: [database.test.mjs](../../tests/database.test.mjs), [recovery-stage1.test.mjs](../../tests/recovery-stage1.test.mjs), [operation.test.mjs](../../tests/operation.test.mjs), [http.test.mjs](../../tests/http.test.mjs), [deployment.test.mjs](../../tests/deployment.test.mjs), [reset-operation.test.mjs](../../tests/reset-operation.test.mjs).

## Correspondencia del alcance del plan

Esta tabla conserva los identificadores del plan anterior para que una revisión no pierda capacidades previstas. F1 a F10 designan las fases primera a décima del [plan de desarrollo](../PLAN_PILOTO.md). Los códigos C identifican sus criterios de aceptación anteriores; su significado se desarrolla en el texto de cada fase.

| ID | Capacidad | Fase y aceptación |
|---|---|---|
| R01 | Organizaciones, cuentas, permisos y delegación | F2 C2.1/C2.3 |
| R02 | Separación administrativa y operativa; DC en consulta | F1 C1.1; cualquier ampliación futura requiere decisión explícita |
| R03 | Bomberos, policía, rescate | F2/F5 C2.1/C5.1 |
| R04 | Multipeligro y solicitudes sin evento | F1 C1.1/C1.3 |
| R05 | Eventos y zonas superpuestos | F1/F6 C1.1/C6.1 |
| R06 | Procedencia y contradicción | F2–4 C2.2/C3.2/C4.2 |
| R07 | IGP/CENSIS, USGS y productos | F3 C3.1 por fuente |
| R08 | GDACS | F3 C3.1/C3.2 |
| R09 | SENAMHI | F3 C3.1/C3.2 |
| R10 | SIGRID y GEOCATMIN | F3 C3.1 por fuente |
| R11 | INEI y DEM | F3 C3.3 |
| R12 | MTC/SUTRAN–Provías | F3/F7 C3.1/C7.3 |
| R13 | FIRMS | F4 C4.1–3 |
| R14 | GFM | F4 C4.1–3 |
| R15 | GloFAS | F4 C4.1–3 |
| R16 | CEMS Rapid Mapping | F4 C4.1–3 |
| R17 | Mapas, peligro, afectación y atención distintos | F3–4 C3.3/C4.2 |
| R18 | Avisos dirigidos/canal externo | F5 C5.1 |
| R19 | Reconocimiento, vigencia y escalamiento | F5 C5.2/C5.3 |
| R20 | Daños/población/necesidades progresivas | F6 C6.1 |
| R21 | Prioridad explicable y revisable | F6 C6.1 |
| R22 | Catálogo, unidades, almacenes, lotes, FEFO | F6 C6.2 |
| R23 | Aportes/reservas entre eventos y ONG | F6 C6.3 |
| R24 | Transporte, operadores, capacidad/disponibilidad | F7 C7.1 |
| R25 | Destinos nuevos, restricciones, alternativas | F7 C7.2/C7.3 |
| R26 | Falta de acceso terrestre | F7 C7.3 |
| R27 | Autorización, retiro y llegada | F8 C8.1 |
| R28 | Recepción parcial/diferencia/reposición | F8 C8.2 |
| R29 | Custodia, transferencia y devoluciones | F8 C8.3 |
| R30 | Cierre independiente e informes congelados | F8 C8.4 |
| R31 | Desconexión y sincronización | F9 C9.1 |
| R32 | UX/móvil/foco/accesibilidad | Todas; F9 C9.2 |
| R33 | Seguridad/rendimiento/disponibilidad/recuperación | Todas; F9 C9.3 |
| R34 | Analítica/mejora verificable | F10 C10.1/C10.3 |
| R35 | CAP/HXL/correspondencia institucional | F5/F6/F10 C5.3/C6.2/C10.1 |
| R36 | Ejercicio básico y simulacro integral de campo | F1 C1.2/C1.3; evaluación integral F10 C10.2–4 |

Sahana/RITA son referencias o posibles contrapartes; no se presuponen APIs ni acuerdos. GraphHopper es alternativa, OR-Tools/modelos predictivos opciones condicionadas a necesidad y datos demostrados. GPS continuo, donaciones abiertas y procesamiento satelital propio no son sustitutos de capacidades pendientes del piloto ni se anuncian como implementados.
