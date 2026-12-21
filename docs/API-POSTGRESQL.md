# API de Alivía sobre PostgreSQL

El servidor Fastify atiende la aplicación web y la API unificada bajo `/api/*` en el mismo origen, sobre PostgreSQL 16 y almacenamiento privado S3/Cloudflare R2. El acceso unificado conserva la sesión por cookie `HttpOnly` y permite alternar entre las membresías activas de cada cuenta. Las consultas públicas muestran cantidades, distrito y etapa. Los destinos y comprobantes se consultan con autorización.

## Arranque local

Desde la raíz del repositorio, con la versión de Node indicada en `.nvmrc`:

```bash
npm ci
docker compose --profile desarrollo up --detach --wait postgres
export ALIVIA_DATABASE_URL=postgresql://alivia:alivia_dev@127.0.0.1:5434/alivia_dev
export ALIVIA_INVITATION_SECRET="$(openssl rand -hex 32)"
npm run db:migrate:postgres
```

Conserva la misma clave privada para firmar invitaciones entre arranques. Para crear la primera cuenta, asigna `ALIVIA_ADMIN_USERNAME`, `ALIVIA_ADMIN_NAME` y `ALIVIA_ADMIN_PASSWORD` en el entorno y ejecuta `npm run db:bootstrap:postgres`. Inicia el servicio con `npm run api:dev`. El comando de provisión requiere una base sin cuenta administrativa.

Las migraciones SQL se ejecutan en orden, dentro de una transacción, con exclusión entre dos procesos y comprobación de sus huellas SHA-256. La cuenta de base de datos que aplica migraciones necesita crear esquemas y tablas. La de ejecución necesita lectura y las mutaciones del dominio. Para la tabla de auditoría concede `SELECT`, `INSERT` y uso de su secuencia. Por seguridad, el arranque del servidor no aplica migraciones por defecto (`ALIVIA_AUTO_MIGRATE=false`); solo en entornos gestionados sin paso previo de migración puede habilitarse explícitamente `ALIVIA_AUTO_MIGRATE=true`.

## Abrir la aplicación web

Ejecuta `npm run build` y arranca con `npm run web:postgres` usando la configuración anterior. Abre [Alivía](http://127.0.0.1:4191/). El servidor atiende la web y la API en el mismo origen. Las cuentas de revisión y las operaciones de prueba deben usar una base local independiente.

Las bandejas de usuarios, solicitudes, lotes y recepciones muestran 10 filas por página y se actualizan por HTTP cada 15 segundos mientras hay conexión y la pestaña está visible. Rastreo (`/rastrear`) y Movimientos (`/movimientos`, con compatibilidad desde `/transacciones`) usan códigos públicos secuenciales en Base32 legible (`ALV-00000001`, `ENV-00000001`, extensibles a 10 caracteres) y permiten consultar etapas, cantidades y bitácora pública en hora de Perú sin iniciar sesión y preservando el anonimato de ONG, brigadas, almacenes y motivos detallados de observaciones.

## Operación vía `/api/*`

1. Inicia sesión con `POST /api/login`. El navegador conserva la cookie de sesión y las mutaciones se protegen por verificación de origen (CSRF).
2. Ejecuta comandos del dominio en `POST /api/action` con `{ type, payload }` y encabezado `X-Request-ID`. Conserva la misma referencia al reintentar el mismo envío; una operación con contenido diferente requiere otra referencia.
3. Consulta el espacio de trabajo autorizado en `GET /api/workspace?screen=<ruta>`, el estado del servicio en `GET /api/live` (sin BD) o `GET /api/health`, y el catálogo completo de rutas y comandos en [COMANDOS.md](especificacion/COMANDOS.md).

Para reproducir el escenario de revisión en otra instalación local, crea una base vacía denominada `alivia_v2_demo`, apunta `ALIVIA_DATABASE_URL` a ella, aplica las migraciones y ejecuta `npm run demo:postgres` con `ALIVIA_REVIEW_PASSWORD` definida. La semilla crea `admin_revision`, `comunidad_revision`, `ong_revision` y `brigada_revision`, e imprime el ID de un traslado que ya llegó.

## Evidencias privadas

Configura `ALIVIA_R2_ENDPOINT`, `ALIVIA_R2_BUCKET`, `ALIVIA_R2_ACCESS_KEY_ID` y `ALIVIA_R2_SECRET_ACCESS_KEY`. El endpoint de R2 es el endpoint S3 de la cuenta. Usa un bucket privado y una credencial de lectura y escritura limitada a ese bucket. Para cargas directas desde el navegador, configura en el bucket CORS del origen de la aplicación para `PUT` con el encabezado `Content-Type`. Aplica una regla de expiración al prefijo `staged/` para los archivos de cargas pendientes.

En local puedes iniciar `docker compose --profile almacenamiento-pruebas up --detach s3-local` y usar `http://127.0.0.1:58333`, el bucket `alivia-evidence` y las credenciales de prueba del Compose. El formulario comprime las fotos grandes, calcula SHA-256 y envía la evidencia al confirmar la recepción. El servidor comprueba la carga y guarda el objeto definitivo en una clave privada de solo lectura para los clientes.

## Verificación

`npm run test:postgres` requiere `ALIVIA_TEST_DATABASE_URL` de un PostgreSQL 16 local de pruebas con permiso de crear una base efímera. Agrega `ALIVIA_TEST_S3_ENDPOINT`, `ALIVIA_TEST_S3_BUCKET`, `ALIVIA_TEST_S3_ACCESS_KEY_ID` y `ALIVIA_TEST_S3_SECRET_ACCESS_KEY` para ejecutar la prueba del flujo de evidencias con el mismo almacén local. CI ejecuta PostgreSQL y S3, y exige cobertura de líneas del 85 % para los repositorios de dominio.

`npm test` ejecuta las pruebas unitarias puras de cliente y dominio. `npm run test:web:components` comprueba los componentes web. Con un servidor PostgreSQL local poblado con `npm run demo:postgres` y S3 local, puedes ejecutar `npm run test:web:postgres` indicando `ALIVIA_CHROMIUM`, `ALIVIA_REVIEW_PASSWORD` y `ALIVIA_WEB_TEST_ORIGIN` (por defecto `http://127.0.0.1:4191`).

El recorrido de navegador usa solo el origen local. Parte de una demo recién creada: la solicitud de frazadas comprueba que se pida justificar una necesidad repetida en las últimas 24 horas. Puedes aislar la prueba de desconexión sin S3 mediante `ALIVIA_WEB_CHECK=recuperacion npm run test:web:postgres`: usa otro producto, interrumpe la respuesta tras la escritura y verifica que la aplicación consulte el resultado sin repetir el envío. Ejecuta esta prueba una vez por demo limpia; los modos `comparacion`, `cierre`, `invitacion` y `flujo` prueban por separado el resto del recorrido.

Para comprobar Cloudflare R2, asigna esas cuatro variables de pruebas a un bucket privado de revisión. Da a su credencial acceso de lectura y escritura en ese bucket y permite desde `http://127.0.0.1:4191` las cargas `PUT` con `Content-Type`. Ejecuta `npm run test:r2`. La prueba exige el endpoint HTTPS oficial de R2. Comprueba CORS, carga, confirmación por huella SHA-256, descarga firmada y rechazo de una lectura sin firma. Escribe dos objetos pequeños con identificadores únicos en el bucket de revisión.

## Preparación de la actualización pública

1. Conserva una copia restaurable y ensaya la actualización sobre un entorno aislado. Usa `npm run db:migrate:postgres` de esta versión. El migrador conserva los ALV aleatorios antes de que 0012 los sustituya y registra los alias ALV y ENV de seis caracteres en 0013. Ejecutar los archivos SQL sueltos omite esa captura. Si 0012 ya se aplicó sin ella, los ALV aleatorios originales requieren una copia anterior para reconstruir su correspondencia. Una colisión de alias interrumpe la transacción.
2. La cuenta de ejecución necesita lectura de `logistics.public_code_aliases` y uso de `logistics.request_code_seq` y `logistics.dispatch_code_seq`. Comprueba `/api/health`, un ALV y un ENV históricos, el alta de una solicitud y su seguimiento. El contenedor mantiene `/api/live` en su `HEALTHCHECK` (sin despertar PostgreSQL) y el arranque comprueba la migración y los permisos de los códigos.
3. En Render u otro reverse proxy, el contenedor define `ALIVIA_TRUST_PROXY=true` por defecto; si conoces la IP o CIDR exacto del proxy, restríngelo mediante `ALIVIA_TRUST_PROXY` y verifica que el limitador distinga clientes detrás del proxy antes de abrir tráfico.
4. Completa los campos públicos `VITE_PRIVACY_*` de `.env.example` al construir la web o mediante argumentos de construcción de Docker. Confirma su contenido con el operador antes de recopilar datos reales. La consulta del distrito desde el formulario usa `POST /api/territory/locate` con el punto en el cuerpo y sin almacenamiento en caché.
