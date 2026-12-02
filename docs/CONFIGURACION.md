# Configuración e inicio

Ejecuta los comandos desde la raíz con la versión de Node.js 22 indicada en `.nvmrc`.

```bash
npm ci
cp -n .env.example .env
npm run build
npm run sistema:inicializar -- .local/operation usuario_admin
node --env-file=.env apps/api/src/index.mjs
```

El comando de inicialización reserva el nombre de usuario y escribe un código privado de un uso en el directorio nuevo. Abre [la configuración inicial](http://127.0.0.1:4173/configuracion), introduce ese código y configura una contraseña personal. Mantén el directorio de operación y las credenciales fuera de Git. En arranques posteriores ejecuta el último comando con el mismo directorio.

`RETO21_DATA_DIR` identifica la base SQLite y sus sesiones. Utiliza almacenamiento persistente para la operación. La [plantilla de entorno](../.env.example) documenta el origen HTTP, el mapa y las copias periódicas. Utiliza HTTPS fuera de localhost.

`npm run db:backup`, `npm run db:check` y `npm run db:restore` permiten respaldar, comprobar y restaurar una instalación. Verifica cada restauración en un directorio separado antes de cambiar la instancia activa.
