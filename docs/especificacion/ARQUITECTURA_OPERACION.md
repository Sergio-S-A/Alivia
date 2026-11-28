# Arquitectura y operación de Alivía

Alivía se organiza en una aplicación web, un servidor y una base de datos local de la instalación. La separación permite preparar una decisión en el navegador y comprobarla antes de guardarla como operación confirmada.

Este documento explica esas responsabilidades y cómo se conserva la información. Los nombres de módulos, contratos de intercambio y comandos de mantenimiento se encuentran en el [anexo técnico](ANEXO_TECNICO.md).

## Cómo se procesa una operación

La persona consulta una pantalla y prepara un formulario. El navegador envía la decisión al servidor con su sesión y la referencia del envío. El servidor comprueba quién actúa, en qué organización, con qué permiso y sobre qué datos actuales.

Después comprueba las reglas de negocio. Por ejemplo, confirmar un aporte requiere que el almacén pertenezca a la ONG y que sigan disponibles tanto el inventario como la necesidad. Una pantalla que mostraba datos válidos unos segundos antes no evita esta nueva comprobación.

Si la decisión es válida, el servidor guarda juntos sus cambios, cantidades, historia y resultado. Si falla una comprobación, revierte la operación. El navegador presenta la confirmación devuelta por el servidor; si esa respuesta se pierde, recupera el envío antes de repetir sus efectos.

```mermaid
flowchart LR
    Persona[Persona que revisa y decide] --> Navegador[Formulario de la aplicación]
    Navegador --> Servidor[Sesión, permisos y reglas]
    Servidor --> Guardado[Guardado completo de la operación]
    Guardado --> Datos[Base de datos de la instalación]
    Datos --> Resultado[Confirmación o consulta del resultado]
    Resultado --> Navegador
```

## Qué información se conserva

Las **personas y organizaciones** se registran por separado. Una vinculación determina a qué comunidad, ONG o brigada pertenece la persona y qué tareas puede ejercer. Suspender una cuenta o cambiar un responsable no elimina la identidad de quien realizó las operaciones anteriores.

La **necesidad** se conserva en una solicitud con productos, cantidades, autor y destino confirmado. Los **aportes** relacionan esa necesidad con una ONG y sus lotes reservados. La **preparación** acredita que la ONG revisó la carga; la **aceptación** relaciona su traslado con una brigada.

El **retiro, llegada y recepción** tienen registros propios. Esa separación permite explicar diferencias entre lo comprometido, lo retirado y lo recibido conforme. Incidencias, transferencias, devoluciones y pérdidas conservan el recorrido de la custodia.

Los **informes finales** guardan un corte del evento terminado. No se reconstruyen tomando los nombres, ubicaciones o saldos actuales como si fueran los del momento de cierre.

## Base de datos y guardado

La base utiliza SQLite. Es la fuente de las operaciones confirmadas; los borradores del navegador no la sustituyen. El servidor controla las relaciones entre registros y los límites de cantidades al guardar.

La referencia de operación utiliza un servicio con almacenamiento persistente. La protección transaccional de SQLite permite resolver decisiones concurrentes sobre el mismo stock, pero no demuestra por sí sola una capacidad determinada de usuarios simultáneos o una infraestructura distribuida.

Al reiniciar el servidor se conservan las operaciones y se pierden las sesiones que estaban en memoria. Las personas deben volver a ingresar. Una instalación con datos incompatibles o inválidos debe detenerse para revisión y no reemplazarse silenciosamente por una demostración.

## Consultas y actualización de las pantallas

El servidor prepara la información autorizada para la pantalla y organización consultadas. Los filtros se aplican antes de dividir listas en páginas y los resúmenes deben considerar todos los registros correspondientes, no solo los visibles en una página.

La aplicación consulta cambios periódicamente y cuando recupera foco o visibilidad. Puede reutilizar una respuesta si los datos no cambiaron, manteniendo la comprobación de acceso. La geometría detallada, los adjuntos y los informes completos se solicitan cuando se necesitan.

Esta actualización periódica no es comunicación instantánea garantizada. Si una consulta falla, debe quedar visible que la información no pudo actualizarse. Una respuesta anterior tampoco debe reemplazar una selección más reciente.

## Mapas y documentos

Leaflet presenta los mapas y las ubicaciones. La instalación conserva referencias geográficas y utiliza un proveedor de mapa base que requiere conexión. La procedencia de cada referencia es parte de su interpretación; disponer de una geometría no acredita peligro actual o acceso seguro.

Los documentos de entrega y supervisión se generan a partir de los registros autorizados, con sus cantidades y filtros. La descarga verifica el participante y el objeto correspondiente. Un archivo final conserva los datos de su corte y la identificación de práctica cuando se trata de un ejercicio.

## Instalación de trabajo y entorno de práctica

La instalación de trabajo se inicia con cuentas propias y datos registrados por sus participantes. El entorno de práctica se prepara por separado y permite al administrador gestionar simulacros. Inicializar cualquiera de ellos exige un destino nuevo para no reemplazar información existente.

La demostración histórica tiene datos y cuentas ficticias. No se copian automáticamente a una instalación limpia. El hecho de usar una referencia geográfica real en un ejercicio tampoco acredita una operación humanitaria real.

Las direcciones y credenciales de una instalación dependen de su configuración. Este documento no anuncia un servidor activo ni presenta una dirección de desarrollo como servicio público.

## Copias y restauración

La copia debe utilizar el procedimiento de respaldo de la base. Copiar solo el archivo principal de una base activa puede omitir cambios que SQLite conserva en su registro auxiliar.

Una copia recuperable se comprueba: integridad, relaciones y correspondencia con su suma de verificación. El ensayo de restauración se realiza en una ubicación nueva y privada. Comparar la restauración con la copia permite verificar lo recuperado sin reemplazar la instalación de trabajo.

Los respaldos contienen datos operativos y credenciales protegidas; no deben publicarse con la documentación. Una copia local comprobada tampoco acredita que exista una copia fuera del equipo o que se cumpla un plazo de recuperación institucional acordado.

## Responsabilidad de mantenimiento

La persona encargada de la instalación configura su origen web, almacenamiento, copias y acceso de red. La aplicación exige conexión cifrada fuera del equipo local cuando opera con cuentas propias. La configuración de certificados, servicios públicos, monitorización externa y conservación institucional de datos requiere trabajo de infraestructura.

Las herramientas de inicialización, credenciales, respaldo y restauración son procedimientos de mantenimiento. No son atribuciones logísticas añadidas a Defensa Civil, una ONG o una brigada. Sus instrucciones exactas están en el [anexo técnico](ANEXO_TECNICO.md#instalación-y-mantenimiento).
