# API de Alivía sobre PostgreSQL

El servidor Fastify publica el [contrato OpenAPI](http://127.0.0.1:4191/docs/json) y permite consultar y probar sus rutas desde [Scalar](http://127.0.0.1:4191/docs). Las rutas están bajo `/api/v2`. El acceso unificado conserva la sesión y permite elegir entre las membresías activas de cada cuenta. Las consultas públicas muestran cantidades, distrito y etapa. Los destinos y comprobantes se consultan con autorización.

## Arranque local

Desde la raíz del repositorio, con la versión de Node indicada en `.nvmrc`:

```bash
npm ci
docker compose up --detach --wait postgres
export ALIVIA_DATABASE_URL=postgresql://alivia:alivia_dev@127.0.0.1:5434/alivia_dev
export ALIVIA_INVITATION_SECRET="$(openssl rand -hex 32)"
npm run db:migrate:postgres
```

Conserva la misma clave privada para firmar invitaciones entre arranques. Para crear la primera cuenta, asigna `ALIVIA_ADMIN_USERNAME`, `ALIVIA_ADMIN_NAME` y `ALIVIA_ADMIN_PASSWORD` en el entorno y ejecuta `npm run db:bootstrap:postgres`. Inicia el servicio con `npm run api:dev`. El comando de provisión requiere una base sin cuenta administrativa.

Las migraciones SQL se ejecutan en orden, dentro de una transacción, con exclusión entre dos procesos y comprobación de sus huellas. La cuenta de base de datos que aplica migraciones necesita crear esquemas y tablas. La de ejecución necesita lectura y las mutaciones del dominio. Para la tabla de auditoría concede `SELECT`, `INSERT` y uso de su secuencia. Por seguridad, el arranque del servidor no aplica migraciones por defecto (`ALIVIA_AUTO_MIGRATE=false`); solo en entornos gestionados sin paso previo de migración puede habilitarse explícitamente `ALIVIA_AUTO_MIGRATE=true`.

## Abrir la aplicación web

Ejecuta `npm run build` y arranca con `npm run web:postgres` usando la configuración anterior. Abre [Alivía](http://127.0.0.1:4191/). El servidor atiende la web y la API en el mismo origen. Las cuentas de revisión y las operaciones de prueba deben usar una base local independiente.

Las bandejas de usuarios, solicitudes, lotes y recepciones muestran 10 filas por página. En PostgreSQL, las bandejas visibles se actualizan por HTTP cada 15 segundos mientras hay conexión. Rastreo y Transacciones permiten consultar las etapas y cantidades públicas sin iniciar sesión.

## Recorrer la operación

1. En Scalar, ejecuta `POST /api/v2/auth/login`. El navegador conserva la cookie de sesión para las demás llamadas a esa misma instalación.
2. Usa `GET /api/v2/requests` como ONG y compromete cantidades con `POST /api/v2/requests/{id}/commit`. Confirma la preparación. Tanto el compromiso como los cambios de inventario requieren el espacio y permiso adecuados.
3. Entra como Brigada, consulta `/api/v2/pickups` y asume la carga. Comprueba la vía, registra el retiro y la llegada.
4. Desde la Comunidad destinataria, registra una recepción parcial o final. La conciliación verifica cada producto. El acta y manifiesto quedan disponibles con la recepción final.

Cada mutación operativa usa `X-Request-ID`. Conserva esa referencia al reintentar el mismo envío. Una operación con contenido diferente requiere otra referencia. Las respuestas paginadas incluyen `page`, `pageSize`, `total` e `items`. Emplean 10 registros por defecto y permiten hasta 50.

Para reproducir el escenario de revisión en otra instalación local, crea una base vacía denominada `alivia_v2_demo`, apunta `ALIVIA_DATABASE_URL` a ella, aplica las migraciones y ejecuta `npm run demo:postgres` con `ALIVIA_REVIEW_PASSWORD` definida. La semilla crea `admin_revision`, `comunidad_revision`, `ong_revision` y `brigada_revision`, e imprime el ID de un traslado que ya llegó. Activa `ALIVIA_LOCAL_REVIEW=true` para ver [el formulario de carga](http://127.0.0.1:4191/revision/evidencias).

## Evidencias privadas

Configura `ALIVIA_R2_ENDPOINT`, `ALIVIA_R2_BUCKET`, `ALIVIA_R2_ACCESS_KEY_ID` y `ALIVIA_R2_SECRET_ACCESS_KEY`. El endpoint de R2 es el endpoint S3 de la cuenta. Usa un bucket privado y una credencial de lectura y escritura limitada a ese bucket. Para cargas directas desde el navegador, configura en el bucket CORS del origen de la aplicación para `PUT` con el encabezado `Content-Type`. Aplica una regla de expiración al prefijo `staged/` para los archivos de cargas pendientes.

En local puedes iniciar `docker compose up --detach s3-local` y usar `http://127.0.0.1:58333`, el bucket `alivia-evidence` y las credenciales de prueba del Compose. El formulario comprime las fotos grandes, calcula SHA-256, reserva un ID de evidencia y sube el archivo con la URL firmada. Incluye ese ID en `evidenceIds` al guardar la recepción. El servidor comprueba la carga y guarda el objeto definitivo en una clave privada de solo lectura para los clientes.

## Verificación

Para trasladar datos desde una instalación SQLite, consulta la [guía de migración y restauración](MIGRACION-SQLITE.md).

`npm run test:postgres` requiere `ALIVIA_TEST_DATABASE_URL` de un PostgreSQL 16 local de pruebas con permiso de crear una base efímera. Agrega `ALIVIA_TEST_S3_ENDPOINT`, `ALIVIA_TEST_S3_BUCKET`, `ALIVIA_TEST_S3_ACCESS_KEY_ID` y `ALIVIA_TEST_S3_SECRET_ACCESS_KEY` para ejecutar la prueba del flujo de evidencias con el mismo almacén local. CI ejecuta PostgreSQL y S3, y exige cobertura de líneas del 85 % para los repositorios de dominio.

`npm run test:web:components` comprueba el rastreo público. Con dos servicios locales cargados desde el mismo [fixture sintético](../apps/api/test/fixtures/sqlite-review.mjs), ejecuta `npm run test:web:postgres`. Indica la ruta a Chromium en `ALIVIA_CHROMIUM`, el origen PostgreSQL de pruebas en `ALIVIA_WEB_TEST_ORIGIN` (4196 por defecto) y la referencia SQLite en `ALIVIA_WEB_REFERENCE_ORIGIN` (4179 por defecto). La prueba escribe en la instancia PostgreSQL y requiere S3 local para la evidencia.

Para comprobar Cloudflare R2, asigna esas cuatro variables de pruebas a un bucket privado de revisión. Da a su credencial acceso de lectura y escritura en ese bucket y permite desde `http://127.0.0.1:4191` las cargas `PUT` con `Content-Type`. Ejecuta `npm run test:r2`. La prueba exige el endpoint HTTPS oficial de R2. Comprueba CORS, carga, confirmación por huella SHA-256, descarga firmada y rechazo de una lectura sin firma. Escribe dos objetos pequeños con identificadores únicos en el bucket de revisión.
