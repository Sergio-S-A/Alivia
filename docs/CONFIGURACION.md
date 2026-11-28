# Configuración e inicio

La plantilla `.env.example` contiene valores de configuración que pueden publicarse con el código. El archivo `.env` contiene la configuración de una instalación concreta y está excluido de Git. Las cuentas de las personas no se configuran mediante contraseñas dentro de esos archivos.

Los comandos de esta guía se ejecutan desde el directorio `prototype`, con Node 22.16 o posterior.

Para probar la aplicación con datos sintéticos, sigue la [guía de inicio](../README.md). Esta guía corresponde a una instalación independiente con cuentas propias.

## Primera instalación con cuentas propias

Instalar las dependencias y copiar la plantilla sin sobrescribir una configuración existente:

```bash
npm ci
cp -n .env.example .env
```

La plantilla utiliza el modo `operation`, el directorio privado `.local/operation` y el acceso local por el puerto 4173. Revisar esos valores antes de iniciar. Si se cambia el puerto o dominio, `PUBLIC_ORIGIN` debe coincidir con la dirección que utilizará la persona para entrar, sin ruta ni barra final.

Solo si todavía no existe la instalación, preparar su directorio nuevo y reservar el usuario del administrador:

```bash
npm run sistema:inicializar -- .local/operation usuario_admin
```

`usuario_admin` es el nombre elegido para Superadmin, no una contraseña. El comando rechaza un directorio que ya existe y no reinicia bases anteriores. Si se eligió otra ruta para `RETO21_DATA_DIR`, utilizar exactamente esa ruta al inicializar.

El inicializador escribe un código privado de activación en `configuracion-inicial.txt`, dentro del directorio elegido. Después se compila y se sirve la aplicación:

```bash
npm run build
node --env-file=.env server/index.mjs
```

Con los valores de la plantilla, abrir [la configuración inicial](http://127.0.0.1:4173/configuracion). Introducir el código privado y elegir el nombre personal y una contraseña de entre 12 y 128 caracteres. El código sirve una sola vez y vence en siete días; no se publica ni se comparte como credencial de uso habitual.

La inicialización reserva el usuario de administrador. No crea una cuenta activa con contraseña predeterminada ni vuelve a generar el administrador en cada arranque.

## Arranques posteriores

Conservar el mismo `.env` y la misma base. No repetir el inicializador. Si el código del cliente cambió, compilarlo; después iniciar el servidor con:

```bash
node --env-file=.env server/index.mjs
```

Node carga las variables de ese archivo antes de importar el servidor. Las variables que ya estén definidas en el entorno del proceso tienen prioridad. Por eso un valor exportado por una terminal o por el alojamiento puede prevalecer sobre el escrito en `.env`.

Para compartir la instancia mediante un túnel de VS Code, establecer `PUBLIC_ORIGIN` en la dirección HTTPS pública, sin `/login` ni barra final, y reiniciar el servidor. El túnel puede reescribir `Origin` como `localhost`: se admite ese reenvío cuando llega desde la interfaz local, conserva el dominio público configurado y HTTPS en las cabeceras del proxy, y el navegador lo identifica como una solicitud del mismo origen. Las solicitudes de otros sitios siguen rechazándose. Si cambia la dirección del túnel, actualizar `PUBLIC_ORIGIN` de nuevo.

`npm start` y `npm run serve` conservan su comportamiento anterior: por sí solos no cargan el archivo de configuración del servidor. La compilación de Vite sí lee el `.env` del directorio para sus variables `VITE_*`; estas se incorporan al cliente y son públicas. Después de modificar `VITE_SHOW_PRACTICE_LABEL` hay que volver a compilar para ver el cambio.

## Cómo se crean las demás cuentas

Una vez activado, Superadmin puede emitir invitaciones, revisar incorporaciones y gestionar responsables. Comunidad, ONG y Brigada pueden solicitar su incorporación mediante una cuenta personal; el acceso de Defensa Civil requiere invitación administrativa. Cada persona elige su contraseña. La aplicación guarda hashes y sal en SQLite, sin añadir contraseñas al repositorio.

Si una cuenta activa necesita recuperar su contraseña, el operador de la instalación puede utilizar el configurador interactivo con el mismo `.env`:

```bash
node --env-file=.env scripts/configure-account.mjs
```

El configurador solicita la nueva contraseña con entrada oculta, revoca las sesiones anteriores y no concede membresías ni reactiva una cuenta de baja por sí solo.

## Entorno de práctica separado

Preparar otra base nueva, sin reemplazar la instalación de trabajo:

```bash
npm run simulacro:preparar -- .local/practica usuario_admin
```

Para utilizarla, elegir un archivo de configuración privado con estos valores en lugar de los habituales:

```dotenv
RETO21_MODE=operation
RETO21_DATA_DIR=.local/practica
PORT=4174
PUBLIC_ORIGIN=http://127.0.0.1:4174
```

El archivo puede llamarse `.env.practica` y contener el resto de opciones de la plantilla. Iniciar con `node --env-file=.env.practica server/index.mjs`. El modo de práctica lo establece la base preparada; `operation` sigue indicando uso de cuentas propias. El modo `demo` corresponde a la demostración histórica y necesita otro directorio propio.

Si se ejecutan ambas instalaciones a la vez, cada una utiliza su directorio y su puerto. `RETO21_SIMULATION_ORIGIN` permite ofrecer un enlace a la de práctica; no la inicia ni mezcla datos. Las copias periódicas también deben tener un directorio propio para cada base.

## Configuración adicional

El cálculo de recorridos por vías es opcional. `RETO21_ROUTING_URL` permite indicar la URL completa de un servicio OSRM con el perfil de transporte correspondiente, por ejemplo `https://router.project-osrm.org/route/v1/driving`. El servidor consulta ese servicio únicamente cuando una persona autorizada pulsa el botón de cálculo; envía los dos puntos mostrados. La instalación debe elegir un proveedor adecuado a su cobertura y condiciones de uso. La ubicación del dispositivo se solicita voluntariamente y no se guarda en la base.

El cálculo tiene tiempo de espera, tamaño de respuesta y caché acotados. Si el proveedor falla, las ubicaciones siguen disponibles. La transitabilidad se registra por separado y su comprobación mantiene las reglas de vigencia. Al retirar productos, el recorrido disponible y el origen se archivan; un cálculo posterior no reescribe ese registro. Sin esta variable se conservan los mapas y recorridos precargados. La búsqueda en la red local pondera la longitud de las vías y respeta sentidos y bloqueos registrados.

La [plantilla completa](../.env.example) describe copias periódicas, proveedor de mapa base, etiqueta visual de práctica e importación de credenciales legadas. Fuera de localhost, la instalación de operación exige un origen HTTPS.

Para inspeccionar o respaldar la base elegida en `.env`, se puede utilizar la misma carga explícita:

```bash
node --env-file=.env scripts/database-check.mjs
node --env-file=.env scripts/database-backup.mjs
```

La copia incluye información privada y debe conservarse fuera de Git. Los procedimientos detallados de restauración y despliegue están en el [anexo técnico](especificacion/ANEXO_TECNICO.md#instalación-y-mantenimiento).
