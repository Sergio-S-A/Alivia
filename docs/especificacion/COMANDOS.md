# Contratos HTTP y pantallas

Los recursos de consulta pública se abren sin sesión. Las consultas de trabajo se filtran por organización y membresía. Administración es el único perfil autorizado para consultar diagnósticos y actividad administrativa.

| Método | Ruta                         | Uso                                                     |
| ------ | ---------------------------- | ------------------------------------------------------- |
| GET    | `/api/live`                  | Salud liviana del proceso sin consulta a base de datos  |
| GET    | `/api/health`                | Disponibilidad del servicio y PostgreSQL                |
| GET    | `/api/public-status`         | Estado de registro y disponibilidad de inicio de sesión |
| GET    | `/api/public/summary`        | Resumen público                                         |
| GET    | `/api/public/cases`          | Casos públicos paginados                                |
| GET    | `/api/public/transactions`   | Transacciones públicas en JSON o CSV                    |
| POST   | `/api/login`                 | Acceso con credenciales                                 |
| POST   | `/api/register`              | Alta personal o aceptación de invitación                |
| POST   | `/api/setup`                 | Provisión inicial del Superadministrador                |
| POST   | `/api/invitations/preview`   | Vista previa de una invitación vigente                  |
| GET    | `/api/session`               | Sesión actual                                           |
| POST   | `/api/logout`                | Cierre de la sesión actual                              |
| POST   | `/api/sessions/revoke`       | Revocación de todas las sesiones de la cuenta           |
| POST   | `/api/account/password`      | Cambio de contraseña de la cuenta y rotación de sesión  |
| GET    | `/api/workspace`             | Pantalla y datos autorizados con soporte de `ETag`      |
| GET    | `/api/admin/activity`        | Historial auditable para Superadministración            |
| GET    | `/api/admin/activity/export` | Exportación PDF/Excel de actividad administrativa       |
| GET    | `/api/diagnostics`           | Integridad, versión de PostgreSQL y migraciones         |
| POST   | `/api/action`                | Ejecución de comandos con idempotencia                  |

`GET /api/public/track/{code}` consulta un código público. El catálogo administrativo está bajo `/api/territory/`. Comunidad consulta los comprobantes de sus recepciones en `/api/receipts/{dispatchId}/acta.pdf` y `/api/receipts/{dispatchId}/manifest.xlsx`, y los actores autorizados consultan la evidencia en `/api/receipts/{dispatchId}/evidence`.

## Comandos

`POST /api/action` recibe `type` y `payload`. Requiere `X-Request-ID`. Con el mismo identificador, autor y contenido, un reintento devuelve la respuesta que se confirmó anteriormente. `X-Workspace` y `X-Operation` protegen cambios de espacio e instalación.

`SUBMIT_COMMUNITY`, `SUBMIT_NGO` y `SUBMIT_BRIGADE` requieren `administrativeArea` con un código oficial UBIGEO del Perú (25 departamentos, 196 provincias, 1,890 distritos). `COMMIT_SUPPORT` recibe el identificador y versión de la solicitud, el almacén y las cantidades por producto. Valida el saldo, los topes y la disponibilidad antes de reservar.

| Comando                        | Estado    | Implementación                                                          |
| ------------------------------ | --------- | ----------------------------------------------------------------------- |
| `ACCEPT_HANDOFF`               | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `ACCEPT_INVITATION`            | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `ACCEPT_RETURN`                | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `ADD_LOGIN_ACCESS`             | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `ADD_STOCK`                    | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `ADD_STOCK_BATCH`              | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `ADJUST_STOCK`                 | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `AMEND_REQUEST`                | Operativo | [requests](../../apps/api/src/modules/requests/repository.ts)           |
| `ARRIVE`                       | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `AUTHORIZE`                    | Denegado  | [commands](../../apps/api/src/browser/commands.ts)                      |
| `AUTHORIZE_REPLACEMENT`        | Operativo | [receipts](../../apps/api/src/modules/receipts/repository.ts)           |
| `CLAIM_DELIVERY`               | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `COMMIT_SUPPORT`               | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `CREATE_REQUEST`               | Operativo | [requests](../../apps/api/src/modules/requests/repository.ts)           |
| `DISPATCH_INCIDENT`            | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `INVITE_BRIGADE`               | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_BRIGADE_MEMBER`        | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_BRIGADE_RESPONSIBLE`   | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_COMMUNITY`             | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_MEMBER`                | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_NGO`                   | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_NGO_MEMBER`            | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_OPERATOR`              | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `INVITE_REPRESENTATIVE`        | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `MARK_LOT`                     | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `OFFER_HANDOFF`                | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `PREPARE_DELIVERY`             | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `REASSIGN_DISPATCH`            | Denegado  | [commands](../../apps/api/src/browser/commands.ts)                      |
| `RECEIVE`                      | Operativo | [receipts](../../apps/api/src/modules/receipts/repository.ts)           |
| `REQUEST_RETURN`               | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `RESOLVE_LOSS`                 | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `RESOLVE_RESERVATION`          | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `RESUME_DISPATCH`              | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `REVIEW_ADMISSION`             | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `REVIEW_BRIGADE`               | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `REVIEW_NGO`                   | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `REVOKE_INVITATION`            | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `REVOKE_NGO_INVITATION`        | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `REVOKE_OPERATOR_INVITATION`   | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `REVOKE_RESPONDER_INVITATION`  | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `SAVE_CENTER`                  | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SAVE_WAREHOUSE`               | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SET_ACCOUNT_STATE`            | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `SET_BRIGADE_ACTIVE`           | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SET_CAP`                      | Operativo | [inventory](../../apps/api/src/modules/inventory/repository.ts)         |
| `SET_CENTER_ACTIVE`            | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SET_COMMUNE_ACTIVE`           | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SET_NGO_ACTIVE`               | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SET_PRIMARY_ROLE`             | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `SET_WAREHOUSE_ACTIVE`         | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SUBMIT_BRIGADE`               | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SUBMIT_COMMUNITY`             | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SUBMIT_NGO`                   | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `SWITCH_BRIGADE`               | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `SWITCH_COMMUNITY`             | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `SWITCH_NGO`                   | Operativo | [identity](../../apps/api/src/modules/identity/repository.ts)           |
| `TRANSFER_BRIGADE_RESPONSIBLE` | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `TRANSFER_NGO_RESPONSIBLE`     | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `TRANSFER_REPRESENTATIVE`      | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_BRIGADE`               | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_BRIGADE_MEMBER`        | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_COMMUNITY`             | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_MEMBER`                | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_NGO`                   | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `UPDATE_NGO_MEMBER`            | Operativo | [organizations](../../apps/api/src/modules/organizations/repository.ts) |
| `VERIFY_ROUTE`                 | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |
| `WITHDRAW`                     | Operativo | [dispatch](../../apps/api/src/modules/dispatch/repository.ts)           |

## Pantallas

| Ruta                             | Componente             |
| -------------------------------- | ---------------------- |
| `/admin/dashboard`               | `AdminAccounts`        |
| `/admin/comunidades`             | `AdminCommunities`     |
| `/admin/ong`                     | `AdminNgos`            |
| `/admin/usuarios`                | `AdminAccounts`        |
| `/admin/brigadas`                | `AdminBrigades`        |
| `/admin/actividad`               | `AdminActivityPage`    |
| `/admin/perfil`                  | `ProfilePage`          |
| `/brigada/alta`                  | `BrigadeAdmissionPage` |
| `/comuna/brigada-alta`           | `BrigadeAdmissionPage` |
| `/ong/brigada-alta`              | `BrigadeAdmissionPage` |
| `/brigada/comunidad-alta`        | `AccountDashboard`     |
| `/brigada/ong-alta`              | `NgoAdmissionPage`     |
| `/brigada/organizacion`          | `BrigadeProfile`       |
| `/brigada/perfil`                | `ProfilePage`          |
| `/brigada/equipo`                | `BrigadeTeam`          |
| `/cuenta/dashboard`              | `AccountDashboard`     |
| `/cuenta/perfil`                 | `ProfilePage`          |
| `/comuna/alta`                   | `AccountDashboard`     |
| `/comuna/ong-alta`               | `NgoAdmissionPage`     |
| `/comuna/centros`                | `CentersPage`          |
| `/comuna/equipo`                 | `TeamPage`             |
| `/comuna/perfil`                 | `ProfilePage`          |
| `/comuna/dashboard`              | `CommunityProfile`     |
| `/comuna/solicitudes`            | `RequestsPage`         |
| `/comuna/solicitudes/nueva`      | `NewRequest`           |
| `/comuna/recepciones`            | `ReceiptsPage`         |
| `/ong/dashboard`                 | `OngDashboard`         |
| `/ong/alta`                      | `NgoAdmissionPage`     |
| `/ong/comunidad-alta`            | `AccountDashboard`     |
| `/ong/organizacion`              | `NgoProfile`           |
| `/ong/perfil`                    | `ProfilePage`          |
| `/ong/equipo`                    | `NgoTeam`              |
| `/ong/almacenes`                 | `NgoWarehouses`        |
| `/ong/solicitudes`               | `NgoRequestsPage`      |
| `/brigada/disponibles`           | `AvailablePickups`     |
| `/ong/asignaciones`              | `AssignmentsPage`      |
| `/ong/despachos`                 | `DispatchesPage`       |
| `/ong/inventario`                | `InventoryPage`        |
| `/ong/inventario/ingresos/nuevo` | `StockEntry`           |
| `/brigada/dashboard`             | `BrigadaDashboard`     |
| `/brigada/despachos`             | `BrigadeDispatches`    |
