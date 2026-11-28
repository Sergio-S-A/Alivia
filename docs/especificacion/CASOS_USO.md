# Casos de uso de Alivía

Cada caso describe un objetivo de una persona u organización: quién interviene, qué necesita antes de empezar, qué pasos realiza y qué resultado debe conservar la aplicación. Los pasos utilizan los nombres de las pantallas de Alivía. Cada acción requiere los permisos del participante que la realiza.

Los procedimientos se apoyan en las [reglas de negocio](REGLAS_NEGOCIO.md). Para comprender el recorrido completo y las cantidades, puede comenzarse por [Funcionamiento de Alivía](../ESPECIFICACION_F1.md).

## Acceso e incorporación

### Activar la instalación

Habilitar la primera cuenta administrativa para empezar a registrar organizaciones.

**Quién participa.** Titular de la cuenta Superadmin.

**Antes de empezar.** La instalación fue inicializada y existe un código privado de activación vigente.

1. Abrir la pantalla de configuración inicial y presentar el código recibido.
2. Indicar el nombre personal del titular y elegir una contraseña válida.
3. Confirmar la activación e ingresar con la cuenta habilitada.

**Alternativas y errores.** Si el código venció, ya se utilizó o la instalación tiene administrador activo, la aplicación no activa otra cuenta mediante ese procedimiento. Debe resolverse la configuración de la instalación.

**Resultado.** Queda habilitada la administración; todavía no se han creado organizaciones, existencias o necesidades.

### Crear una cuenta personal

Identificar a la persona que solicitará participar en una organización.

**Quién participa.** Persona que desea acceder como Comunidad, ONG o Brigada; persona invitada para Defensa Civil.

**Antes de empezar.** El registro está habilitado. Para Defensa Civil existe una invitación dirigida a esa persona.

1. Desde el acceso, elegir Crear cuenta personal y seleccionar el tipo de acceso.
2. Completar nombre, usuario y contraseña; presentar la invitación cuando corresponda.
3. Enviar el registro y revisar el espacio de la cuenta o la aceptación de la invitación.

**Alternativas y errores.** Un usuario reservado o repetido, un tipo restringido o datos inválidos impiden continuar. La persona corrige los campos; si ya tiene cuenta, ingresa con ella en lugar de crear una identidad duplicada.

**Resultado.** Existe una identidad personal. La incorporación a una organización todavía depende de aprobación o invitación válida.

### Ingresar y cerrar la sesión

Acceder al espacio autorizado y terminarlo de forma explícita.

**Quién participa.** Persona con cuenta habilitada.

**Antes de empezar.** La persona conoce su tipo de acceso, usuario y contraseña.

1. Elegir el tipo de acceso y escribir sus credenciales.
2. Ingresar y comprobar que la cabecera identifica a la persona y organización correctas.
3. Al terminar, utilizar Cerrar sesión para terminar la sesión actual.

**Alternativas y errores.** Credenciales incorrectas, suspensión o sesión vencida impiden el acceso. Tras demasiados intentos fallidos se debe esperar el plazo indicado. Reiniciar el servidor también exige iniciar sesión de nuevo.

**Resultado.** Se abre o cierra una sesión; cerrar sesión no elimina las solicitudes ni los movimientos confirmados.

### Solicitar la incorporación de una organización

Registrar una comunidad, ONG o brigada que todavía no participa en el sistema.

**Quién participa.** Persona con cuenta personal del tipo correspondiente.

**Antes de empezar.** No hay otra solicitud de incorporación pendiente equivalente para esa persona.

1. Abrir el registro de la organización y completar sus datos.
2. Si es una comunidad, confirmar territorio, lugar de referencia y ubicación; si es ONG o Brigada, indicar los datos de contacto exigidos.
3. Revisar y enviar la solicitud de incorporación. Consultar después su resultado.

**Alternativas y errores.** Una organización posiblemente duplicada requiere solicitar acceso a su equipo. Si la solicitud es rechazada, se conserva el motivo y la persona puede volver a presentar los datos corregidos. Una autorización previa por invitación puede permitir la incorporación al completar el formulario.

**Resultado.** Queda una solicitud consultable, o una organización admitida por el procedimiento de invitación aplicable.

### Aprobar o rechazar una incorporación

Decidir si una organización puede empezar a trabajar en la aplicación.

**Quién participa.** Administrador.

**Antes de empezar.** Existe una solicitud pendiente y la persona solicitante sigue habilitada.

1. Abrir Usuarios y la sección de comunidades, ONG o brigadas.
2. Consultar la solicitud, su responsable propuesto, los datos y la ubicación disponible.
3. Aprobar la incorporación o rechazarla explicando el motivo.

**Alternativas y errores.** Si otro administrador ya decidió, la aplicación informa del cambio. Una duplicidad o una cuenta solicitante no habilitada impiden aprobar sin resolver el problema.

**Resultado.** La aprobación crea la organización y su responsable; el rechazo conserva su motivo sin crear existencias ni operaciones logísticas.

### Invitar a una organización o a Defensa Civil

Autorizar una incorporación dirigida a una persona concreta.

**Quién participa.** Administrador y persona destinataria.

**Antes de empezar.** El administrador conserva su acceso y conoce el usuario destinatario del tipo elegido.

1. Generar una invitación desde la gestión del tipo de organización o del acceso de Defensa Civil.
2. Compartir el enlace por el canal que utilice la organización; la aplicación genera el enlace, pero no envía un correo automático.
3. La persona abre el enlace, se identifica y acepta. Si se trata de una organización nueva, completa su registro.

**Alternativas y errores.** Un enlace vencido, cancelado, utilizado o dirigido a otra identidad no concede acceso. Si el emisor perdió la autoridad necesaria, se solicita una nueva invitación válida.

**Resultado.** Se incorpora el acceso autorizado o se habilita el registro dirigido de la organización; no se crean aportes ni entregas.

### Incorporar integrantes y gestionar sus permisos

Distribuir tareas dentro del equipo sin entregar atribuciones superiores.

**Quién participa.** Representante o responsable, o integrante con permiso de gestionar equipo.

**Antes de empezar.** La organización está admitida y quien gestiona conserva el permiso correspondiente.

1. Abrir Equipo y generar una invitación con los permisos que esa persona podrá ejercer.
2. El integrante acepta con su identidad. Quien gestiona consulta después su incorporación.
3. Para modificar o retirar acceso, revisar el integrante actual y confirmar el cambio permitido.

**Alternativas y errores.** No se puede modificar el propio acceso ni sustituir al responsable mediante este formulario. La aplicación rechaza permisos fuera de la delegación y protege al último operador de una brigada con trabajo pendiente.

**Resultado.** El integrante conserva los permisos concedidos y sus operaciones quedan atribuidas a su cuenta personal.

### Cambiar al representante o responsable

Mantener una persona responsable sin perder la historia de la organización.

**Quién participa.** Administrador; persona designada cuando el relevo se realiza por invitación.

**Antes de empezar.** La organización conserva responsable y existe un integrante activo elegible o una identidad que puede recibir el relevo dirigido.

1. Consultar la organización y seleccionar el procedimiento de cambio de responsabilidad.
2. Elegir la persona y explicar el motivo; revisar quién dejará la responsabilidad y quién la asumirá.
3. Confirmar el relevo directo o esperar la aceptación de la invitación, según el procedimiento disponible.

**Alternativas y errores.** Una responsabilidad cambiada mientras se revisaba o una persona inactiva impiden el relevo. La invitación anterior no sustituye a un responsable distinto del que contemplaba.

**Resultado.** Queda un único responsable activo. Las operaciones anteriores conservan sus autores y no se suspende automáticamente la cuenta relevada.

### Suspender, reactivar o dar de baja una cuenta

Controlar si una persona puede seguir accediendo al sistema.

**Quién participa.** Administrador.

**Antes de empezar.** La cuenta existe y el administrador revisa su estado actual.

1. En Usuarios, seleccionar a la persona y la acción que corresponde.
2. Indicar motivo y revisar la advertencia con la identidad y los accesos afectados.
3. Confirmar el cambio. Para retirar solo supervisión de Defensa Civil, utilizar la retirada de ese acceso en lugar de una baja global.

**Alternativas y errores.** La aplicación impide actuar sobre la propia cuenta administrativa y exige relevar responsables o conservar operadores de traslados cuando sea necesario. Terminar ese relevo no ejecuta la suspensión por sí solo.

**Resultado.** La cuenta o acceso cambia de estado y sus sesiones se revocan según corresponda; la historia se conserva.

### Cambiar de organización de trabajo

Consultar y actuar con una de las vinculaciones que tiene la persona.

**Quién participa.** Integrante de varias organizaciones o tipos de acceso.

**Antes de empezar.** Existen vinculaciones activas y autorizadas.

1. Abrir el selector de organización de trabajo.
2. Elegir la comunidad, ONG, brigada o acceso de supervisión autorizado.
3. Comprobar la cabecera y preparar las acciones de esa organización.

**Alternativas y errores.** Si el acceso fue retirado, no se permite seleccionar ese espacio. Un envío preparado para otra organización debe revisarse, no reenviarse como si perteneciera a la nueva.

**Resultado.** Las consultas y siguientes operaciones utilizan la organización seleccionada, sin trasladar registros ajenos.

## Datos de las organizaciones y sus lugares

### Consultar y editar la comunidad

Mantener los datos y ubicación de la comunidad.

**Quién participa.** Representante para editar; integrante autorizado para consultar.

**Antes de empezar.** La comunidad está registrada y la persona trabaja en su espacio.

1. Abrir Mi comunidad y consultar los datos junto al mapa.
2. Para cambiar información, elegir Editar datos y revisar nombre, población estimada, territorio y ubicación.
3. Guardar lo revisado o cancelar para volver a consulta.

**Alternativas y errores.** Un cambio concurrente exige revisar de nuevo. Un punto fuera del límite distrital se señala para evaluación, sin desplazarlo a una ubicación inventada. Si la población se desconoce, se deja sin estimar.

**Resultado.** Se conserva una actualización de la comunidad; los destinos históricos de sus solicitudes anteriores no se mueven.

### Registrar o actualizar un punto de ayuda

Identificar un lugar comunal de acopio, recepción o distribución.

**Quién participa.** Representante o integrante con permiso para gestionar puntos.

**Antes de empezar.** La comunidad tiene una ubicación registrada y la persona posee el permiso necesario.

1. Abrir Puntos de ayuda y consultar la lista con su mapa compartido.
2. Crear o editar un punto indicando nombre, función, referencia y ubicación confirmada.
3. Guardar el punto; para habilitarlo o deshabilitarlo, revisar y confirmar su estado actual.

**Alternativas y errores.** Campos inválidos o cambios simultáneos impiden guardar sin revisión. Deshabilitar un punto no modifica el destino de una solicitud anterior que ya lo había confirmado.

**Resultado.** Queda un lugar de la comunidad que puede utilizarse en nuevas solicitudes cuando está habilitado. No se generan productos.

### Consultar y editar la ONG o la Brigada

Mantener el perfil de la organización sin abrir una edición involuntaria.

**Quién participa.** Responsable de la organización para editar; integrante para consultar.

**Antes de empezar.** La persona pertenece a la organización seleccionada.

1. Abrir la ficha desde el nombre de la organización en la cabecera.
2. Consultar los datos. Si corresponde, elegir Editar datos y modificar los campos.
3. Guardar cambios reales o cancelar y volver a consulta.

**Alternativas y errores.** Quien no es responsable no recibe la edición del perfil. Guardar datos idénticos no crea una modificación de negocio. Si el perfil cambió en otra sesión, se debe revisar la información actual.

**Resultado.** La organización conserva su perfil actualizado y sus operaciones anteriores mantienen su autoría y referencias.

### Gestionar un almacén de la ONG

Registrar y mantener un origen físico de productos.

**Quién participa.** Integrante de ONG con permiso de inventario.

**Antes de empezar.** La ONG está admitida y la persona trabaja en ella.

1. Desde Inventario, abrir la gestión de almacenes.
2. Registrar o editar nombre, referencia y ubicación confirmada del almacén.
3. Revisar los datos y guardar; para cambiar su habilitación, consultar antes su estado y compromisos.

**Alternativas y errores.** La aplicación impide desactivar un almacén con existencias o entregas pendientes y bloquea cambios del punto de salida mientras haya compromisos que lo requieren. No se utiliza un almacén de otra ONG.

**Resultado.** Queda un almacén propio disponible para ingresos y aportes según su habilitación.

## Simulacros y necesidades

### Crear un simulacro localizado

Preparar un ejercicio con peligro, lugar y comunidades elegidas.

**Quién participa.** Administrador del entorno de práctica.

**Antes de empezar.** El entorno admite simulacros y ya tiene las comunidades que participarán.

1. Abrir Simulacros y elegir Iniciar simulacro.
2. Seleccionar peligro, describir la situación y elegir los distritos del ejercicio.
3. Marcar su punto o introducir coordenadas, seleccionar expresamente las comunidades y revisar el nombre del caso.
4. Confirmar Iniciar ejercicio.

**Alternativas y errores.** La instalación de trabajo rechaza la creación. Falta de comunidades o punto, distritos repetidos o ubicación fuera de los distritos seleccionados requieren corrección. No se genera un área afectada a partir de esos datos.

**Resultado.** Queda un ejercicio activo. Sus organizaciones, existencias y operaciones no se crean automáticamente.

### Corregir los datos de un simulacro

Ajustar un ejercicio sin alterar silenciosamente la historia de sus participantes.

**Quién participa.** Administrador del entorno de práctica.

**Antes de empezar.** El ejercicio sigue siendo editable y se consulta su versión actual.

1. Abrir el ejercicio y sus datos.
2. Corregir la información permitida, revisar territorio y comunidades e indicar el motivo.
3. Guardar la corrección y consultar el resultado.

**Alternativas y errores.** No se permite excluir destinos históricos de solicitudes vinculadas ni convertir un registro anterior en uno de otro procedimiento. Un ejercicio finalizado conserva su informe y ya no admite esta edición.

**Resultado.** Se conserva la nueva información y la anterior, con motivo y autor del cambio.

### Consultar un evento o solicitudes independientes

Limitar la consulta a la información que se desea revisar.

**Quién participa.** Comunidad, ONG, Brigada o Defensa Civil.

**Antes de empezar.** La persona tiene un espacio autorizado y una pantalla con filtro de emergencia.

1. Elegir Todas, En curso, Sin emergencia asociada o el evento por su nombre.
2. Consultar el resumen o la lista y abrir el detalle correspondiente.
3. Si no hay resultados, cambiar o limpiar el filtro desde la misma pantalla.

**Alternativas y errores.** Mientras se actualiza la selección, no se debe enviar una decisión con los datos anteriores. Un detalle ajeno a la selección se rechaza o exige volver al contexto adecuado.

**Resultado.** La consulta y sus enlaces operativos conservan la selección. La emergencia de los registros no cambia por filtrar.

### Presentar una solicitud de ayuda

Registrar una necesidad y el lugar donde debe recibirse.

**Quién participa.** Representante o integrante comunitario con permiso de solicitudes.

**Antes de empezar.** La comunidad está admitida y dispone de un destino confirmado.

1. Abrir Solicitudes y el formulario de nueva solicitud.
2. Elegir evento o independencia, describir la situación e indicar personas afectadas o Por confirmar.
3. Elegir productos, cantidades y destino; revisar la confirmación final.
4. Enviar y comprobar que la solicitud quedó registrada.

**Alternativas y errores.** Una coincidencia con necesidades recientes exige motivo adicional para continuar. Si cambian el destino, sus permisos o el estado del evento, se revisa de nuevo antes de enviar. Un envío incierto se recupera antes de crear otra solicitud.

**Resultado.** Existe una solicitud con autor, productos y destino conservados; las recomendaciones posteriores todavía no reservan ayuda.

### Corregir una necesidad registrada

Actualizar la necesidad conservando el contenido anterior.

**Quién participa.** Representante o integrante comunitario con permiso de solicitudes.

**Antes de empezar.** La solicitud pertenece a su comunidad y todavía admite cambios.

1. Abrir la solicitud y consultar las cantidades comprometidas y recibidas.
2. Modificar los datos permitidos e indicar por qué se corrigen.
3. Revisar y guardar la nueva versión.

**Alternativas y errores.** La aplicación impide bajar las cantidades por debajo de lo comprometido o recibido. Si otra persona ya corrigió la solicitud, se revisa su versión actual. Un evento en cierre no admite esta modificación de demanda.

**Resultado.** La solicitud conserva la corrección y su antecedente; las alternativas de aporte se revisan con el saldo actual.

### Interpretar prioridad y cantidades de atención

Distinguir necesidad, compromiso, traslado y recepción conforme.

**Quién participa.** Persona con acceso a la solicitud o al resumen de atención.

**Antes de empezar.** Hay una solicitud o comunidad disponible para su consulta.

1. Consultar solicitado, comprometido, retirado, recibido conforme, sin aporte y pendiente.
2. Revisar el motivo de la prioridad y los datos territoriales disponibles.
3. Consultar los detalles cuando falte información o exista una diferencia.

**Alternativas y errores.** Sin datos válidos de peligro o vulnerabilidad se indica falta de evaluación. Una población Por confirmar no se convierte en cero. Una prioridad baja por ausencia de solicitudes no demuestra ausencia de necesidad real.

**Resultado.** La persona puede identificar cuánto falta por atender y qué cantidad todavía admite nuevos aportes.

## Aportes e inventario

### Elegir una necesidad y confirmar un aporte propio

Decidir un apoyo sin depender de una recomendación automática.

**Quién participa.** Integrante de ONG con permiso de aportes.

**Antes de empezar.** La necesidad está abierta y la ONG tiene un almacén habilitado con productos disponibles.

1. Abrir Solicitudes, elegir la necesidad y consultar sus cantidades actuales.
2. Seleccionar almacén y productos que aportará la ONG.
3. Revisar necesidad, disponibilidad y tope; confirmar el aporte.

**Alternativas y errores.** Un cambio de existencias o compromisos exige nueva revisión. La elección manual puede realizarse aunque antes se haya rechazado una recomendación de esa solicitud, siempre que cumpla las condiciones actuales.

**Resultado.** Se crea una reserva para esa solicitud; los productos todavía permanecen en el almacén.

### Decidir sobre una recomendación de aporte

Aceptar, reducir o rechazar una alternativa calculada por la aplicación.

**Quién participa.** Integrante de ONG con permiso de aportes.

**Antes de empezar.** Existe una recomendación propia que sigue vigente.

1. Abrir la recomendación y revisar origen, productos y cantidades.
2. Aceptar o reducir cantidades y confirmar; si no se aportará, indicar rechazo y motivo.
3. Consultar el resultado y el siguiente paso aplicable.

**Alternativas y errores.** Una recomendación vencida o modificada se vuelve a revisar. No se acepta cantidad mayor a la recomendada o disponible. El rechazo temporal o permanente controla nuevas recomendaciones automáticas, sin comprometer productos.

**Resultado.** La aceptación crea una reserva; el rechazo conserva la decisión y permite que otras ONG atiendan la solicitud.

### Retomar una recomendación anterior

Volver a evaluar una alternativa que venció, se rechazó o se aceptó con ajuste.

**Quién participa.** Integrante de ONG con permiso de aportes.

**Antes de empezar.** La recomendación anterior pertenece a la ONG y existe un motivo para reconsiderarla.

1. Consultar las recomendaciones anteriores o las tareas por retomar.
2. Indicar por qué se desea reconsiderar y solicitar la revisión.
3. Consultar la alternativa calculada con la necesidad y las existencias actuales.

**Alternativas y errores.** Si ya no queda necesidad sin compromiso o no hay productos utilizables, no se recupera la oferta anterior. La reconsideración no confirma un aporte por sí misma.

**Resultado.** Queda registrada la reconsideración y se puede decidir sobre la alternativa que corresponda ahora.

### Registrar un ingreso al inventario

Incorporar productos físicamente recibidos por la ONG.

**Quién participa.** Integrante de ONG con permiso de inventario.

**Antes de empezar.** Existe un almacén propio habilitado y se conoce producto, cantidad y vencimiento exigible.

1. Desde Inventario, abrir el formulario de ingreso.
2. Elegir producto y almacén; registrar cantidad, lote o referencia y fecha de vencimiento cuando corresponda.
3. Revisar y confirmar el ingreso; consultar el movimiento creado.

**Alternativas y errores.** Un producto desconocido, unidad incorrecta, cantidad no válida o vencimiento no futuro impiden registrar el ingreso. La persona corrige los datos; no se asigna un producto por semejanza de nombre.

**Resultado.** Queda un lote de la ONG con su cantidad y movimiento de ingreso, disponible según sus condiciones.

### Ajustar las existencias de un lote

Corregir una cantidad física registrada sin ocultar reservas existentes.

**Quién participa.** Integrante de ONG con permiso de inventario.

**Antes de empezar.** El lote pertenece a la ONG y se conoce el motivo de la diferencia.

1. Abrir el producto, consultar sus lotes y elegir el que debe ajustarse.
2. Indicar cuánto aumenta o disminuye la cantidad física y explicar el motivo.
3. Revisar el efecto, confirmar y consultar el movimiento registrado.

**Alternativas y errores.** El ajuste no puede dejar cantidades negativas ni menos físico que lo reservado. Si el recuento exige resolver compromisos, se utiliza la revisión de lotes y reservas, no una reducción que los oculte.

**Resultado.** Cambia la cantidad del lote y se conserva el movimiento con su motivo. El tope de aporte no se modifica.

### Cambiar el tope de aporte de un producto

Revisar cuánto puede comprometer la ONG de un producto para una misma solicitud.

**Quién participa.** Integrante de ONG con permiso de inventario.

**Antes de empezar.** El producto pertenece al catálogo y se ha decidido el motivo de la política.

1. Consultar el producto y abrir la acción de modificación del tope.
2. Indicar un entero positivo o dejarlo sin tope específico, y explicar el motivo.
3. Confirmar y consultar la política resultante.

**Alternativas y errores.** El cambio no ajusta existencias físicas ni libera por sí solo aportes ya confirmados. Las decisiones posteriores siguen sujetas al inventario y a la necesidad pendiente, aunque no exista un tope específico.

**Resultado.** Queda registrada la política de aporte de la ONG para ese producto, sin crear un movimiento de almacén.

### Revisar un lote y resolver una reserva inutilizable

Evitar retirar mercancía que ya no cumple las condiciones del aporte.

**Quién participa.** Personal de ONG: la revisión del lote requiere permiso de inventario y la resolución de la reserva, permiso de aportes. Pueden intervenir personas distintas del mismo equipo.

**Antes de empezar.** Existe un lote que debe revisarse o un aporte cuya reserva no puede utilizarse.

1. Revisar el lote, elegir su condición y explicar el cambio o recuento.
2. Consultar los aportes afectados y decidir si se libera la reserva o se sustituyen sus lotes.
3. Confirmar y, si hubo sustitución, preparar otra vez la carga antes del retiro.

**Alternativas y errores.** Sin lotes suficientes del mismo almacén no se realiza la sustitución. Un recuento inferior a lo reservado puede liberar los aportes completos afectados. Lo ya retirado se resuelve como custodia y no como reserva en almacén.

**Resultado.** Queda resuelta o señalada la reserva; no se permite una salida ficticia de productos no utilizables.

### Confirmar la preparación de la ayuda

Declarar que los productos reservados están listos para el recojo.

**Quién participa.** Integrante de ONG con permiso de entregas.

**Antes de empezar.** Existe un aporte propio reservado, utilizable y todavía no retirado.

1. Abrir el aporte confirmado y revisar su origen y productos.
2. Comprobar la preparación que muestra la ficha y confirmarla.
3. Consultar el resultado y la disponibilidad para aceptación de Brigada.

**Alternativas y errores.** Si cambiaron los lotes o la preparación revisada, se debe volver a comprobar. Una carga ya preparada o retirada no se registra otra vez como una preparación nueva.

**Resultado.** Los productos siguen reservados y físicamente en el almacén; la ONG no elige una brigada.

## Traslado y recepción

### Asumir una carga disponible

Comprometer a la brigada para trasladar una ayuda preparada.

**Quién participa.** Integrante de brigada con permiso de operar traslados.

**Antes de empezar.** La brigada está habilitada y la carga sigue disponible.

1. Desde Inicio, consultar la ayuda disponible y abrir una carga.
2. Revisar origen, destino, productos y preparación; declarar que el equipo puede trasladarla.
3. Confirmar la aceptación y consultar la ficha del traslado.

**Alternativas y errores.** Si otra brigada aceptó antes o la carga cambió, se informa del conflicto sin duplicar el traslado. En una asignación antigua que no tenga preparación confirmada se debe esperar a la ONG antes de retirar.

**Resultado.** La brigada queda a cargo del traslado; todavía no hubo salida física ni custodia de productos.

### Comprobar la disponibilidad del acceso

Registrar la información que habilita o impide la salida de la brigada.

**Quién participa.** Integrante autorizado de la brigada que asumió el traslado.

**Antes de empezar.** El traslado está en un estado que permite revisar su acceso.

1. Abrir el traslado y consultar origen, destino y referencias disponibles.
2. Elegir expresamente si el acceso está disponible, indicar fuente y lugar conocido.
3. Guardar la comprobación y revisar si la salida o reanudación están habilitadas.

**Alternativas y errores.** Sin elección, fuente o ubicación no se completa la comprobación. Un bloqueo con carga retirada interrumpe el traslado. Si vence la comprobación exigida, debe renovarse.

**Resultado.** Queda constancia del acceso declarado; la aplicación no certifica por ello seguridad vial real.

### Registrar el retiro de productos

Dejar constancia de cuánto salió realmente del almacén.

**Quién participa.** Integrante autorizado de la brigada del traslado.

**Antes de empezar.** La carga está aceptada, preparada y con comprobación habilitante cuando corresponda.

1. Abrir el retiro y verificar todos los productos.
2. Confirmar cantidades completas o indicar las retiradas de cada producto; explicar un retiro parcial o sin productos.
3. Revisar el efecto y confirmar una sola vez el recojo.

**Alternativas y errores.** Una reserva no utilizable, preparación cambiada o interrupción sin resolver bloquean el retiro positivo. Si no salió nada, se registra cantidad cero con motivo y se libera la reserva.

**Resultado.** El inventario disminuye exactamente en lo retirado, se libera el saldo no retirado y comienza la custodia de la carga que salió.

### Informar una incidencia y reanudar el traslado

Conservar lo ocurrido durante un problema y registrar cuándo puede continuar.

**Quién participa.** Integrante autorizado de la brigada del traslado.

**Antes de empezar.** Existe un traslado que admite incidencias o está interrumpido.

1. Informar el problema indicando tipo, motivo y lugar.
2. Resolver la comprobación de acceso necesaria y revisar la situación de la carga.
3. Reanudar expresamente cuando corresponda y continuar con la acción pendiente.

**Alternativas y errores.** Una incidencia cancela una transferencia de custodia pendiente y conserva ese hecho. Reanudar no registra retiro ni llegada; informar un retiro sin productos usa el procedimiento de retiro, no una incidencia temporal.

**Resultado.** Queda la incidencia en la historia y el traslado conserva su avance y custodio correctos.

### Transferir la custodia a otra brigada

Cambiar quién responde por una carga que ya salió del almacén.

**Quién participa.** Brigada que conserva la carga y brigada que la recibirá.

**Antes de empezar.** Hay cantidades bajo custodia y la brigada destinataria está habilitada.

1. La brigada actual propone la transferencia con destinataria, motivo y lugar.
2. La destinataria consulta la propuesta y revisa la carga.
3. La destinataria acepta la transferencia con su motivo y lugar de recepción.

**Alternativas y errores.** Hasta la aceptación sigue respondiendo la brigada original. Una incidencia puede cancelar la propuesta. Aceptar no reanuda automáticamente una interrupción y obliga a revisar el acceso que corresponda.

**Resultado.** Cambia el custodio de las mismas cantidades y queda registrada la entrega entre brigadas.

### Registrar la llegada al destino

Avisar a la comunidad que puede comprobar una entrega.

**Quién participa.** Integrante autorizado de la brigada del traslado.

**Antes de empezar.** Hubo retiro y el traslado está en tránsito, sin una transferencia o devolución pendiente incompatible.

1. Abrir el traslado y comprobar que corresponde a la carga transportada.
2. Indicar el lugar de llegada conocido y confirmar la llegada.
3. Revisar el resultado que informa la recepción pendiente de la comunidad.

**Alternativas y errores.** Una pausa sin reanudar, la falta de retiro o un cambio de custodio pendiente impiden registrar llegada. No se confirma la recepción en nombre de la comunidad.

**Resultado.** Queda registrada la llegada y el representante puede iniciar el conteo.

### Registrar conteos y confirmar la recepción

Determinar cuánto recibió físicamente la comunidad y en qué condición.

**Quién participa.** Representante de la comunidad destinataria.

**Antes de empezar.** El traslado tiene llegada registrada y no presenta una devolución pendiente que impida recibir.

1. Abrir la recepción y contar los productos del traslado.
2. Clasificar las cantidades recibidas y explicar daños o equivocaciones; guardar un conteo parcial si aún no se terminó.
3. Para finalizar, conciliar el saldo completo, declarar los faltantes definitivos con motivo y revisar el adjunto opcional.
4. Confirmar y consultar cantidades acumuladas y documentos disponibles.

**Alternativas y errores.** Un conteo parcial no declara faltantes definitivos y debe registrar alguna entrega física. Una versión cambiada o cantidades superiores al saldo requieren revisión. La recepción final no se vuelve a confirmar.

**Resultado.** Queda el conteo o la recepción final; solo lo conforme reduce la necesidad pendiente.

### Autorizar una reposición

Permitir atender diferencias de una recepción sin duplicar la necesidad original.

**Quién participa.** Representante de la comunidad destinataria.

**Antes de empezar.** Existe recepción final con diferencias sin reposición autorizada y la solicitud sigue abierta.

1. Consultar la recepción final y las diferencias registradas.
2. Indicar motivo y revisar las cantidades que podrán recibir nueva atención.
3. Confirmar la reposición y consultar el saldo de la solicitud.

**Alternativas y errores.** No se repite una reposición ya autorizada ni se concede para una recepción sin diferencias o un evento que no admite nuevos aportes. Autorizar no confirma que los productos de reposición hayan llegado.

**Resultado.** La diferencia queda vinculada a nuevos aportes posibles; la solicitud conserva la cantidad original.

### Devolver productos que conserva la brigada

Reintegrar físicamente carga no entregada a la comunidad.

**Quién participa.** Brigada custodio y ONG de origen.

**Antes de empezar.** Quedan unidades bajo custodia y no hay otra devolución incompatible pendiente.

1. La brigada solicita la devolución de cantidades concretas, con motivo y lugar.
2. La ONG comprueba qué recibió físicamente de esa devolución.
3. La ONG acepta y consulta el lote en cuarentena que se creó.

**Alternativas y errores.** No se devuelven por este procedimiento más unidades que las conservadas ni bienes ya entregados a la comunidad. Una solicitud de devolución no aumenta por sí sola las existencias.

**Resultado.** Se reduce la custodia y las unidades recibidas por la ONG quedan en cuarentena hasta revisión.

### Conciliar una pérdida de carga

Resolver unidades que no fueron entregadas ni devueltas físicamente.

**Quién participa.** Integrante de ONG con permiso de entregas.

**Antes de empezar.** El traslado conserva carga pendiente de justificar y no hay una devolución pendiente que impida esa decisión.

1. Abrir la entrega y consultar las cantidades todavía bajo custodia.
2. Indicar cuáles se concilian como pérdida, con motivo y ubicación conocida.
3. Revisar el efecto y confirmar la conciliación.

**Alternativas y errores.** La pérdida no puede superar el saldo de custodia ni producir un ingreso al inventario. Si aún quedan unidades pendientes, el traslado conserva esa responsabilidad.

**Resultado.** Queda una pérdida motivada y se actualiza la carga pendiente de resolver.

## Consulta, cierre y recuperación

### Consultar la atención por comunidad

Comprender necesidades, ayuda recibida y compromisos pendientes.

**Quién participa.** Defensa Civil.

**Antes de empezar.** La cuenta tiene acceso de supervisión activo.

1. Abrir Inicio y consultar el resumen general junto al mapa.
2. Elegir emergencia o comunidad y revisar el resumen de atención.
3. Abrir Ver reportes conservando la selección; consultar las cantidades completas cuando sea necesario.

**Alternativas y errores.** Un filtro sin resultados permite limpiar o cambiar la selección. Sin reportes no se deduce ausencia de necesidad ni riesgo bajo. La consulta no ofrece decisiones de aporte, traslado o recepción.

**Resultado.** Se obtiene una vista de la atención registrada por comunidad y evento, con sus pendientes.

### Descargar documentos de una entrega o reporte

Obtener un archivo que represente los datos autorizados de la consulta.

**Quién participa.** Integrante autorizado de la comunidad destinataria o Defensa Civil, según documento.

**Antes de empezar.** Existe recepción final para los documentos comunitarios o reporte accesible para supervisión.

1. Desde la recepción, elegir manifiesto o acta; desde Defensa Civil, elegir el reporte o exportación de rutas.
2. Comprobar la comunidad, evento y filtros de la consulta.
3. Descargar y revisar el archivo generado.

**Alternativas y errores.** La aplicación rechaza un documento ajeno o una recepción que todavía no es final. El archivo conserva la marca de práctica cuando corresponde; descargarlo no convierte la información en acta institucional firmada.

**Resultado.** Se obtiene un PDF o una hoja de cálculo coherente con los datos y filtros autorizados.

### Cerrar y finalizar un simulacro

Terminar el ejercicio conservando su resultado y las necesidades no cubiertas.

**Quién participa.** Administrador del entorno de práctica y participantes que resuelven sus operaciones.

**Antes de empezar.** El ejercicio está activo y se conocen sus compromisos pendientes.

1. El administrador elige Pasar a cierre y confirma que no se admitirán nuevas solicitudes o aportes.
2. Cada participante resuelve reservas, carga, devoluciones, transferencias y conteos de su responsabilidad.
3. El administrador revisa el resultado y confirma Finalizar simulacro cuando no queden impedimentos.

**Alternativas y errores.** La aplicación informa si todavía quedan reservas o responsabilidades físicas pendientes y rechaza la finalización. Puede haber necesidad sin atender y debe quedar en el informe.

**Resultado.** Se conserva un informe final de ese ejercicio; los otros eventos pueden continuar abiertos.

### Recuperar un envío sin respuesta concluyente

Evitar duplicar una operación cuando se interrumpe la confirmación.

**Quién participa.** Persona que realizó el envío.

**Antes de empezar.** La aplicación conserva el envío pendiente y su referencia única.

1. Consultar el aviso de envío pendiente antes de preparar otra operación equivalente.
2. Solicitar su comprobación o reenviar el mismo contenido mediante la recuperación disponible.
3. Revisar el resultado confirmado o el motivo que exige nueva revisión.

**Alternativas y errores.** No se reutiliza la referencia para otra operación. Si cambió la organización, el evento o la base de trabajo, se revisa el contexto actual. Un borrador no se presenta como operación confirmada.

**Resultado.** Se recupera el resultado existente o queda una incertidumbre explícita, sin un segundo movimiento físico supuesto.

### Respaldar y restaurar la información

Conservar una copia recuperable sin reemplazar los datos de trabajo durante una prueba.

**Quién participa.** Persona encargada de operar la instalación, fuera de los roles logísticos de pantalla.

**Antes de empezar.** Se conoce la instalación de origen y se dispone de un destino nuevo y privado para la copia.

1. Crear el respaldo mediante el procedimiento de la instalación y comprobar su integridad.
2. Restaurarlo en un directorio nuevo; verificar los datos y sus relaciones antes de utilizarlo.
3. Conservar la copia de manera privada y registrar el resultado de la comprobación.

**Alternativas y errores.** Un destino ocupado, copia incompatible o comprobación de integridad fallida impiden continuar. No se restaura sobre una base activa para demostrar recuperación. Los comandos concretos se consultan en la referencia técnica.

**Resultado.** Queda una copia comprobada y, si se ensayó su restauración, una instalación separada; el origen permanece conservado.
