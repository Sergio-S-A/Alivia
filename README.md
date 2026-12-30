# Alivía

Alivía coordina la entrega de ayuda humanitaria en todo el Perú. Una comunidad registra lo que necesita, una ONG prepara el aporte, una brigada lo traslada y la comunidad confirma lo recibido.

[Ir a Alivía](https://alivia-peru.com/) · [Iniciar sesión](https://alivia-peru.com/login)

## Consultar o participar

Puedes hacer estas consultas sin cuenta.

- Sigue una entrega con su código. [Rastrear ayuda](https://alivia-peru.com/rastrear)
- Revisa el registro público de solicitudes, aportes y entregas. [Ver movimientos](https://alivia-peru.com/movimientos)

Si quieres participar, crea una cuenta personal. Con ella puedes acceder a los espacios donde tengas autorización. Las altas de comunidades, ONG y brigadas están disponibles en los 25 departamentos del Perú y se habilitan por aprobación o invitación. [Solicitar acceso](https://alivia-peru.com/registro)

## Probar y contribuir

Usa la versión de Node.js indicada en `.nvmrc` y PostgreSQL 16. Desde la raíz del repositorio, levanta PostgreSQL local, aplica migraciones y abre la aplicación:

```bash
npm ci
docker compose --profile desarrollo up -d --wait postgres
export ALIVIA_DATABASE_URL=postgresql://alivia:alivia_dev@127.0.0.1:5434/alivia_dev
export ALIVIA_INVITATION_SECRET="$(openssl rand -hex 32)"
npm run db:migrate:postgres
npm run build
npm run web:postgres
```

[Abrir Alivía local](http://127.0.0.1:4191/)

Para contribuir, crea una rama desde `develop` y abre tu propuesta hacia esa rama. Describe cada cambio con un mensaje del tipo `tipo(alcance): cambio verificable`.

[Guía de operación](docs/OPERACION.md) · [Guía de la API y PostgreSQL](docs/API-POSTGRESQL.md)
