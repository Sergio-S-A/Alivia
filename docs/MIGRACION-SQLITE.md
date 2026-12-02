# Migrar una instalación de SQLite a PostgreSQL

Usa un respaldo de `state.sqlite` creado con `npm run db:backup`. Conserva el archivo y su manifiesto `.manifest.json` en el mismo directorio privado. El importador comprueba SHA-256, la integridad de SQLite y sus relaciones antes de transformar los datos. Si el esquema es anterior al 7, restaura el respaldo en un directorio nuevo, actualiza esa copia con la aplicación SQLite y crea otro respaldo.

## Ensayar en local

Desde la raíz, con la versión de Node indicada en `.nvmrc`, inicia los servicios de Docker Compose y prepara una base PostgreSQL nueva. Sigue la configuración de PostgreSQL y del almacén S3 local para definir `ALIVIA_DATABASE_URL` y las cuatro variables `ALIVIA_R2_*`. [Configuración de la API y del almacenamiento](API-POSTGRESQL.md)

```bash
docker compose up --detach --wait postgres s3-local
npm run db:migrate:postgres
npm run db:rehearse:sqlite
```

El último comando genera una instalación sintética aislada, imprime la ruta de su respaldo y ejecuta el diagnóstico leyendo únicamente SQLite. Usa la ruta impresa en los comandos siguientes.

```bash
respaldo=.local/sqlite-rehearsals/review-XXXXXX/snapshot.sqlite
npm run db:import:sqlite -- apply "$respaldo"
npm run db:import:sqlite -- verify "$respaldo"
npm run api:dev
```

Para diagnosticar un respaldo propio, usa `npm run db:import:sqlite -- plan "$respaldo"` antes de aplicarlo.

En [Scalar](http://127.0.0.1:4191/docs/) puedes iniciar sesión con cualquiera de las cuentas sintéticas `jose.ramos`, `pablo.rivas` o `diego.salazar` y la contraseña de práctica `123`. Con la sesión de Comunidad, consulta `GET /api/v2/receipts`, abre el detalle de la recepción y solicita el enlace firmado de su evidencia.

## Comprobar la equivalencia

- El resultado informa conteos, stock físico y reservado, cantidades solicitadas, comprometidas, retiradas y conformes, y tamaño de las evidencias. La verificación compara filas de PostgreSQL, saldos por producto, reservas por lote, custodia y orden de auditoría.
- Las cuentas operativas conservan sus contraseñas, sus nombres de acceso compatibles y sus permisos. Se vuelve a iniciar sesión después de migrar. Las invitaciones anteriores quedan en el archivo histórico y se emite un enlace nuevo si se necesita.
- Los códigos públicos de solicitud y traslado llevan al expediente migrado. Las solicitudes históricas cerradas siguen disponibles para consulta. Las propuestas, los informes anteriores y los registros de los módulos retirados se conservan en el esquema privado `migration`. La API conserva la auditoría de inventario para Administración.
- Los adjuntos se copian a claves privadas deterministas y se vuelven a leer para comprobar tamaño, tipo y SHA-256. Si falla la importación, cualquier objeto ya guardado queda en el prefijo `imported/sqlite/` y se verifica al reintentar. Los objetos existentes con contenido distinto se rechazan.

Ejecuta `verify` antes de abrir el destino para operaciones. Una segunda aplicación del mismo respaldo verifica los datos ya escritos. Un respaldo distinto, un destino con datos, un distrito sin correspondencia verificada en Piura o un usuario compartido entre dos cuentas requieren resolver la discrepancia antes de volver a aplicar.

## Revertir el ensayo

Conserva SQLite disponible mientras verificas PostgreSQL. Si el ensayo falla, detén la instancia candidata. Para comprobar que puedes volver, restaura el respaldo en un directorio nuevo y arranca la aplicación SQLite con esa copia. Sustituye la ruta si ya existe.

```bash
npm run db:restore -- "$respaldo" .local/sqlite-restore-review
RETO21_MODE=operation RETO21_DATA_DIR=.local/sqlite-restore-review npm run start
```

Comprueba el inicio de sesión y un código de seguimiento en la copia restaurada. En una futura ventana de cambio, conserva la instalación anterior y mantén en pausa las escrituras hasta validar el destino. Si PostgreSQL ya aceptó escrituras, respáldalo y concilia esos cambios antes de reabrir SQLite.
