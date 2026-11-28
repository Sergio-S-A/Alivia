# Requisitos funcionales y no funcionales

Los requisitos funcionales describen las capacidades que debe ofrecer Alivía y cómo comprobar su resultado. Los no funcionales describen condiciones de seguridad, integridad, recuperación, rendimiento y uso. Las [reglas de negocio](REGLAS_NEGOCIO.md) explican las restricciones de las decisiones, y los [casos de uso](CASOS_USO.md) desarrollan sus procedimientos.

Los requisitos funcionales siguientes corresponden al comportamiento implementado. En los requisitos no funcionales se distingue la protección existente de la validación que todavía falta. Esto permite evaluar el sistema sin presentar una meta futura como capacidad disponible.

## Requisitos funcionales

### Activación inicial del administrador

El sistema debe permitir activar la cuenta administrativa reservada mediante un código privado vigente, nombre y contraseña.

**Condición de aceptación.** La activación válida habilita al administrador una sola vez y no crea organizaciones, existencias o emergencias de ejemplo.

### Registro de cuentas personales

El sistema debe registrar a las personas con un usuario por tipo de acceso y conservar su identidad separada de las organizaciones a las que pertenecen.

**Condición de aceptación.** Acepta un registro público permitido y rechaza usuarios repetidos o reservados, contraseñas inválidas y tipos que requieren autorización.

### Inicio, cierre y revocación de sesiones

El sistema debe autenticar a la persona, identificar su acceso y permitir terminar o revocar sus sesiones.

**Condición de aceptación.** Una cuenta válida entra a su espacio; una cuenta inactiva o sesión vencida no accede. La revocación impide continuar usando la sesión anterior.

### Solicitud de incorporación de organizaciones

El sistema debe admitir solicitudes de registro de Comunidad, ONG y Brigada con los datos que corresponden a cada tipo.

**Condición de aceptación.** El solicitante consulta su trámite y no crea otra solicitud pendiente equivalente. Una posible organización duplicada exige resolver la identidad antes de incorporarla.

### Decisión administrativa de incorporación

El sistema debe permitir al administrador aprobar o rechazar una solicitud de organización.

**Condición de aceptación.** La aprobación crea organización y responsable; el rechazo conserva motivo consultable. Un registro ya decidido no se aprueba otra vez.

### Invitaciones dirigidas

El sistema debe generar, consultar, aceptar y cancelar invitaciones vinculadas a un destinatario y tipo de acceso.

**Condición de aceptación.** Solo la identidad prevista acepta un enlace válido y vigente. Un enlace cancelado, utilizado o sin autoridad vigente no concede acceso.

### Gestión de integrantes y permisos

El sistema debe permitir incorporar integrantes y limitar sus tareas mediante los permisos de cada organización.

**Condición de aceptación.** La delegación no supera la autoridad del gestor y no permite modificar el propio acceso o sustituir al responsable mediante una edición ordinaria.

### Cambio de representante o responsable

El sistema debe permitir un relevo administrativo explícito conservando a las personas y la historia.

**Condición de aceptación.** Después del relevo hay un único responsable activo y las operaciones anteriores siguen atribuidas a sus autores. Se rechaza una decisión basada en una responsabilidad ya modificada.

### Estado de las cuentas y acceso de supervisión

El sistema debe permitir suspensión, reactivación, baja lógica y retirada del acceso de Defensa Civil con su motivo.

**Condición de aceptación.** Se revocan los accesos afectados sin borrar historia. Se protegen la administración mínima, los responsables y la operación de brigadas con trabajo pendiente.

### Selección de organización de trabajo

El sistema debe ofrecer a una persona sus organizaciones autorizadas y permitir elegir con cuál actúa.

**Condición de aceptación.** La cabecera y los datos corresponden a la selección. Un acceso retirado o un envío preparado para otro contexto no se utiliza como si fuera válido.

### Datos y ubicación de la comunidad

El sistema debe permitir consultar y actualizar nombre, territorio, ubicación y población estimada de la comunidad.

**Condición de aceptación.** El representante edita con comprobación de cambios concurrentes; la población desconocida queda sin estimar y el destino de solicitudes anteriores no se mueve.

### Puntos de ayuda comunales

El sistema debe permitir crear, consultar, editar y habilitar lugares de acopio, recepción o distribución de la comunidad.

**Condición de aceptación.** El punto conserva función y ubicación confirmada, puede elegirse como destino cuando está habilitado y no produce un ingreso de inventario.

### Perfil de la ONG y de la Brigada

El sistema debe abrir el perfil en consulta y ofrecer edición explícita a su responsable.

**Condición de aceptación.** Guardar sin cambios no crea una modificación de negocio, cancelar vuelve a consulta y una actualización concurrente exige revisar la información actual.

### Almacenes de la ONG

El sistema debe registrar almacenes propios con referencia, ubicación y habilitación, y comprobar sus compromisos antes de modificarlos.

**Condición de aceptación.** Rechaza usar almacenes ajenos, desactivar los que conservan existencias o entregas pendientes y mover un origen cuando las condiciones del traslado lo impiden.

### Creación de simulacros localizados

El sistema debe permitir al administrador de práctica crear un ejercicio con peligro, situación, distritos, punto y comunidades participantes.

**Condición de aceptación.** El ejercicio se crea sin generar participantes ni existencias. La instalación de trabajo, la falta de selección o un punto fuera de los distritos no permiten crear el caso.

### Corrección de simulacros

El sistema debe conservar los cambios motivados de un ejercicio sin alterar silenciosamente su historia.

**Condición de aceptación.** Rechaza versiones obsoletas y cambios que excluyan destinos anteriores; un registro antiguo mantiene su procedimiento y un ejercicio finalizado conserva su corte.

### Consulta de varias emergencias y solicitudes independientes

El sistema debe admitir eventos simultáneos y solicitudes sin evento, con filtros de consulta coherentes.

**Condición de aceptación.** Todas, En curso, Sin emergencia asociada y un evento concreto producen el conjunto correspondiente; la selección no reasigna las solicitudes.

### Presentación de solicitudes de ayuda

El sistema debe registrar situación, productos, cantidades, personas afectadas conocidas o por confirmar, autor y destino confirmado.

**Condición de aceptación.** Acepta datos válidos y conserva su origen; rechaza productos repetidos, unidades incorrectas, cantidades no positivas y destinos cambiados o no autorizados.

### Advertencia de posible necesidad duplicada

El sistema debe advertir coincidencias recientes de productos con saldo pendiente para la misma comunidad y evento.

**Condición de aceptación.** Dentro de la ventana de 24 horas exige motivo de necesidad adicional para continuar. La advertencia no fusiona ni elimina las solicitudes.

### Corrección de necesidades

El sistema debe permitir modificar una solicitud abierta, indicando motivo y conservando su versión anterior.

**Condición de aceptación.** No permite reducir cantidades por debajo del compromiso o recepción ni modificar demanda de un evento que dejó de admitirlo.

### Consulta de saldos y explicación de prioridad

El sistema debe distinguir cantidades solicitadas, comprometidas, retiradas, conformes, sin asignar y pendientes, y mostrar la razón de prioridad.

**Condición de aceptación.** Los saldos corresponden a las operaciones registradas; datos desconocidos no se rellenan y prioridad de atención no se presenta como riesgo oficial.

### Elección directa de apoyo por la ONG

El sistema debe permitir a la ONG elegir una necesidad abierta y confirmar un aporte aunque no disponga de recomendación.

**Condición de aceptación.** Comprueba la solicitud actual, el almacén propio, la cantidad sin asignar, la disponibilidad y el tope. El rechazo anterior de una recomendación no bloquea esta elección manual.

### Recomendaciones de aporte sin reserva

El sistema debe calcular alternativas de ayuda según la necesidad y el inventario utilizable.

**Condición de aceptación.** Varias alternativas pueden coexistir sin reservar productos. Una recomendación equivalente conserva identidad y un cambio relevante invalida la anterior.

### Decisión sobre una recomendación

El sistema debe permitir aceptar, reducir o rechazar una recomendación vigente.

**Condición de aceptación.** La aceptación positiva crea una reserva; no supera lo propuesto, disponible o necesario. El rechazo conserva motivo y su alcance temporal o permanente sobre recomendaciones automáticas.

### Reconsideración de recomendaciones anteriores

El sistema debe permitir retomar una recomendación rechazada, vencida o ajustada mediante una explicación.

**Condición de aceptación.** La aplicación reevalúa condiciones actuales y conserva la reconsideración, sin aprobar automáticamente cantidades que ya no correspondan.

### Ingresos por producto, lote y almacén

El sistema debe registrar las unidades que ingresan a un almacén propio habilitado.

**Condición de aceptación.** Conserva producto, cantidad, lote y vencimiento exigible, con movimiento de ingreso. Rechaza fecha no futura cuando el producto requiere vencimiento.

### Ajuste de las existencias de un lote

El sistema debe registrar la corrección motivada de una cantidad física de inventario sin modificar implícitamente reservas o políticas de aporte.

**Condición de aceptación.** El ajuste conserva el motivo y las cantidades anterior y posterior; no deja físico negativo ni inferior a lo reservado y no cambia el tope del producto.

### Modificación del tope de aporte

El sistema debe permitir cambiar de forma motivada el máximo de un producto que la ONG puede comprometer para una misma solicitud.

**Condición de aceptación.** La política admite un entero positivo o ausencia de tope específico. El cambio no crea movimiento físico ni libera compromisos por sí solo; los nuevos aportes siguen sujetos a disponibilidad y necesidad.

### Revisión de lotes y resolución de reservas

El sistema debe permitir cambiar la condición de un lote y liberar o sustituir los compromisos que no puedan utilizarse.

**Condición de aceptación.** La reserva afectada permanece visible; una sustitución insuficiente se rechaza, una carga retirada no se libera como stock y la preparación debe renovarse tras cambiar los lotes.

### Reserva de lotes por orden de vencimiento

El sistema debe reservar lotes utilizables del almacén elegido empezando por los que vencen antes.

**Condición de aceptación.** Respeta el saldo disponible y el origen; las decisiones concurrentes no exceden existencias ni cantidad sin asignar a la solicitud.

### Confirmación de preparación

El sistema debe registrar que la ONG revisó y preparó un aporte utilizable.

**Condición de aceptación.** Exige permiso de entregas y preparación vigente; conserva las existencias físicas y no asigna una brigada.

### Aceptación exclusiva de la carga por Brigada

El sistema debe permitir a una brigada habilitada asumir una carga que sigue disponible.

**Condición de aceptación.** Exige declaración de capacidad y revisión vigente. Dos aceptaciones concurrentes no crean dos custodios o traslados sobre la misma carga.

### Bloqueo de la asignación directa por ONG

El sistema debe impedir que una ONG elija o cambie directamente la brigada de una carga.

**Condición de aceptación.** Las operaciones antiguas de asignación se rechazan. Una asignación histórica sin retiro requiere aceptación explícita y preparación antes de una salida positiva.

### Registro de la comprobación de acceso

El sistema debe conservar disponibilidad declarada, fuente y lugar de la comprobación del recorrido.

**Condición de aceptación.** Antes del retiro o reanudación se aplica la vigencia exigida por la configuración; un bloqueo o comprobación vencida no se presenta como acceso confirmado.

### Retiro de cantidades reales

El sistema debe registrar un retiro completo, parcial o sin productos para cada traslado.

**Condición de aceptación.** Descuenta exactamente las cantidades positivas retiradas, libera el saldo y exige motivo de diferencia. No permite registrar un segundo recojo como el mismo retiro.

### Conservación del recorrido y carga del retiro

El sistema debe archivar los datos disponibles del retiro para consultas posteriores.

**Condición de aceptación.** La carga real, la original y la comprobación se distinguen; cambiar el almacén o las referencias del mapa no reconstruye la operación histórica con datos actuales.

### Incidencias y reanudación

El sistema debe registrar problemas de traslado y conservar el estado del que se podrá continuar.

**Condición de aceptación.** Motivo y lugar quedan disponibles; la reanudación requiere la comprobación necesaria y no equivale a retiro, llegada ni recepción.

### Transferencia de custodia aceptada

El sistema debe permitir que la brigada que conserva carga la ofrezca a otra habilitada y que esta la acepte.

**Condición de aceptación.** El custodio original responde hasta la aceptación; las cantidades no cambian y una interrupción no se resuelve por aceptar la transferencia.

### Llegada separada de recepción

El sistema debe permitir registrar llegada después del retiro y mantener pendiente la confirmación comunitaria.

**Condición de aceptación.** La llegada no incrementa cantidades recibidas conformes y no se permite antes de la salida de la carga.

### Conteos acumulativos y recepción final

El sistema debe registrar entregas parciales y una conciliación final por producto.

**Condición de aceptación.** Conserva eventos y versiones; impide sobreconteo, exige motivos de diferencias y no admite faltantes definitivos en un conteo parcial.

### Evidencia de recepción

El sistema debe admitir un adjunto opcional en formatos permitidos y comprobar quién puede descargarlo.

**Condición de aceptación.** Rechaza formato o tamaño no admitido y acceso ajeno a la recepción; la ausencia de adjunto no inventa evidencia ni sustituye el conteo.

### Reposición de diferencias de una recepción

El sistema debe permitir al representante autorizar nueva atención vinculada a una recepción final con diferencias.

**Condición de aceptación.** Conserva la cantidad solicitada original, no autoriza dos veces la misma diferencia y no confirma entrega de productos aún pendientes.

### Devolución de carga a la ONG

El sistema debe separar la propuesta de devolución de su aceptación física.

**Condición de aceptación.** La brigada solo propone cantidades bajo custodia; la ONG confirma lo devuelto y se crea un lote en cuarentena, sin volverlo disponible automáticamente.

### Conciliación de pérdidas

El sistema debe permitir a la ONG resolver cantidades perdidas de la carga pendiente.

**Condición de aceptación.** No supera la custodia ni genera stock; conserva motivo y ubicación y deja explícito el saldo que aún requiera resolución.

### Supervisión de la atención

El sistema debe ofrecer a Defensa Civil mapa, resumen y reportes de la atención registrada por comunidad.

**Condición de aceptación.** Los agregados se calculan con el conjunto correspondiente antes de paginar; las categorías de atención se distinguen del riesgo y no permiten decisiones logísticas.

### Exportación de documentos y rutas

El sistema debe generar documentos de recepción y reportes de supervisión con los filtros y datos autorizados.

**Condición de aceptación.** Los archivos conservan cantidades, unidades y procedencia; se rechazan documentos ajenos y los de práctica continúan identificados como ejercicio.

### Cierre de nuevas solicitudes y aportes por evento

El sistema debe permitir pasar un simulacro activo a un estado de cierre separado de los demás.

**Condición de aceptación.** Invalida recomendaciones pendientes y bloquea nueva demanda o aportes, pero permite resolver compromisos existentes.

### Finalización después de resolver compromisos físicos

El sistema debe impedir la finalización mientras existan reservas, custodia, transferencias, devoluciones o conteos parciales pendientes.

**Condición de aceptación.** La finalización se acepta cuando esos impedimentos desaparecen y conserva la necesidad sin cubrir que todavía exista.

### Informe final conservado

El sistema debe conservar un corte único del evento finalizado.

**Condición de aceptación.** Repetir el mismo evento de finalización no duplica el informe y la actividad posterior no recalcula sus cantidades o referencias históricas.

### Recuperación de decisiones sin respuesta

El sistema debe conservar una referencia única del envío y ofrecer su resultado al autor.

**Condición de aceptación.** El reenvío idéntico recupera el resultado sin repetir efectos; otro contenido o autor no utiliza esa referencia como una decisión nueva.

### Respaldo y restauración comprobables

El sistema debe permitir crear una copia consistente y verificar su recuperación en una ubicación nueva.

**Condición de aceptación.** La integridad y las relaciones se comprueban; una copia inválida o un destino ocupado impiden restaurar sin reemplazar los datos de trabajo.

## Requisitos no funcionales

### Autorización comprobada en el servidor

Cada consulta y operación protegida debe comprobar identidad, organización y permisos, incluso cuando una respuesta use caché.

**Situación y comprobación.** Existe control por cuenta y organización y pruebas de revocación y acceso ajeno. La comprobación no se delega a que la interfaz oculte un botón. Una auditoría de seguridad externa completa sigue siendo un trabajo diferente.

### Protección de credenciales y sesiones

Las contraseñas deben guardarse mediante una función criptográfica adecuada y las sesiones deben tener secreto aleatorio, vencimiento y protección de cookie.

**Situación y comprobación.** Se usa una función criptográfica con un valor aleatorio propio de cada contraseña. La sesión limita su lectura desde los scripts de la página y su envío desde otros sitios; cuando se publica mediante conexión cifrada se protege también su transporte. La sesión dura ocho horas y se pierde al reiniciar el servidor; eso exige ingresar otra vez, sin borrar operaciones.

### Protección del origen y transporte

La instalación de operación debe exigir HTTPS fuera de la dirección del propio equipo (localhost) y controlar el origen declarado de las escrituras.

**Situación y comprobación.** Se comprueba el origen cuando la petición lo incluye y se aplican cabeceras de seguridad. Esta implementación no incorpora por ello autenticación multifactor, inicio único institucional o una protección distribuida frente a todos los ataques.

### Límites de entradas e intentos

El sistema debe validar campos, formato y tamaño de las entradas y limitar intentos repetidos de acceso o registro.

**Situación y comprobación.** El acceso se limita tras ocho fallos durante quince minutos por dirección y usuario del tipo correspondiente; el registro público admite doce intentos por dirección y operación en ese período. El límite del cuerpo se mide en caracteres, no debe describirse como megabytes garantizados.

### Integridad de los cambios de negocio

Una operación debe conservar cantidades y relaciones coherentes, y confirmarse por completo o revertirse.

**Situación y comprobación.** Las reservas, salidas, auditoría y resultado se guardan en una transacción. Las pruebas de concurrencia comprueban casos de competencia por stock y necesidad. Eso no acredita capacidad ilimitada de usuarios simultáneos.

### Reintentos sin duplicar movimientos

La recuperación de una respuesta perdida debe distinguir un reenvío de una nueva decisión.

**Situación y comprobación.** El servidor conserva la referencia, autor, contenido y resultado. Un envío idéntico no produce otro retiro, aporte o recepción; una referencia incompatible se rechaza.

### Historia atribuible y conservada

Los cambios de negocio deben permitir conocer persona, organización, objeto, momento y motivo cuando corresponda.

**Situación y comprobación.** Se conservan auditoría y revisiones. Su existencia no constituye una firma digital ni impide que un administrador con control de la infraestructura altere directamente los archivos fuera de la aplicación.

### Recuperación mediante copias comprobadas

Las copias deben ser consistentes, privadas y restaurables sin sobrescribir la instalación activa.

**Situación y comprobación.** Existen comprobaciones de integridad, relaciones y suma de verificación, y ensayos de restauración aislada. Falta acordar y medir objetivos de pérdida admisible de datos, tiempo de recuperación y conservación de copias fuera del equipo.

### Consultas sin efectos de negocio

Leer una página, generar un reporte o consultar un estado no debe crear aportes, vencer recomendaciones ni cerrar eventos como efecto de esa lectura.

**Situación y comprobación.** El mantenimiento que modifica registros se ejecuta de forma explícita y separada de las consultas. Una actualización de pantalla no acredita una nueva decisión de una persona.

### Entrega de datos limitada a cada pantalla

Las consultas deben entregar el conjunto autorizado y los resúmenes necesarios sin cargar por defecto todas las operaciones y geometrías.

**Situación y comprobación.** Se aplican filtros antes de páginas de veinte registros y se solicitan mapas, adjuntos e informes completos cuando se necesitan. Un informe o archivo completo puede tener un tamaño mayor que una bandeja.

### Caché y compresión acotadas

La reutilización y compresión de respuestas deben reducir transferencias sin evitar la comprobación de acceso ni crecer sin límite.

**Situación y comprobación.** Existen respuestas condicionadas por cambios, compresión y presupuestos de caché. Los límites de contenido serializado no equivalen a medir toda la memoria que usa el proceso; sus cifras de configuración se encuentran en el anexo técnico.

### Rendimiento medido con un escenario definido

Las afirmaciones de rendimiento deben indicar datos de prueba, carga, entorno y magnitud medida.

**Situación y comprobación.** Hay mediciones locales de desarrollo; no existe en esta documentación un compromiso nuevo de latencia o disponibilidad pública. La validación con infraestructura y carga de campo continúa pendiente.

### Actualización visible y coherente

La pantalla debe actualizar información sin aceptar respuestas de una selección anterior ni ocultar un fallo de consulta.

**Situación y comprobación.** El cliente consulta periódicamente y al recuperar foco o visibilidad, y descarta respuestas obsoletas. El intervalo ordinario de quince segundos no es una promesa de actualización instantánea.

### Conservación de borradores y envíos inciertos

El sistema debe distinguir edición local, envío sin resultado y operación confirmada, y separar esos datos por persona y organización.

**Situación y comprobación.** Hay recuperación de borradores y envíos pendientes. El almacenamiento del navegador no es un respaldo del servidor ni permite crear reservas autónomas sin conexión.

### Uso en pantallas de escritorio y móviles

La interfaz debe reorganizar contenido y controles para que las tareas puedan realizarse en pantallas estrechas.

**Situación y comprobación.** Se dispone de recorridos en navegador de escritorio y móvil emulado. No se ha completado la validación con teléfonos físicos, teclado virtual y todas las longitudes de nombres y tamaños posibles.

### Navegación accesible por teclado

Los controles deben tener nombres comprensibles, foco perceptible y retorno de foco al cerrar diálogos o mapas ampliados.

**Situación y comprobación.** Hay componentes y recorridos comprobados con teclado y Escape. Sigue pendiente una evaluación integral con lector de pantalla y criterios completos de accesibilidad; no se declara certificación.

### Legibilidad y coherencia visual

El diseño debe usar jerarquía tipográfica, colores semánticos acompañados de texto y controles de tamaño adecuado para el uso móvil.

**Situación y comprobación.** Los estilos comparten criterios y objetivos de controles principales de al menos cuarenta y cuatro píxeles CSS en móvil. Una medición de contraste de ciertos colores no valida automáticamente todas las combinaciones de una pantalla.

### Privacidad de datos y ubicaciones

La aplicación debe limitar la información entregada por rol y mantener credenciales, archivos operativos y copias fuera de la publicación web.

**Situación y comprobación.** La ubicación puntual del dispositivo no se convierte automáticamente en historial de seguimiento. Las políticas institucionales de retención, acceso y responsabilidad sobre datos todavía necesitan definición para un uso de campo.

### Procedencia y significado de la geografía

Las referencias geográficas deben informar qué representan y conservar fuente y fecha relevantes para interpretarlas.

**Situación y comprobación.** El catálogo y las capas históricas se presentan como referencias. No se declaran conectores oficiales activos, peligro actual, perímetros afectados o transitabilidad comprobada por disponer de un dibujo.

### Fidelidad de documentos y exportaciones

Los documentos deben corresponder a las cantidades, unidades, filtros y cortes del registro que representan.

**Situación y comprobación.** Existen pruebas de generación y conciliación. Un archivo PDF o una hoja de cálculo no adquieren firma institucional ni acreditan una entrega física fuera de lo declarado en el ejercicio.

### Entorno técnico compatible

La instalación debe utilizar una versión de Node compatible y conservar las herramientas necesarias para compilar cliente y generar documentos.

**Situación y comprobación.** La ejecución completa registrada usa Node 24; hay antecedentes de otras comprobaciones con su alcance. Las pruebas documentales requieren herramientas adicionales. Versiones, comandos y evidencia se detallan en el anexo, sin afirmar una ejecución nueva por reescribir este texto.

### Separación entre práctica e instalación de trabajo

Los ejercicios y demostraciones deben operar sobre datos separados de la instalación que se desea conservar.

**Situación y comprobación.** Los inicializadores requieren destinos nuevos y no reemplazan una base existente. Disponer de varios orígenes locales para revisar roles no acredita una arquitectura distribuida validada.

### Documentación verificable y comprensible

La descripción del sistema debe permitir entender responsabilidades, decisiones, resultados y límites sin conocer la conversación de desarrollo.

**Situación y comprobación.** Cada regla, caso y requisito dispone de un título y correspondencia técnica. El verificador detecta referencias ausentes o desactualizadas, pero la claridad y exactitud de la explicación requieren revisión de contenido, no solo que un programa termine correctamente.

### Continuidad ante desconexión

El sistema debe mostrar qué información o envío sigue pendiente y evitar que un corte se resuelva inventando un éxito.

**Situación y comprobación.** Hay conservación local de borradores, recuperación de respuestas y respaldos. La sincronización general, conflictos después de una desconexión y mapas con permiso de uso sin conexión siguen pendientes de desarrollo y validación.

## Trabajo previsto que no está incluido en estas capacidades

Quedan pendientes los equipos acreditables de primera respuesta y sus reportes y suplencias, las fuentes oficiales automáticas, los productos satelitales actuales, los avisos externos, la ampliación de catálogo y demanda, el registro de transporte y rutas generales, la devolución desde Comunidad y la continuidad completa sin conexión. Su desarrollo y aceptación se organizan en el [plan de desarrollo](../PLAN_PILOTO.md).

Los identificadores y referencias al código se conservan en el [anexo técnico](ANEXO_TECNICO.md), fuera de la explicación principal.
