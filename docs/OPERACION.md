# Operación de Alivía

Cualquier persona puede rastrear solicitudes (`/rastrear`) o consultar el registro público de movimientos (`/movimientos`, con compatibilidad desde `/transacciones`) sin iniciar sesión. El inicio de sesión usa usuario y contraseña. La solicitud de acceso crea una cuenta personal. La cuenta entra a su espacio principal y puede cambiar a otra organización donde tenga una membresía activa.

Las nuevas altas de Comunidades, ONG y Brigadas requieren seleccionar una provincia y un distrito de la región Piura. Cada alta se aprueba desde Administración o se habilita mediante una invitación administrativa vigente. Una cuenta pendiente puede completar su alta y consultar su estado.

1. Comunidad registra los productos que necesita y confirma el punto de entrega.
2. ONG consulta las necesidades por prioridad y antigüedad. El compromiso confirma cantidades y reserva stock en el almacén seleccionado. La ONG confirma después la preparación física.
3. Brigada asume voluntariamente el traslado, comprueba la transitabilidad y registra retiro (completo o parcial) y llegada. Si la brigada solo puede retirar una parte o el retiro resulta imposible, las unidades no retiradas se liberan automáticamente de la reserva y vuelven a figurar como faltantes para la comunidad; el envío (`ENV-...`) conserva únicamente las cantidades efectivamente retiradas. Una incidencia puede pausar el traslado. El stock y la custodia siguen ligados al registro.
4. Comunidad confirma la recepción parcial o final. La conciliación registra cantidades conformes, diferencias y evidencia autorizada. Los comprobantes pertenecen a la comunidad destinataria.

## Transparencia pública y privacidad

- **Datos públicos:** nombre de la comunidad, distrito, provincia y departamento, productos solicitados, cantidades recibidas/en curso/faltantes, etapas, códigos públicos secuenciales en Base32 legible (`ALV-00000001` / `ENV-00000001`, 8 caracteres extensibles a 10, indexados en PostgreSQL) y marcas de tiempo en hora de Perú (`America/Lima`).
- **Datos privados (anónimos):** nombres de organizaciones (ONG) y brigadas, direcciones o coordenadas de puntos de acopio y recepción, evidencias y motivos o desgloses detallados de observaciones.
- **Separación de vistas públicas:**
  - `/rastrear` y la pestaña **Necesidades** de cada solicitud muestran únicamente cobertura real en 3 estados (`Recibido`, `En curso` y `Falta`). Las unidades con observaciones o devueltas al almacén no se cuentan como recibidas y permanecen en `Falta`.
  - La pestaña **Ayudas** y el seguimiento por envío (`ENV-...`) detallan el estado operativo de cada reserva o traslado (en camino, acceso bloqueado, verificando entrega, recibido con observaciones o devuelto al almacén).
  - `/movimientos` muestra la bitácora pública cronológica de todos los pasos operativos (1 fila por producto y movimiento) con filtros por tipo (`Solicitudes`, `Reservas`, `Traslados`, `Entregas`, `Incidencias`), búsqueda, orden, rango de fechas y exportación CSV en hora de Perú bajo las mismas reglas de anonimato.

### Lectura de resultados

- **Pendientes** incluye solicitudes sin operación activa con productos por cubrir. Una entrega observada puede dejar cantidades pendientes. **En curso** requiere una reserva, traslado o verificación activa. **Completadas** exige cobertura conforme final de todos los productos.
- El resumen separa estos grupos en `requestsOpen`, `requestsInProgress` y `requestsAttended`. Solo las recepciones finales conformes aumentan `unitsDelivered` y `communitiesReached`. Las unidades verificadas en conteos parciales figuran en `unitsUnderVerification`. Los totales de organizaciones y brigadas excluyen las inactivas.
- `transactionsTotal` cuenta eventos y cada evento puede producir varias filas en Movimientos. La exportación admite hasta 5.000 filas. Si hay más, reduce el intervalo o filtra por categoría o producto. La API devuelve 422 en vez de entregar un archivo incompleto.
- Si cambia una búsqueda sin conexión, los resultados quedan pendientes hasta recuperar la conexión. Para una misma búsqueda se puede conservar la última lectura con su hora.

Las solicitudes nuevas se registran sin asignarlas a un evento. Las relaciones históricas y los comprobantes conservan sus referencias en las bases existentes. Administración consulta el diagnóstico de integridad y mantenimiento. Los cambios reiterados usan un identificador de envío y conservan la respuesta de la operación confirmada.

## Despliegue seguro sin interrupciones

- **Migraciones expand-only:** toda migración SQL en producción debe ser aditiva y no bloqueante (`CREATE TABLE IF NOT EXISTS`, índices compatibles) para aplicarse antes de reiniciar la aplicación sin bloquear registros ni operaciones en curso.
- **Drenaje y cola en proxy:** la API drena conexiones activas al recibir `SIGTERM`, el `HEALTHCHECK` comprueba `/api/live` cada 5 s y el proxy inverso retiene/reintenta peticiones entrantes durante el recambio de contenedor (`lb_try_duration 20s`).
- **Continuidad del cliente:** las lecturas seguras (`GET`) reintentan una vez ante `502`/`503`/`504` de pasarela; los envíos `POST` nunca se reintentan a ciegas, mantienen los datos escritos en pantalla y conservan recuperación idempotente por `X-Request-ID`.

[Contrato de comandos y pantallas](especificacion/COMANDOS.md) · [Continuidad operativa](CONTINUIDAD_OPERATIVA.md)
