# Usabilidad y continuidad operativa

El trabajo con conectividad intermitente mantiene los permisos y las confirmaciones de la operación web. El conteo final de recepción se ingresa explícitamente. Se puede escribir cero y conciliar las diferencias. La solicitud separa los borradores por cuenta, comunidad, instalación y evento. Los lugares de entrega tienen una lista textual y un mapa bajo demanda.

| Disponibilidad      | Operaciones y datos                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consulta sin red    | La pestaña abierta conserva su última vista. Un aviso muestra que puede estar desactualizada y la hora de la última consulta. Después de una primera visita con red, la recarga muestra una página pública local con opción de reintento.    |
| Preparación sin red | Se pueden editar borradores en formularios ya abiertos. El envío necesita confirmación del servidor. Los borradores caducan tras siete días sin cambios al volver a abrirlos, salvo que estén vinculados a un envío pendiente.               |
| Recuperación        | La aplicación consulta por separado el resultado de un envío incierto. Si aún no hay una confirmación del servidor, el reintento usa la misma clave, el mismo contenido y su contexto original. Se conserva el borrador si hay un conflicto. |
| Conexión requerida  | Inicio y cierre de sesión, altas confirmadas, reservas, preparación operativa, retiro, llegada, recepción final, reportes vigentes y exportaciones. Los mapas externos se consultan bajo demanda.                                            |

Los borradores se guardan en IndexedDB y se reabren con la misma cuenta autorizada. Las solicitudes nuevas y sus correcciones pueden quedar pendientes cuando se corta la conexión. Al recuperar la red, comprueba el resultado y reintenta desde el formulario si el servidor aún no registró el envío. Para las demás operaciones se guarda la clave, huella y contexto del envío incierto. Su contenido y adjuntos permanecen en la pestaña. Al cerrar sesión desde la aplicación se eliminan los borradores y envíos pendientes de esa cuenta. Si el navegador bloquea IndexedDB, la aplicación usa el almacenamiento local disponible o la memoria de la pestaña.

La página pública de desconexión es el único recurso que guarda el Service Worker en su caché. Al volver la red, la aplicación consulta al servidor y comprueba los permisos antes de reabrir información de trabajo.

Las bandejas visibles se actualizan por HTTP cada 15 segundos en PostgreSQL. En SQLite pueden recibir avisos SSE cuando cambia su proyección autorizada. La pantalla conserva su edición y recupera la información por HTTP. Las actualizaciones se pausan cuando la pestaña está oculta o pierde la conexión.
