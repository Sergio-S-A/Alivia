# Reglas de negocio de Alivía

Estas reglas describen las decisiones que la aplicación permite y las restricciones que aplica. Cada apartado identifica el hecho que controla y explica sus consecuencias. Los procedimientos de pantalla se desarrollan en los [casos de uso](CASOS_USO.md); los términos básicos se presentan en [Funcionamiento de Alivía](../ESPECIFICACION_F1.md).

## Cuentas, acceso y responsabilidades

### Activación de la primera cuenta administrativa

La instalación nueva reserva una cuenta de administrador y exige un código de activación vigente para habilitarla. Su titular proporciona nombre y contraseña. La activación no crea comunidades, ONG, brigadas, existencias ni emergencias de demostración; el catálogo de productos es un dato distinto de las existencias.

### Identificación de una persona al ingresar

El nombre de usuario se vincula a un tipo de acceso: Comunidad, ONG, Brigada, Defensa Civil o Superadmin. Se normaliza a minúsculas y admite entre 3 y 32 caracteres: letras sin tildes, números, puntos, guiones y guiones bajos, empezando por letra o número. El nombre personal visible no identifica por sí solo una cuenta.

### Contraseñas personales

Las contraseñas propias deben tener entre 12 y 128 caracteres. La aplicación conserva una representación criptográfica y una sal aleatoria, no la contraseña en texto legible. Las consultas de personas y organizaciones no devuelven ese material de autenticación.

### Tipos de acceso que una persona puede solicitar

Una persona puede registrar un acceso de Comunidad, ONG o Brigada. El acceso de Defensa Civil requiere una invitación administrativa. La pantalla de registro público no permite crear una cuenta de Superadmin.

### Alcance de una cuenta pendiente de incorporación

Crear una cuenta personal no equivale a registrar una organización aprobada. Mientras no tenga una vinculación autorizada, la persona puede tramitar su incorporación y aceptar invitaciones, pero no actuar sobre solicitudes, inventario o traslados como si ya perteneciera a una organización.

### Pertenencia a varias organizaciones

Una misma persona puede conservar varias vinculaciones autorizadas y elegir con cuál trabaja. La selección determina a qué organización pertenecen las consultas y decisiones siguientes. Un formulario preparado para una organización no se puede enviar silenciosamente como operación de otra.

### Permisos que se pueden delegar

El representante comunitario puede delegar solicitudes, puntos de ayuda y gestión de equipo. La ONG distingue inventario, aportes, preparación y seguimiento de entregas, y equipo. La Brigada distingue operación de traslados y equipo. La aplicación vuelve a comprobar esos permisos al guardar; no basta con que un botón sea visible.

### Vigencia de una invitación

Una invitación identifica destinatario y tipo de acceso, vence a las 72 horas y admite una sola aceptación. La aplicación rechaza enlaces vencidos, cancelados o ya utilizados. También comprueba que quien invitó conserve la autoridad necesaria; un enlace antiguo no mantiene privilegios que su emisor ya perdió.

### Destinatario y permisos de la invitación

Solo puede aceptar la invitación la identidad a la que fue dirigida. Quien invita no puede conceder permisos que no posee. Si una persona ya pertenece activamente a esa organización, la invitación no debe crear una segunda vinculación equivalente.

### Efectos de suspender o dar de baja una cuenta

La suspensión y la baja impiden seguir utilizando los accesos de esa cuenta y revocan sus sesiones. La baja es lógica: conserva nombre de usuario, vínculos e historia de operaciones. Reactivar la cuenta exige un nuevo inicio de sesión; no borra lo ocurrido durante su suspensión.

### Protección de la administración del sistema

El administrador no puede suspender ni dar de baja su propia cuenta mediante la gestión de usuarios. El sistema debe conservar al menos un administrador activo. El cambio de estado de otra cuenta exige un motivo y debe comprobar que nadie modificó antes el registro.

### Un responsable por organización

Cada comunidad conserva un representante y cada ONG o brigada un responsable activo. Cambiar esa responsabilidad es una decisión administrativa explícita. No se elimina al responsable anterior de la historia ni se atribuyen al nuevo las operaciones que realizó otra persona.

### Límites de quien gestiona un equipo

El permiso para gestionar integrantes no autoriza a cambiar el propio acceso, sustituir al responsable ni conceder permisos superiores a los recibidos. Si una modificación afecta atribuciones que el gestor no posee, la aplicación debe rechazarla.

### Continuidad de una brigada con trabajo pendiente

No se puede retirar al último integrante habilitado para operar traslados mientras la brigada tenga traslados o custodia pendientes. Tampoco se puede desactivar la brigada en esas condiciones. Primero se debe conservar otra persona autorizada o resolver el trabajo pendiente.

### Cambio de representante o responsable

El administrador puede designar a otro integrante activo, indicando el motivo y revisando el registro actual. Cuando el relevo se ofrece mediante invitación, esta conserva a quién sustituía. Si la responsabilidad cambió antes de aceptarla, hace falta una invitación nueva.

## Organizaciones y lugares de trabajo

### Datos necesarios para registrar una comunidad

La comunidad debe tener nombre, ubicación confirmada y referencia del lugar. Su población estimada puede ser un entero positivo o quedar sin estimar. Cuando se usa el catálogo administrativo, departamento, provincia y distrito deben pertenecer a una combinación válida del catálogo.

### Ubicación declarada y límite distrital

La aplicación comprueba que latitud y longitud sean números válidos. En el perfil de una comunidad, un punto fuera del límite distrital produce una advertencia para revisión y conserva lo declarado. Este comportamiento es diferente de la creación de un simulacro, donde el punto debe estar dentro de los distritos seleccionados.

### Detección de organizaciones posiblemente duplicadas

La comunidad se compara por nombre y localidad o sector dentro del distrito. La ONG se compara por nombre y localidad; la brigada, por nombre y distrito o zona de referencia. Una coincidencia impide crear otra organización equivalente y orienta a solicitar acceso al equipo existente. No se fusionan registros automáticamente.

### Datos de contacto de ONG y Brigada

La ONG necesita nombre, localidad y contacto institucional. La brigada necesita nombre, contacto y una zona de referencia o distrito. El contacto admite correo o teléfono de 7 a 15 dígitos. Estos datos permiten localizar a la organización; no acreditan vehículos, carga transportable ni reconocimiento institucional.

### Revisión de una solicitud de incorporación

La persona consulta su solicitud y el administrador la aprueba o rechaza. Un rechazo necesita motivo, que queda disponible para el solicitante. No se crea otra solicitud pendiente equivalente para la misma persona y tipo de organización; al aprobar se vuelve a comprobar que no exista una organización duplicada y que el solicitante esté habilitado.

### Incorporación previamente invitada

Una invitación administrativa puede autorizar la incorporación sin una segunda aprobación al terminar el formulario. Debe ser válida al aceptarse. Al completar el alta de Brigada se vuelve a comprobar el vencimiento y la autoridad de quien invitó; en Comunidad y ONG se comprueba que el administrador que autorizó siga activo. Aceptar el enlace no crea existencias ni operaciones de ayuda.

### Edición de datos que cambiaron mientras se revisaban

La edición conserva la versión del registro con la que se abrió el formulario. Si otra persona guardó un cambio antes, la aplicación rechaza la versión anterior y pide revisar los datos actuales. Actualizar una bandeja no debe convertir el borrador anterior en una edición aprobada de la nueva versión.

### Guardar un perfil sin modificaciones

En los perfiles de ONG y Brigada, guardar los mismos datos normalizados no incrementa su versión ni registra un cambio de negocio inexistente. La comprobación de permisos y vigencia se realiza igualmente. Esta regla no implica que todo formulario de la aplicación tenga idéntico comportamiento.

### Función de los puntos de ayuda

Un punto de ayuda es un lugar de una comunidad destinado a Acopio, Recepción o Distribución. Permite identificar dónde se realiza una actividad o se entrega ayuda. No pertenece al inventario de una ONG y registrarlo no aumenta existencias.

### Conservación del destino de una solicitud

La comunidad elige y confirma su propio lugar o un punto de ayuda habilitado. La solicitud conserva el nombre, ubicación y versión del destino confirmado. Editar o desactivar ese lugar después no mueve los destinos de solicitudes anteriores.

### Propiedad del almacén de origen

Cada almacén pertenece a una ONG. Registrar un ingreso o comprometer un aporte exige seleccionar un almacén propio y habilitado, con ubicación y referencia confirmadas. El inventario de otra ONG no puede utilizarse como si fuera propio.

### Restricciones para cambiar un almacén

No se puede desactivar un almacén con existencias, reservas o entregas pendientes. Para cambiar su punto de salida se comprueba que no haya aportes reservados y preparados ni traslados sin recepción final que continúen abiertos. Cambiar el nombre o consultar su mapa no demuestra que se haya transportado la mercancía.

### Uso de la ubicación del dispositivo

Solicitar la ubicación del dispositivo es opcional. La posición puntual se utiliza durante la sesión y no se guarda automáticamente como un historial de desplazamientos. Si una persona elige y confirma una ubicación como parte de un registro operativo, ese lugar sí forma parte de los datos de dicho registro.

### Autoría de las operaciones anteriores

Cambiar de representante, relevar a un responsable o retirar el acceso de una persona no cambia quién presentó una solicitud o confirmó un movimiento. La consulta debe conservar la autoría original para que el relevo no borre responsabilidades anteriores.

### Identificación de los datos de práctica

Las personas, organizaciones, existencias y operaciones utilizadas para practicar se identifican como datos de ejercicio. Una ubicación puede proceder de una referencia geográfica real sin convertir en real la entrega que se practica sobre ella. El informe de un ejercicio conserva su naturaleza de práctica.

## Emergencias, simulacros y solicitudes

### Relación entre una solicitud y una emergencia

La aplicación admite varios eventos y solicitudes sin emergencia asociada. El catálogo de peligros incluye sismo, inundación, incendio, derrumbe o deslizamiento y otro peligro. El tipo seleccionado clasifica el registro; no significa que la aplicación haya detectado el fenómeno.

### Control de los simulacros

Solo el administrador puede crear, corregir y controlar simulacros desde la aplicación, y únicamente en un entorno de práctica preparado. La instalación de trabajo rechaza esas operaciones. Defensa Civil conserva acceso de consulta y no recibe coordinación operativa por autorizaciones históricas.

### Información mínima de un simulacro localizado

El simulacro necesita peligro, descripción de la situación, ubicación del escenario y comunidades participantes. Debe seleccionar entre uno y cincuenta distritos diferentes y un punto dentro de su geometría de referencia. Crear el ejercicio no incorpora participantes ni existencias que no se hayan registrado antes.

### Selección territorial del simulacro

Las comunidades participantes deben pertenecer a los distritos elegidos. La aplicación calcula el territorio administrativo que los contiene, pero ese resultado no es un área de daño. Seleccionar una provincia como referencia común no permite afirmar que toda la provincia esté afectada.

### Participantes elegidos expresamente

Los ejercicios nuevos necesitan al menos una comunidad elegida. Una selección vacía no significa todas las comunidades, y una comunidad registrada después no entra automáticamente. La selección de destinatarios no impide que una ONG o brigada de otro distrito pueda participar en la logística si está habilitada.

### Conservación de los eventos y destinos anteriores

Corregir un ejercicio no puede excluir el destino histórico de una solicitud ya vinculada. Los registros anteriores mantienen su interpretación y no se convierten silenciosamente en ejercicios nuevos. Cuando el formulario de un registro anterior solo admite correcciones de contenido, se debe crear otro ejercicio para utilizar el procedimiento territorial nuevo.

### Significado del filtro de emergencia

Todas incluye el conjunto autorizado; En curso incluye solo eventos activos; Sin emergencia asociada selecciona solicitudes independientes; un nombre concreto selecciona ese evento. El filtro pertenece a la pantalla consultada. Modificarlo no cambia a qué evento pertenece una solicitud.

### Coherencia de listas, detalles y reportes

Los filtros se aplican antes de paginar y calcular los resultados correspondientes. Los enlaces operativos conservan la selección, y una respuesta antigua no debe reemplazar una pantalla que ya cambió de contexto. Un enlace identificado como historial completo puede abrir Todas de forma explícita.

### Decisiones permitidas durante el cierre

La creación o modificación de demanda y los nuevos aportes necesitan una solicitud independiente o un evento que siga activo. Al pasar un evento a cierre, los actores pueden resolver sus compromisos existentes, pero no abrir nuevos aportes para él. La finalización bloquea las operaciones del evento cuyo informe ya se conservó.

### Elección explícita cuando hay varios eventos

Si hay varios eventos activos, la solicitud debe indicar cuál le corresponde o que no tiene uno asociado. La aplicación no debe sustituir la elección por otro evento disponible. La comunidad debe estar incluida en el ámbito del evento seleccionado.

### Contenido de una necesidad

La solicitud necesita una descripción de la situación y al menos un producto del catálogo con cantidad entera positiva. No repite un producto en varios renglones ni cambia su unidad. La estimación de personas afectadas puede quedar Por confirmar, y la explicación adicional es opcional.

El catálogo reconocido por la aplicación contiene los siguientes productos:

| Producto | Unidad en la que se solicita y registra | Vencimiento exigido al ingresar |
|---|---|---|
| Kit alimentario | kit | Sí |
| Agua potable | bidón de 20 litros | Sí |
| Carpa familiar | unidad | No |
| Frazada | unidad | No |
| Kit de higiene | kit | Sí |

La cantidad siempre se refiere a esa unidad. Solicitar tres de Agua potable significa tres bidones de veinte litros, no tres litros. El catálogo actual no incluye peso y volumen verificados para calcular la capacidad de transporte; esa ampliación sigue planificada.

### Personas afectadas y población comunitaria

La población de una comunidad y las personas afectadas de una solicitud son datos diferentes. Un valor desconocido se conserva sin estimar, no como cero ni como copia del otro campo. Varias solicitudes pueden referirse a las mismas personas, por lo que sumarlas no produce un censo fiable.

### Confirmación del lugar de entrega

La solicitud necesita confirmar un lugar válido de la comunidad y comprobar que no cambió desde que se revisó. Si el punto fue modificado o deshabilitado antes de enviar, la persona debe revisar otra vez el destino. El registro conserva también quién presentó la solicitud.

### Advertencia por una necesidad posiblemente repetida

La aplicación busca solicitudes de la misma comunidad y evento, registradas en las últimas 24 horas, con productos coincidentes y necesidad aún pendiente. Si hay coincidencias, exige explicar por qué se trata de una necesidad adicional. No elimina ni combina solicitudes por sí sola.

### Corrección de una solicitud existente

Corregir requiere motivo y revisión de la versión actual. Se conserva el contenido anterior. La cantidad nueva no puede quedar por debajo de lo comprometido o recibido; primero deben resolverse los compromisos que impedirían esa reducción. No se modifica la demanda de un evento que ya no admite esos cambios.

### Estado de atención de una solicitud

La solicitud está presentada mientras no tenga compromiso; en atención cuando tiene productos comprometidos; y parcial cuando recibió una parte conforme. Se considera atendida cuando todos sus productos alcanzan la cantidad solicitada mediante recepción conforme. Una llegada o una recepción dañada no cumplen esa condición.

### Evaluación orientativa del riesgo

La demostración utiliza una regla propia que multiplica peligro por vulnerabilidad, ambos de uno a tres. Un resultado de uno a dos es bajo, de tres a cinco medio y de seis a nueve alto. Sin entradas válidas se informa que falta evaluación. Esa regla y una huella histórica no constituyen una evaluación oficial ni peligro actual confirmado.

### Orden orientativo de atención

La prioridad es alta si faltan agua o refugio, alimentos para personas desplazadas o productos en una situación de aislamiento con población vulnerable registrada. Es media para otras necesidades pendientes y baja cuando no hay pendientes registrados. El empate se resuelve por antigüedad y un orden estable del registro. Sin solicitudes no se puede deducir que no exista necesidad real.

## Recomendaciones y decisiones de aporte

### Alcance de una recomendación automática

La aplicación propone alternativas según la prioridad registrada, la necesidad sin compromiso, el almacén, los topes y los productos utilizables. Varias ONG pueden recibir alternativas para una misma solicitud. La recomendación no aparta productos y no obliga a la ONG a elegir esa necesidad.

### Cambios en una recomendación pendiente

Una recomendación equivalente conserva su identidad para no aparentar una nueva decisión en cada actualización. Si cambian la demanda, el origen o las cantidades relevantes, se invalida la anterior y se prepara otra alternativa. La historia anterior permanece consultable.

### Vencimiento de las recomendaciones

La vigencia inicial de una recomendación es de treinta minutos, salvo otra política configurada. El mantenimiento del servidor revisa su vencimiento y conserva lo ocurrido. Abrir una página o descargar un reporte no debe generar por sí mismo una decisión de negocio.

### Aceptación de cantidades recomendadas

La ONG puede aceptar las cantidades recomendadas o reducirlas. Debe revisar todos los productos y confirmar al menos una cantidad positiva. La aplicación impide aumentar una recomendación por encima de lo propuesto, del inventario disponible o de la necesidad todavía sin asignar.

### Efecto de rechazar una recomendación

El rechazo necesita motivo y puede ser temporal o permanente. Mientras esté vigente, excluye nuevas recomendaciones automáticas de esa solicitud para esa ONG, y otras ONG pueden seguir atendiéndola. No impide que la ONG elija la necesidad por su cuenta mediante el procedimiento de aporte directo. El rechazo temporal usa un plazo de una hora por defecto y admite de un minuto a siete días.

### Reconsideración de una recomendación

La ONG puede explicar por qué desea retomar una recomendación rechazada, vencida o ajustada. La aplicación revisa la necesidad y las existencias actuales. Reconsiderar no recupera automáticamente las cantidades antiguas ni confirma un nuevo aporte; vuelve a abrir la posibilidad de evaluar una alternativa.

### Elección de una necesidad por la ONG

La ONG puede seleccionar una necesidad abierta aunque no tenga recomendación para ella. Debe elegir un almacén propio y cantidades compatibles con la solicitud actual, las existencias y el tope aplicable. Esta elección es independiente de la lista de recomendaciones y se vuelve a comprobar al confirmar.

### Efecto de confirmar un aporte

La confirmación crea un compromiso para la solicitud y reserva sus lotes dentro del mismo guardado. Los productos siguen en el almacén y todavía no existe un retiro. Si dos decisiones compiten por los mismos productos o por el mismo saldo de necesidad, solo pueden confirmarse las cantidades que sigan disponibles.

## Inventario y preparación

### Existencias físicas, reservadas y disponibles

Las existencias físicas son las unidades registradas en los lotes del almacén. Las reservadas están apartadas para aportes confirmados. Las disponibles se calculan como físico menos reservado, considerando solo lotes utilizables. Un lote en cuarentena, dañado o vencido no aporta disponibilidad, aunque conserve unidades físicas.

### Selección de lotes al reservar

La reserva elige primero el lote utilizable con vencimiento más próximo y, si hay empate, el registrado antes. Ese orden se conoce como FEFO: primero en vencer, primero en salir. Los productos de un aporte se reservan en su almacén de origen, sin mezclar almacenes como si fueran un único punto de recojo.

### Ingreso de productos al inventario

Un ingreso necesita producto del catálogo, unidad correspondiente, cantidad entera positiva y almacén propio habilitado. Si el producto requiere vencimiento, debe indicarse una fecha futura válida. El ingreso genera un lote y deja constancia de las cantidades incorporadas; no autoriza un aporte por sí solo.

### Ajuste de las cantidades de un lote

Un ajuste expresa cuánto aumenta o disminuye el lote y por qué. La variación debe ser un entero distinto de cero. No puede dejar existencias negativas ni menos unidades físicas que las ya reservadas. Reducir existencias no es una forma de liberar una reserva sin resolver su aporte.

### Tope de aporte de una ONG

El tope limita cuánto puede comprometer una ONG de un producto para una misma solicitud, sumando sus almacenes y compromisos efectivos. Puede ser un entero positivo o no estar definido. Por ejemplo, con tope de treinta y veinticinco ya comprometidas, quedan como máximo cinco por aportar a esa solicitud, además de los límites de inventario y necesidad.

### Condición y vencimiento de un lote

La ONG debe elegir la condición del lote y explicar el cambio. Un lote vencido no se puede declarar apto. La regla actual exige que el vencimiento sea, al menos, el día siguiente de la fecha de comprobación en horario universal (UTC); por tanto, no ofrece lotes que vencen ese mismo día. Una reserva que deja de ser utilizable sigue visible y necesita resolución.

### Recuento físico menor que lo reservado

Si la revisión de un lote confirma menos unidades que las reservadas, la aplicación libera los aportes que dependían de él. La liberación afecta al aporte completo, no solo a ese producto, para no conservar una preparación inconsistente. Se registra el motivo y las cantidades restantes vuelven a evaluarse para nuevas decisiones.

### Liberación de un aporte antes del retiro

La ONG puede liberar una reserva mientras los productos no se hayan retirado. La operación libera sus lotes y cancela el traslado asociado, si existía. No puede devolver disponibilidad al almacén mediante este procedimiento cuando la carga ya está bajo custodia de una brigada.

### Sustitución de lotes reservados

La ONG puede sustituir los lotes por otros utilizables del mismo almacén y con cantidad suficiente. La aplicación conserva la sustitución y exige volver a confirmar la preparación. Si una brigada ya asumió la carga, continúa vinculada al traslado; cambiar lotes no autoriza a cambiar de brigada.

### Confirmación de la preparación

La persona de ONG con permiso de entregas revisa la reserva utilizable y confirma que los productos están preparados. La aplicación comprueba que no cambió la preparación revisada. Este paso mantiene tanto las existencias físicas como la reserva y no crea una asignación a una brigada elegida por la ONG.

## Aceptación, retiro y traslado

### Aceptación de una carga disponible

Una brigada habilitada, con personal autorizado para operar traslados, puede revisar y asumir una carga disponible. Debe declarar que puede trasladarla y confirmar la preparación que está viendo. La primera aceptación válida gana; otra brigada recibe un conflicto en lugar de crear un segundo traslado sobre la misma carga.

### Asignaciones de brigada de versiones anteriores

El procedimiento actual no permite que la ONG asigne o reasigne una brigada directamente. Las asignaciones antiguas que no acreditan retiro ni aceptación necesitan que una brigada las asuma expresamente. Si tampoco existe preparación confirmada, la ONG debe completarla antes del retiro.

### Diferencia entre aceptar y retirar

La aceptación deja a una brigada comprometida con un traslado, pero no descuenta productos ni inicia la custodia física. El origen, destino y carga siguen siendo los del aporte asumido. La salida de productos se acredita únicamente mediante el registro posterior del retiro.

### Comprobación de acceso antes de salir

La brigada registra si el acceso está disponible, de dónde procede esa información y en qué lugar se encuentra. En las instalaciones con las reglas operativas actuales se exige una comprobación vigente antes de retirar o reanudar; su vigencia predeterminada es de sesenta minutos. Un trazado precalculado no sustituye esa comprobación.

### Condiciones para retirar productos

Para un retiro positivo, la carga debe estar aceptada por la brigada y preparada por la ONG, con reserva utilizable y acceso comprobado cuando corresponda. Un traslado interrumpido necesita reanudación previa. La falta de un cálculo de ruta no se presenta como un recorrido de cero kilómetros ni como una garantía de acceso.

### Retiro completo o parcial

El retiro registra un único acto de recojo para el traslado. Si es parcial, necesita motivo, descuenta solo lo que salió y libera lo que no se retiró. Por ejemplo, de ochenta reservadas se pueden retirar setenta con explicación; las diez restantes dejan de estar comprometidas en ese aporte y pueden recibir nueva atención.

### Retiro sin productos

Si no salió ningún producto, la brigada registra un retiro sin cantidades positivas y explica el motivo. La aplicación libera la reserva y cierra ese traslado como retiro imposible, sin crear custodia ni descuento físico. Si más adelante se dispone de ayuda, debe existir un nuevo aporte y traslado.

### Historia conservada al retirar

El retiro conserva la carga originalmente autorizada, las cantidades reales, el recorrido disponible y su comprobación de acceso. La consulta posterior usa esos datos archivados cuando existen. Mover un almacén o actualizar el mapa no reconstruye el pasado con el punto de salida actual.

### Registro de una incidencia de traslado

La brigada puede informar ruta bloqueada, interrupción temporal o entrega fallida, indicando motivo y lugar conocido. La incidencia conserva la carga y suspende la continuidad del traslado. Si no hubo retiro, cancelar mediante cantidades cero es un procedimiento diferente de informar una pausa.

### Reanudación de un traslado interrumpido

La reanudación es una decisión explícita después de resolver la comprobación de acceso exigida. Devuelve el traslado al estado que corresponde a su avance anterior. No registra por sí misma retiro, llegada o recepción, y no elimina la incidencia de la historia.

### Oferta de transferencia de custodia

La brigada que conserva carga puede proponer que otra brigada habilitada continúe, indicando motivo y lugar. Mientras la transferencia está pendiente, la primera sigue siendo custodio. Se bloquean las demás operaciones incompatibles con esa transferencia hasta que se acepte o una incidencia la cancele.

### Aceptación de la transferencia por otra brigada

La brigada destinataria revisa y acepta la custodia. Solo entonces cambia el custodio y se conserva quién entregó y quién aceptó, las cantidades y el lugar. La aceptación invalida la comprobación vial anterior y no reanuda un traslado que estaba interrumpido.

### Registro de la llegada

La brigada puede registrar llegada después de un retiro y durante un traslado en tránsito. Indica el lugar conocido y deja una tarea de recepción para la comunidad. Llegar no significa que se haya realizado el conteo ni que los productos sean conformes.

## Custodia, devoluciones y pérdidas

### Cálculo de la carga bajo custodia

La custodia parte de las unidades retiradas. Se descuentan las entregadas físicamente como conformes, dañadas o equivocadas, las devoluciones aceptadas y las pérdidas conciliadas. Declarar una unidad faltante en la recepción no prueba una entrega física ni resuelve dónde está esa unidad.

### Solicitud de devolución de carga

La brigada puede solicitar devolver cantidades que todavía estén bajo su custodia, con motivo y ubicación. No puede superar ese saldo ni dar por devuelto un producto ya recibido físicamente por la comunidad. La solicitud no aumenta el inventario hasta que la ONG confirme la devolución física.

### Aceptación y cuarentena de una devolución

La ONG comprueba y acepta una devolución pendiente. Las unidades vuelven a un lote en cuarentena del almacén de origen, con la referencia de su traslado y el vencimiento conservador que corresponda. Deben revisarse antes de quedar disponibles para otro aporte.

### Conciliación de una pérdida

La ONG puede registrar unidades perdidas que aún figuren bajo custodia, explicando motivo y ubicación. La cantidad no supera el saldo ni se trata como ingreso de inventario. Resolver toda la custodia permite cerrar la responsabilidad física del traslado cuando tampoco quedan otros conteos pendientes.

### Devolución de bienes ya recibidos por la comunidad

La aplicación aún no automatiza un recorrido completo para recoger bienes que ya fueron entregados a la comunidad. Esas unidades no pueden reingresar mediante una devolución que suponga que todavía estaban en la brigada. La ampliación necesita registrar una nueva recogida y su custodia correspondiente.

## Recepción y reposición

### Persona que confirma una recepción

La confirmación de cantidades y la autorización de reposición corresponden al representante de la comunidad destinataria. Tener permiso para preparar solicitudes no concede esas decisiones. Otros integrantes autorizados pueden consultar información y documentos de su entidad sin actuar como representante.

### Clasificación de los productos recibidos

Cada producto del traslado se concilia como conforme, dañado, equivocado o faltante. Las cantidades son enteros no negativos y toda diferencia necesita motivo. Un producto equivocado se registra como discrepancia del producto que debía recibirse; no crea automáticamente otro producto ni existencias utilizables.

### Conteo parcial y recepción final

El conteo parcial acumula cantidades entregadas físicamente y puede continuarse después, comprobando su versión actual. Debe registrar alguna entrega positiva y no declara faltantes definitivos. La recepción final completa exactamente el saldo pendiente, descontando conteos, devoluciones y pérdidas previos; no permite superar lo retirado.

### Conservación de los conteos y de la recepción final

Los sucesivos conteos conservan quién los registró y sus cantidades. Una recepción final no se abre ni confirma de nuevo. Si sigue figurando carga bajo custodia de Brigada, esa responsabilidad debe resolverse mediante devolución o conciliación, sin cambiar la recepción por otra que oculte la diferencia.

### Adjuntos de una recepción

La evidencia es opcional y admite imágenes PNG, JPEG o WebP, o un documento PDF, dentro del límite de envío. El acceso al adjunto se comprueba para la comunidad correspondiente. Adjuntar un archivo acompaña la declaración de recepción; no sustituye la revisión de cantidades ni crea una certificación institucional.

### Necesidad pendiente y cantidad sin aporte

La necesidad pendiente se calcula restando las unidades conformes a las solicitadas. La cantidad sin aporte resta los compromisos efectivos, no todos los aportes históricos. Por eso una solicitud puede tener más unidades pendientes de recepción conforme que unidades disponibles para nuevos aportes, como ocurre con una recepción dañada antes de autorizar su reposición.

### Reposición vinculada a una diferencia

El representante puede autorizar reponer una diferencia de una recepción final mientras la solicitud siga abierta. La autorización se vincula a esa recepción y no se repite para la misma diferencia. Permite nuevos aportes sin aumentar las cantidades originales ni declarar recibida una ayuda que todavía no llegó.

### Prevención del doble descuento de una misma unidad

Las liberaciones, devoluciones, pérdidas y reposiciones se calculan sobre compromisos y unidades relacionados. Si una misma cantidad está afectada por dos registros vinculados, no puede descontarse dos veces. De cien solicitadas y setenta y cinco conformes quedan veinticinco pendientes, con independencia del número de decisiones que intervinieron.

## Cierre, consulta y conservación de los datos

### Pasar un evento a cierre

El evento pasa de activo a un período de conciliación. Se invalidan las recomendaciones que todavía esperaban decisión y no se abren nuevas asignaciones para él. Sus participantes continúan resolviendo reservas, traslados y recepciones ya comprometidos. El cierre de un evento no cierra los demás.

### Condiciones para finalizar un ejercicio

El ejercicio debe estar en cierre y no conservar reservas, carga bajo custodia, transferencias o devoluciones pendientes ni recepciones parciales sin concluir. Puede quedar necesidad sin satisfacer y debe conservarse en el informe. Finalizar significa cerrar las responsabilidades físicas y documentales del ejercicio, no inventar atención completa.

### Contenido del informe final

La finalización conserva un corte de la información del evento: cantidades, catálogos e historia aplicables. Repetir la misma finalización no genera otro informe equivalente. La actividad posterior y los cambios de nombres o recorridos no reescriben ese corte.

### Documentos que se pueden descargar

Los integrantes autorizados de la comunidad destinataria pueden descargar manifiesto de entrega y acta después de una recepción final. Defensa Civil consulta y exporta los reportes que le corresponden y las rutas filtradas. Los documentos conservan cantidades, procedencia y naturaleza de práctica cuando se trata de un ejercicio.

### Atención mostrada a Defensa Civil

El resumen calcula la atención completa de las comunidades incluidas antes de paginar las listas. Ayuda pendiente, ayuda recibida y ausencia de reportes describen atención registrada. No son niveles de riesgo ni demuestran por sí solos que todas las necesidades reales de una comunidad hayan sido reportadas.

### Interpretación de las referencias del mapa

Las ubicaciones registradas, los límites administrativos y las capas históricas conservan fuente y significado. Una línea disponible no certifica seguridad vial; un límite distrital no delimita una comunidad afectada y una inundación histórica no describe peligro actual. Si no existe cálculo para un destino nuevo, la consulta debe indicarlo.

### Recuperación de un envío cuya respuesta se perdió

Cada envío tiene una referencia única que la aplicación conserva junto a su contenido hasta conocer el resultado. Repetir ese envío por la misma persona recupera la respuesta guardada, sin repetir el movimiento. Reutilizar su referencia para otro contenido o sobre un contexto incompatible debe rechazarse. Un borrador local no prueba que el servidor haya confirmado una operación.

### Guardado completo y restauración de datos

Los cambios de una operación, sus cantidades y su registro de resultado se confirman juntos o se revierten. Una lectura no debe generar movimientos. Los respaldos se comprueban y se restauran en un directorio nuevo; no se sobrescribe la base de trabajo para probar una recuperación.

La relación de estas reglas con el código y las pruebas se encuentra en el [anexo técnico](ANEXO_TECNICO.md). Los apartados sobre funciones aún pendientes no se presentan como capacidades disponibles.
