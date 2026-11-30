# Usabilidad y continuidad operativa

El trabajo con conectividad intermitente mantiene los permisos y las confirmaciones de la operación web. El conteo final de recepción se ingresa explícitamente. Se puede escribir cero y conciliar las diferencias. La solicitud separa los borradores por cuenta, comunidad, instalación y evento. Los lugares de entrega tienen una lista textual y un mapa bajo demanda.

| Disponibilidad | Operaciones y datos |
|---|---|
| Consulta sin red | La pestaña abierta conserva su última vista. Un aviso muestra que puede estar desactualizada y la hora de la última consulta. Después de una primera visita con red, la recarga muestra una página pública local con opción de reintento. |
| Preparación sin red | Se pueden editar borradores en formularios ya abiertos. El envío necesita confirmación del servidor. Los borradores caducan tras siete días sin cambios al volver a abrirlos, salvo que estén vinculados a un envío pendiente. |
| Recuperación | La aplicación consulta por separado el resultado de un envío incierto. Si aún no hay una confirmación del servidor, el reintento usa la misma clave, el mismo contenido y su contexto original. Se conserva el borrador si hay un conflicto. |
| Conexión requerida | Inicio y cierre de sesión, altas confirmadas, reservas, preparación operativa, retiro, llegada, recepción final, reportes vigentes y exportaciones. Los mapas externos se consultan bajo demanda. |

Los borradores se guardan en el navegador. Usa una cuenta personal y cierra sesión desde la aplicación en equipos compartidos. Los borradores se reabren con la misma cuenta autorizada. Por cada envío pendiente se guarda su clave, huella y contexto. El cuerpo y los adjuntos de ese envío permanecen en la pestaña. Después de cerrarla se puede comprobar el resultado. Si aún no se guardó, sólo se puede repetir desde el formulario si se reconstruye el contenido original. Si el navegador bloquea su almacenamiento, mantiene la preparación en memoria mientras la pestaña siga abierta.

La página pública de desconexión es el único recurso que guarda el Service Worker en su caché. Al volver la red, la aplicación consulta al servidor y comprueba los permisos antes de reabrir información de trabajo.

Las bandejas visibles reciben avisos SSE cuando cambia su proyección autorizada. El aviso no contiene datos operativos. La pantalla conserva su edición y recupera la información por HTTP. Si el flujo se corta, vuelve al sondeo de 15 segundos. Las pestañas ocultas y sin red cierran el flujo. El servidor limita los flujos y comparte la revisión por grupo de cuenta y pantalla.
