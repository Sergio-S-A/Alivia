# Interfaces y recorridos de uso

La interfaz de Alivía organiza el trabajo alrededor de las decisiones de cada participante. Una comunidad necesita presentar necesidades y comprobar recepciones; la ONG necesita decidir aportes y preparar productos; la brigada necesita saber qué debe trasladar y qué acción sigue. Defensa Civil consulta la atención y el administrador gestiona el acceso y los simulacros.

Este documento describe cómo se distribuyen esas tareas, qué información se presenta primero y qué significado deben conservar los controles y mensajes. Los procedimientos completos están en los [casos de uso](CASOS_USO.md).

## Identificación de la sesión y navegación

La cabecera muestra el tipo de participante, la persona y la organización de trabajo. Esa identificación permite comprobar con qué organización se actuará antes de enviar una decisión. El menú ofrece las tareas del participante y se abre mediante un botón en pantallas estrechas.

Una persona con varias vinculaciones utiliza el selector de organización. Ese cambio no mueve solicitudes ni inventario: cambia el espacio sobre el que preparará sus siguientes operaciones. Si la pantalla todavía está actualizando la selección, debe terminar esa consulta antes de enviar un formulario.

Los datos de la ONG y de la Brigada se abren desde su nombre en la cabecera. La ficha empieza en consulta; solo su responsable puede entrar a editar. El equipo y el inventario conservan accesos propios porque son tareas diferentes de editar el nombre o contacto de la organización.

## Organización de las pantallas

### Administrador: incorporación y ejercicios

El menú principal tiene **Usuarios** y **Simulacros**. Dentro de Usuarios se revisan personas, comunidades, ONG y brigadas. Desde cada organización se consulta su incorporación y responsabilidad; no se mezcla esa revisión con la aprobación de ayuda.

La lista muestra primero los datos necesarios para reconocer a la persona u organización. La ficha permite consultar el registro completo. Suspender o dar de baja exige motivo y una confirmación que identifica a quién afecta. Si antes hace falta un relevo, se informa ese impedimento sin ejecutar la suspensión al terminar otra tarea.

En Simulacros se consultan los ejercicios y sus estados. Crear uno requiere seleccionar territorio, punto y comunidades; el mapa acompaña esa selección. Cerrar el ejercicio y finalizarlo son dos decisiones distintas, con sus propias advertencias.

### Comunidad: lugar, necesidad y recepción

**Mi comunidad** reúne datos, ubicación y edición del perfil. El mapa se muestra al entrar para que la persona pueda reconocer el lugar registrado. La población desconocida se presenta como Sin estimar.

**Solicitudes** permite consultar las necesidades y presentar otra. El formulario prioriza productos, cantidades, situación y destino. Las personas afectadas pueden quedar Por confirmar. Antes del envío se revisan los productos y el lugar; si se detecta una posible repetición, se explica el motivo adicional sin perder lo ya preparado.

**Recepciones** distingue las entregas que necesitan conteo de las ya finalizadas. En la ficha se presentan primero las cantidades que debe verificar el representante. Los datos históricos, adjuntos y documentos acompañan esa tarea sin sustituirla.

**Puntos de ayuda** usa una lista y un mapa compartido: elegir un punto cambia la consulta, no su ubicación guardada. **Equipo** permite consultar integrantes y administrar las tareas delegadas.

### ONG: decidir, preparar y seguir

**Inicio** presenta tareas pendientes y la ubicación que ayuda a comprenderlas. Cada acceso lleva a la necesidad o entrega correspondiente. No es necesario recorrer todas las secciones para encontrar la siguiente decisión.

En **Solicitudes**, la ONG consulta necesidades abiertas y recomendaciones. La ficha permite comparar lo solicitado, lo que sigue sin asignar, la disponibilidad del almacén y el aporte que desea confirmar. El lugar de la necesidad se consulta junto a la decisión o en una ventana de mapa cuando el espacio es reducido.

**Seguimiento** reúne las entregas y permite revisar preparación, aceptación, incidencias y conciliación. El inventario se consulta en **Inventario**, donde se gestionan productos, lotes, movimientos y almacenes. **Equipo** conserva la gestión de integrantes y permisos.

Los mensajes deben distinguir «aporte reservado» de «ayuda preparada». El siguiente paso de una carga preparada es que una brigada la asuma; la ficha no ofrece asignar una brigada desde la ONG.

### Brigada: carga y acción siguiente

**Inicio** reúne ayuda disponible y trabajo del equipo cuando existen. Para asumir una carga se consulta origen, destino y productos y se declara que el equipo puede trasladarla.

En **Traslados**, la ficha presenta la acción que corresponde al estado real. Antes del retiro, la carga y la comprobación de acceso deben poder revisarse. Durante el viaje, registrar llegada es una decisión distinta de informar una incidencia o transferir custodia.

El encabezado, el listado y las tareas utilizan el mismo estado. Un retiro sin productos muestra «Retiro no realizado», el motivo, las cantidades autorizadas originalmente y el retiro y custodia en cero. No se presenta como preparación pendiente ni como una entrega completada.

Durante un traslado activo, el recorrido y la carga se consultan juntos. A identifica el origen y B el destino confirmado. Antes del retiro se puede consultar cómo llegar al almacén desde la ubicación del dispositivo, solo si la persona la solicita. La ubicación no se sigue continuamente ni se incorpora al historial del traslado.

Cuando la instalación dispone de cálculo vial, la persona puede consultar el recorrido por vías, distancia, duración estimada y tramos. El cálculo utiliza los puntos mostrados; no certifica transitabilidad ni reemplaza la comprobación de la brigada. Si falla o no encuentra una ruta, las ubicaciones y la operación permanecen disponibles. Actualizar datos sin cambiar el trayecto conserva el encuadre.

La carga distingue autorizado, retirado y pendiente bajo custodia. «Retiro parcial», «Cerrar sin recoger» e «Informar un problema» son acciones separadas. Cada una abre solo su formulario, conserva el borrador útil y presenta el efecto antes de confirmar. El cierre sin recogida advierte que libera la reserva; una incidencia pausa el avance y conserva la reserva o custodia.

Los traslados cerrados priorizan motivo y resultado físico. El recorrido y las comprobaciones quedan en consulta. Los nuevos retiros guardan una copia del origen y del trazado disponible; los registros anteriores que no tienen origen archivado lo explican sin reconstruirlo con el almacén actual.

Una incidencia abre su formulario con motivo y lugar. Una transferencia necesita aceptación de la brigada receptora. Los botones no deben sugerir que aceptar custodia también reanuda el viaje o confirma una llegada.

### Defensa Civil: atención por comunidad y reportes

**Inicio** integra mapa y resumen de atención. Empieza por el conjunto seleccionado y permite elegir una comunidad. El resumen distingue ayuda pendiente, ayuda recibida y ausencia de reportes; esas categorías no representan riesgo territorial.

**Ver reportes** mantiene la comunidad y emergencia elegidas. En **Reportes** se consultan solicitudes, recepciones, traslados e informes finales. Las cantidades completas se abren desde su resumen cuando se necesitan para revisar la atención.

La consulta conserva las fuentes, las referencias geográficas y las exportaciones disponibles. No añade decisiones de aporte, asignación o confirmación de recepción a este participante.

## Qué debe mostrar una decisión

Un formulario permite preparar una decisión; el resultado confirmado procede del servidor. La pantalla debe mantener visible esa diferencia para que una persona no interprete un borrador guardado o una respuesta perdida como una operación terminada.

Antes de confirmar se presentan el objeto y su efecto: qué solicitud se atiende, cuánto se apartará, de qué almacén saldrá o qué cuenta se suspenderá. La confirmación permite volver a revisar. Cancelar no envía una decisión de negocio.

Si ocurre un error, el formulario conserva la información útil y señala qué debe corregirse. Si el registro cambió en otra sesión, pide revisar los datos actuales en lugar de aplicar el borrador sobre una versión nueva sin conocimiento de la persona.

Un resultado correcto permanece en la ficha o en un aviso de confirmación, incluso si el formulario se cierra. Si no se conoce el resultado, se muestra un envío pendiente de comprobar y se ofrece recuperarlo antes de registrar otro equivalente.

## Filtros y resultados vacíos

El filtro de emergencia se ofrece en las pantallas operativas donde corresponde. **Todas** reúne la información autorizada; **En curso** limita a eventos activos; **Sin emergencia asociada** muestra las solicitudes independientes. También se puede elegir un evento por nombre.

La selección se conserva al abrir los detalles y enlaces operativos relacionados. Los accesos que anuncian un historial completo pueden abrir Todas. Un resultado vacío debe mantener la forma de cambiar o limpiar el filtro; no debe sustituirse por otra comunidad elegida sin aviso.

En móvil, el selector del encabezado ocupa el ancho disponible para mantener legible la opción elegida. Su valor no puede reducirse a una flecha sin texto reconocible.

## Mapas y ubicaciones

El mapa debe ayudar a reconocer el lugar de la decisión. La comunidad consulta su ubicación y puntos; la ONG, el origen y destino de su ayuda; la brigada, el traslado; Defensa Civil, la atención por comunidad.

Consultar un punto no equivale a modificarlo. Los formularios de ubicación exigen guardar y confirmar la elección. El punto del dispositivo, cuando la persona solicita su ubicación, se distingue de una comunidad, almacén o lugar de entrega registrado.

La pantalla completa conserva la selección y ofrece salida. Escape y el botón de cierre deben devolver la consulta y el foco al control de origen. La actualización de datos no debe cambiar innecesariamente el encuadre que la persona está usando.

El mapa conserva escala, atribución y significado de sus referencias. Un polígono administrativo, una capa histórica y un recorrido disponible son datos diferentes; no se presentan como área afectada o seguridad vial actual. Si no existe cálculo para el destino, la pantalla debe explicarlo.

## Estilo visual

La apariencia utiliza superficies claras, texto oscuro y una identidad de azul petróleo y turquesa. La tipografía Inter se comparte entre pantallas. Los títulos reconocen la tarea principal; las etiquetas nombran lo que se debe introducir; las notas secundarias explican lo necesario sin competir con la decisión.

Las listas y tablas mantienen alineadas cantidades y unidades. Los paneles agrupan información de la misma tarea y los detalles extensos se consultan cuando son necesarios. El espacio disponible se aprovecha en columnas en escritorio y se reorganiza en móvil.

Los colores de estado acompañan palabras e iconos. Su significado no puede depender de que una persona distinga solo verde, ámbar o rojo. Una espera, una incidencia y una operación completada deben conservar etiquetas diferentes.

Los controles móviles principales tienen un objetivo mínimo de cuarenta y cuatro píxeles CSS. El diseño contempla foco visible, nombres accesibles y preferencia de movimiento reducido. La evaluación completa con teléfonos físicos y lector de pantalla continúa pendiente; estos criterios no se presentan como certificación de accesibilidad.

Los valores de color, tamaños y archivos de estilo se conservan en el [anexo técnico](ANEXO_TECNICO.md#estilos-y-componentes).
