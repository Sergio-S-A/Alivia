# Funcionamiento de Alivía

Alivía es una aplicación para registrar necesidades de ayuda humanitaria y seguir su atención. Permite saber qué pidió una comunidad, qué productos comprometió una organización, qué brigada asumió el traslado y qué recibió finalmente la comunidad.

El propósito de este documento es explicar ese funcionamiento a una persona que no conoce el proyecto. Primero presenta a los participantes y el recorrido de la ayuda. Después explica las cantidades, las incidencias y los límites de la aplicación. Las reglas detalladas, los procedimientos y los requisitos se desarrollan en los documentos enlazados al final.

## Quién participa y qué puede decidir

### La comunidad solicita y verifica la recepción

La comunidad comunica las necesidades del grupo que representa. Su representante registra sus datos y lugares de entrega, incorpora integrantes y confirma lo que se recibe. Puede permitir que otros integrantes preparen solicitudes o gestionen lugares y equipo. La confirmación de una recepción y la autorización de su reposición siguen a cargo del representante.

Una comunidad puede tener varios **puntos de ayuda**. Son lugares registrados con una función: acopio, recepción o distribución. Por ejemplo, un punto de recepción puede ser el destino elegido para una solicitud. Registrar ese lugar no crea productos ni existencias.

### La ONG decide su aporte y prepara los productos

Una organización no gubernamental (ONG) consulta necesidades abiertas y decide a cuál apoyar, cuánto aportar y desde qué almacén. Puede usar una recomendación de la aplicación o elegir otra necesidad disponible. La decisión de apoyar corresponde a la ONG.

Un aporte es el compromiso de suministrar productos para una solicitud. Cada almacén tiene existencias organizadas por producto y lote. Un lote reúne unidades de un producto controladas con una referencia, condición y, cuando corresponde, vencimiento. La ONG registra ingresos, revisa condiciones y vencimientos, confirma aportes y prepara los productos para el recojo. También verifica las devoluciones de carga que todavía estaba a cargo de una brigada y registra las pérdidas que deban conciliarse.

### La brigada asume y ejecuta el traslado

En la aplicación, una brigada es un equipo que se compromete a trasladar una carga. Consulta la ayuda preparada, revisa su origen, destino y productos, y decide si puede asumirla. La ONG no elige la brigada por ella.

Una vez aceptada la carga, la brigada comprueba el acceso, registra las cantidades retiradas y comunica la llegada. Si aparece un problema, registra la incidencia y el lugar conocido. Aceptar el traslado, retirar los productos y llegar al destino son tres hechos diferentes.

La brigada declara que puede transportar la carga. La aplicación todavía no dispone de un registro de vehículos y capacidades medidas que compruebe esa declaración.

### Defensa Civil consulta la atención

Defensa Civil consulta el mapa, las necesidades, los aportes, los traslados, las recepciones y los informes disponibles. Puede revisar cuánto falta por atender y descargar reportes.

Este acceso es de consulta. Desde la aplicación no registra ni cierra emergencias, no compromete inventario y no confirma entregas en nombre de una comunidad.

### El administrador gestiona el acceso al sistema

El administrador, llamado **Superadmin** en la pantalla de acceso, revisa las solicitudes de incorporación de organizaciones, gestiona cuentas e interviene cuando debe cambiar una persona responsable. Su función administrativa no le concede las decisiones logísticas de las otras organizaciones.

En un entorno de práctica preparado para ese fin también puede crear y controlar simulacros. Los datos y las operaciones de ese entorno se mantienen separados de la instalación de trabajo.

## De la necesidad a la recepción

### 1. La comunidad presenta una solicitud

La solicitud indica qué ocurre, qué productos se necesitan, sus cantidades y el lugar de entrega. Puede indicar una estimación de personas afectadas o dejarla **Por confirmar**. Esa estimación no se copia automáticamente de la población total de la comunidad.

La comunidad elige si la solicitud pertenece a una emergencia registrada o queda **Sin emergencia asociada**. Confirma el destino antes de enviar. La aplicación conserva quién presentó la solicitud y qué destino se confirmó, aunque después cambien los datos de la comunidad.

### 2. La ONG decide qué atender

La aplicación puede recomendar aportes según las necesidades pendientes, los productos disponibles y las reglas de prioridad. Una recomendación es una alternativa para decidir: todavía no aparta productos.

La ONG revisa la necesidad y su inventario. Puede confirmar un aporte, reducir las cantidades de una recomendación o rechazarla explicando el motivo. También puede elegir directamente una necesidad que no haya recibido como recomendación.

### 3. La confirmación del aporte reserva productos

Cuando la ONG confirma un aporte, la aplicación **reserva** los productos en el almacén seleccionado. Reservar significa apartarlos para esa solicitud, de modo que no se comprometan de nuevo para otra. Los productos siguen físicamente en el almacén.

La confirmación comprueba otra vez el inventario y la necesidad. Si otra organización ya cubrió ese saldo, o las existencias cambiaron mientras se revisaba el formulario, la operación se rechaza y debe revisarse con la información actual.

### 4. La ONG confirma que la ayuda está preparada

Preparar significa declarar que los productos reservados están listos para el recojo. Todavía no han salido del almacén. La preparación no elige una brigada ni sustituye su aceptación.

Si la ONG cambia los lotes después de preparar el aporte, debe revisar y confirmar de nuevo la preparación. La brigada que ya lo había asumido no pierde por ello su compromiso de traslado.

### 5. Una brigada acepta la carga

La brigada revisa lo disponible, comprueba qué debe llevar y declara que puede hacerlo. La primera aceptación válida deja el traslado a cargo de esa brigada; otra no puede asumir simultáneamente la misma carga.

Aceptar todavía no cambia las existencias físicas. Solo deja registrado qué brigada se comprometió a trasladarlas.

### 6. La brigada comprueba el acceso y registra el retiro

Antes de salir, la brigada registra una comprobación del acceso, con su resultado, fuente y ubicación conocida. Un mapa disponible no demuestra por sí solo que el camino sea transitable.

El retiro registra lo que realmente salió del almacén. Puede ser completo o parcial; una diferencia exige motivo. La aplicación descuenta exactamente lo retirado y libera la reserva de lo que no salió. El retiro se registra una sola vez para ese traslado.

Desde ese momento, la carga está bajo **custodia** de la brigada: sus cantidades deben quedar justificadas mediante entrega física, devolución aceptada o pérdida conciliada. Conciliar la carga significa dejar explicado qué ocurrió con cada unidad retirada, sin darla por entregada o devuelta si ese hecho no se registró.

### 7. La brigada registra la llegada

La llegada informa que el traslado alcanzó su destino. La comunidad todavía debe contar y confirmar los productos. Registrar la llegada no satisface automáticamente la solicitud.

### 8. El representante confirma la recepción

El representante distingue productos conformes, dañados, equivocados y faltantes. Puede guardar un conteo parcial y continuarlo después. La recepción final debe explicar todas las cantidades que quedan por conciliar.

Solo los productos **conformes** satisfacen la necesidad. Las cantidades declaradas como dañadas o equivocadas corresponden a una entrega física, pero no cuentan como atención conforme. Un faltante no demuestra que la brigada haya entregado esa unidad y requiere resolver qué ocurrió con ella.

Después de la recepción final se pueden descargar el manifiesto de entrega y el acta de recepción. El manifiesto presenta productos y cantidades del traslado y su recepción; el acta documenta el resultado del conteo y las diferencias declaradas. Si hay diferencias, el representante puede autorizar una reposición vinculada a esa recepción.

## Un ejemplo completo de cantidades

El siguiente ejemplo es didáctico; sus cantidades no describen una entrega real.

Una comunidad solicita **100 frazadas**. Una ONG confirma un aporte de **80**, las prepara y una brigada las retira. La comunidad recibe **75 conformes y 5 dañadas**.

| Momento | Qué significa para la necesidad |
|---|---|
| Solicitud de 100 | La necesidad registrada es de 100 frazadas. |
| Aporte reservado de 80 | Hay 80 comprometidas y 20 todavía sin aporte. Ninguna se considera recibida. |
| Retiro de 80 | Salieron 80 del almacén. La brigada responde por esa carga. |
| Recepción de 75 conformes y 5 dañadas | Se entregaron físicamente 80, pero solo 75 satisfacen la necesidad. Quedan 25 por atender. |
| Reposición autorizada de las 5 dañadas | Se habilita nueva atención para esas 5. Junto con las 20 que no tenían aporte, quedan 25 disponibles para nuevos compromisos. La solicitud original sigue siendo de 100. |

En las consultas, la cantidad que todavía no tiene compromiso se muestra como **Sin asignar**. Esta distinción permite responder dos preguntas: **cuánto falta por recibir conforme** y **cuánto todavía puede comprometer una ONG**. Antes de autorizar la reposición, la primera respuesta era 25 y la segunda, 20. La reposición permite atender las cinco unidades dañadas sin registrar otra vez la misma necesidad.

## Qué ocurre cuando hay un problema

Si el retiro es parcial, se registra lo que salió y se libera lo que quedó en el almacén. Esa parte puede recibir un nuevo aporte. No se registra un segundo recojo dentro del mismo traslado.

Si el camino queda bloqueado o el traslado se interrumpe, se conserva la carga y quién responde por ella. Continuar requiere resolver la comprobación correspondiente y reanudar el traslado. Una pausa no se convierte en entrega ni devuelve productos al almacén.

Si otra brigada debe continuar, la primera ofrece una transferencia de custodia. El cambio de responsable se produce cuando la segunda la acepta. Mientras tanto, la primera sigue a cargo de las unidades.

Si se devuelve carga que sigue bajo custodia de la brigada, la ONG debe confirmar su recepción física. Los productos devueltos quedan registrados en cuarentena: figuran en inventario, pero no se ofrecen para otros aportes hasta su revisión por la ONG. La devolución de bienes que ya recibió la comunidad aún no dispone de un recorrido automatizado completo.

## Cómo se consultan varias emergencias

En Alivía, el registro de una emergencia agrupa las solicitudes relacionadas con un mismo evento. El simulacro utiliza ese mecanismo en un entorno de práctica.

El filtro **Emergencia** permite consultar todas, solo las que están en curso, las solicitudes sin emergencia asociada o un evento concreto. La selección pertenece a la pantalla que se está consultando. Cambiar un filtro no cambia la emergencia de una solicitud ni mueve sus productos a otra.

El inventario se comparte entre las necesidades que atiende la ONG. Por eso la aplicación vuelve a comprobar reservas y cantidades cuando se confirma una decisión, aunque dos solicitudes pertenezcan a emergencias distintas.

## Qué significa cerrar un ejercicio

El administrador puede pasar un simulacro a cierre. Desde entonces no se abren nuevas solicitudes ni aportes para ese ejercicio, pero sus participantes pueden terminar los compromisos ya registrados.

La finalización exige resolver las reservas, la custodia, las transferencias y devoluciones pendientes, y los conteos parciales. Puede quedar necesidad sin cubrir: el informe debe conservarla, no darla por atendida. El informe final conserva la información del momento de cierre y la actividad posterior de otro ejercicio no lo modifica.

Estos controles se ofrecen para simulacros en el entorno de práctica. La incorporación de fuentes y el registro operativo de emergencias reales tienen trabajo pendiente en la planificación.

## Qué informa el mapa y qué sigue pendiente

El mapa permite consultar ubicaciones registradas y referencias geográficas con su procedencia. Un límite distrital describe un territorio administrativo; no delimita por sí solo un área dañada. La inundación histórica conservada en la demostración describe un hecho pasado.

La aplicación todavía no incorpora fuentes oficiales automáticas, observación satelital actual, avisos externos, un registro técnico de vehículos ni cálculo general de rutas para cualquier destino nuevo. También queda pendiente la sincronización completa para trabajar sin conexión. Estas capacidades están descritas en el [plan de desarrollo](PLAN_PILOTO.md).

## Documentación de consulta

- [Reglas de negocio](especificacion/REGLAS_NEGOCIO.md): qué está permitido, qué se impide y por qué.
- [Casos de uso](especificacion/CASOS_USO.md): procedimientos por participante, con condiciones, pasos y alternativas.
- [Requisitos del sistema](especificacion/REQUISITOS.md): funciones y condiciones de calidad que deben comprobarse.
- [Interfaces y recorridos](especificacion/INTERFACES_FLUJOS.md): organización de las pantallas y criterios de presentación.
- [Arquitectura y operación](especificacion/ARQUITECTURA_OPERACION.md): cómo se organiza el software y se conservan sus datos.
- [Estado de validación](CIERRE_F1.md): comprobaciones disponibles y aspectos aún pendientes.

El [anexo técnico](especificacion/ANEXO_TECNICO.md) reúne las referencias al código, los identificadores de seguimiento y los registros de pruebas para quien necesite auditar la implementación.
