# Alivía

Alivía coordina la entrega de ayuda humanitaria en Piura. La comunidad registra la necesidad, la ONG compromete y prepara el aporte, la brigada lo traslada y la comunidad confirma lo recibido. Cualquiera puede consultar **Rastrear ayuda** y **Transacciones**.

## Ejecutar localmente

Usa la versión de Node.js 22 indicada en `.nvmrc`.

```bash
npm ci
npm run build
npm run sistema:inicializar -- .local/operation usuario_admin
node --env-file=.env apps/api/src/index.mjs
```

La [guía de instalación](docs/CONFIGURACION.md) explica cómo preparar `.env` y activar la primera cuenta de Administración. El acceso público está en [el puerto 4173](http://127.0.0.1:4173/).

## Desarrollar y verificar

La web usa React y Vite en [apps/web](apps/web/package.json), la API está en [apps/api](apps/api/package.json) y las funciones compartidas están en [packages/contracts](packages/contracts/package.json). La suite usa datos sintéticos. Requiere Python 3 y Poppler (`pdftotext`).

```bash
npm run lint
npm run format:check
npm run typecheck
npm run build
npm test
npm run check:docs
```

La web de referencia usa SQLite. La [API sobre PostgreSQL](docs/API-POSTGRESQL.md) se puede ejecutar y evaluar de forma independiente.

```bash
docker compose up --detach --wait postgres
ALIVIA_TEST_DATABASE_URL=postgresql://alivia:alivia_dev@127.0.0.1:5434/alivia_dev npm run check:postgres
```

El Dev Container prepara el servicio y su variable de conexión. Para trabajar con Vite, ejecuta `npm run dev` con la API activa en el puerto 4173.

[API PostgreSQL](docs/API-POSTGRESQL.md) · [Operación](docs/OPERACION.md) · [Contratos](docs/especificacion/COMANDOS.md) · [Cartografía](docs/GEOGRAFIA.md) · [Continuidad operativa](docs/CONTINUIDAD_OPERATIVA.md)

Crea cada rama de trabajo desde `desarrollo` actualizado. Describe en cada commit los cambios verificables y los contratos incompatibles. La [documentación histórica](https://github.com/Sergio-S-A/Alivia/tree/12fad270ca5fa28282bbe254af5d688bbecc1a71/docs) está disponible en la revisión anterior.

Proyecto del equipo DevWatch, Reto 21 de Piura Innova.
