# Alivía

Aplicación web para seguir la entrega de ayuda humanitaria en Piura. La comunidad registra una necesidad, la ONG prepara el aporte, la brigada lo traslada y la comunidad confirma lo recibido. Defensa Civil puede consultar el avance.

## Ejecutar la demo

Usa Node.js 22. La versión utilizada para las pruebas está en `.nvmrc`.

```bash
git clone --branch desarrollo https://github.com/Sergio-S-A/Alivia.git
cd Alivia
npm ci
npm run demo
```

Abre [http://127.0.0.1:4173/login](http://127.0.0.1:4173/login). La demo genera datos ficticios en `.local/team-demo` y los conserva entre reinicios.

| Acceso | Usuario de prueba |
|---|---|
| Comunidad | `jose.ramos` |
| ONG | `pablo.rivas` |
| Brigada | `diego.salazar` |
| Defensa Civil | `ana.campos` |
| Administración | `super_admin` |

La contraseña de estas cuentas sintéticas es **`123`**. Para una primera prueba, registra el retiro y la llegada como Brigada. Después confirma la recepción como Comunidad.

En GitHub Codespaces, crea un entorno desde `desarrollo`, ejecuta `npm run demo` y abre el puerto **4173** en **Ports**. Mantén el puerto privado.

## Revisar y colaborar

Ejecuta `npm run build` y `npm test`. La suite requiere Python 3 y `pdftotext` de Poppler. Si reportas un problema, indica el perfil, la pantalla y los pasos para reproducirlo. Usa datos ficticios. Propón los cambios de código mediante un pull request a `desarrollo`.

El cliente está en `src/`, la API en `server/` y las pruebas en `tests/`. [Funcionamiento](docs/ESPECIFICACION_F1.md) · [Configuración](docs/CONFIGURACION.md) · [Cartografía y atribuciones](docs/GEOGRAFIA.md)

Proyecto del equipo DevWatch, Reto 21 de Piura Innova. Contribuciones de Sergio-S-A y fabrizzioDY.
