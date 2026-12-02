# Contratos HTTP y pantallas

Los recursos de consulta pública se abren sin sesión. Las consultas de trabajo se filtran por organización y membresía. Administración es el único perfil autorizado para consultar diagnósticos.

| Método | Ruta                       | Uso                                                     |
| ------ | -------------------------- | ------------------------------------------------------- |
| GET    | `/api/health`              | Disponibilidad del servicio                             |
| GET    | `/api/public-status`       | Estado de registro y disponibilidad de inicio de sesión |
| GET    | `/api/public/summary`      | Resumen público                                         |
| GET    | `/api/public/cases`        | Casos públicos paginados                                |
| GET    | `/api/public/transactions` | Transacciones públicas en JSON o CSV                    |
| POST   | `/api/login`               | Acceso con credenciales                                 |
| POST   | `/api/register`            | Alta personal o aceptación de invitación                |
| POST   | `/api/invitations/preview` | Vista previa de una invitación vigente                  |
| GET    | `/api/session`             | Sesión actual                                           |
| GET    | `/api/workspace`           | Pantalla y datos autorizados                            |
| GET    | `/api/workspace-events`    | Eventos de actualización del espacio                    |
| GET    | `/api/diagnostics`         | Integridad y mantenimiento para Administración          |
| POST   | `/api/action`              | Ejecución de comandos con idempotencia                  |

`GET /api/public/track/{code}` consulta un código público. El catálogo administrativo está bajo `/api/territory/`. Comunidad consulta los comprobantes de sus recepciones en `/api/receipts/{dispatchId}/acta.pdf` y `/api/receipts/{dispatchId}/manifest.xlsx`.

## Comandos

`POST /api/action` recibe `type` y `payload`. Requiere `X-Request-ID`. Con el mismo identificador, autor y contenido, un reintento devuelve la respuesta que se confirmó anteriormente. `X-Workspace` y `X-Operation` protegen cambios de espacio e instalación.

`SUBMIT_COMMUNITY`, `SUBMIT_NGO` y `SUBMIT_BRIGADE` requieren `administrativeArea` con un código oficial de Piura. `COMMIT_SUPPORT` recibe el identificador y versión de la solicitud, el almacén y las cantidades por producto. Valida el saldo, los topes y la disponibilidad antes de reservar.

| Comando                        | Estado    | Implementación                                            |
| ------------------------------ | --------- | --------------------------------------------------------- |
| `ACCEPT_HANDOFF`               | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `ACCEPT_INVITATION`            | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `ACCEPT_RETURN`                | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `ADD_LOGIN_ACCESS`             | Operativo | [identity-access](../../apps/api/src/identity-access.mjs) |
| `ADD_STOCK`                    | Operativo | [validation](../../apps/api/src/validation.mjs)           |
| `ADJUST_STOCK`                 | Operativo | [validation](../../apps/api/src/validation.mjs)           |
| `AMEND_REQUEST`                | Operativo | [validation](../../apps/api/src/validation.mjs)           |
| `ARRIVE`                       | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `AUTHORIZE`                    | Denegado  | [validation](../../apps/api/src/validation.mjs)           |
| `AUTHORIZE_REPLACEMENT`        | Operativo | [validation](../../apps/api/src/validation.mjs)           |
| `CLAIM_DELIVERY`               | Operativo | [actor-choice](../../apps/api/src/actor-choice.mjs)       |
| `COMMIT_SUPPORT`               | Operativo | [actor-choice](../../apps/api/src/actor-choice.mjs)       |
| `CREATE_REQUEST`               | Operativo | [validation](../../apps/api/src/validation.mjs)           |
| `DISPATCH_INCIDENT`            | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `INVITE_BRIGADE`               | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `INVITE_BRIGADE_MEMBER`        | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `INVITE_BRIGADE_RESPONSIBLE`   | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `INVITE_COMMUNITY`             | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `INVITE_MEMBER`                | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `INVITE_NGO`                   | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `INVITE_NGO_MEMBER`            | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `INVITE_REPRESENTATIVE`        | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `MARK_LOT`                     | Operativo | [inventory](../../apps/api/src/inventory.mjs)             |
| `OFFER_HANDOFF`                | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `PREPARE_DELIVERY`             | Operativo | [actor-choice](../../apps/api/src/actor-choice.mjs)       |
| `REASSIGN_DISPATCH`            | Denegado  | [transport](../../apps/api/src/transport.mjs)             |
| `RECEIVE`                      | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `REQUEST_RETURN`               | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `RESOLVE_LOSS`                 | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `RESOLVE_RESERVATION`          | Operativo | [inventory](../../apps/api/src/inventory.mjs)             |
| `RESUME_DISPATCH`              | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `REVIEW_ADMISSION`             | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `REVIEW_BRIGADE`               | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `REVIEW_NGO`                   | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `REVOKE_INVITATION`            | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `REVOKE_NGO_INVITATION`        | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `REVOKE_RESPONDER_INVITATION`  | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `SAVE_CENTER`                  | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `SAVE_WAREHOUSE`               | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `SET_ACCOUNT_STATE`            | Operativo | [identity-access](../../apps/api/src/identity-access.mjs) |
| `SET_BRIGADE_ACTIVE`           | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `SET_CAP`                      | Operativo | [inventory](../../apps/api/src/inventory.mjs)             |
| `SET_CENTER_ACTIVE`            | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `SET_COMMUNE_ACTIVE`           | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `SET_NGO_ACTIVE`               | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `SET_PRIMARY_ROLE`             | Operativo | [identity-access](../../apps/api/src/identity-access.mjs) |
| `SET_WAREHOUSE_ACTIVE`         | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `SUBMIT_BRIGADE`               | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `SUBMIT_COMMUNITY`             | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `SUBMIT_NGO`                   | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `SWITCH_BRIGADE`               | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `SWITCH_COMMUNITY`             | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `SWITCH_NGO`                   | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `TRANSFER_BRIGADE_RESPONSIBLE` | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `TRANSFER_NGO_RESPONSIBLE`     | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `TRANSFER_REPRESENTATIVE`      | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `UPDATE_BRIGADE`               | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `UPDATE_BRIGADE_MEMBER`        | Operativo | [responders](../../apps/api/src/responders.mjs)           |
| `UPDATE_COMMUNITY`             | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `UPDATE_MEMBER`                | Operativo | [communities](../../apps/api/src/communities.mjs)         |
| `UPDATE_NGO`                   | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `UPDATE_NGO_MEMBER`            | Operativo | [ngos](../../apps/api/src/ngos.mjs)                       |
| `VERIFY_ROUTE`                 | Operativo | [transport](../../apps/api/src/transport.mjs)             |
| `WITHDRAW`                     | Operativo | [transport](../../apps/api/src/transport.mjs)             |

## Pantallas

| Ruta                             | Componente             |
| -------------------------------- | ---------------------- |
| `/admin/dashboard`               | `AdminAccounts`        |
| `/admin/comunidades`             | `AdminCommunities`     |
| `/admin/ong`                     | `AdminNgos`            |
| `/admin/usuarios`                | `AdminAccounts`        |
| `/admin/brigadas`                | `AdminBrigades`        |
| `/admin/actividad`               | `AdminActivityPage`    |
| `/brigada/alta`                  | `BrigadeAdmissionPage` |
| `/comuna/brigada-alta`           | `BrigadeAdmissionPage` |
| `/ong/brigada-alta`              | `BrigadeAdmissionPage` |
| `/brigada/comunidad-alta`        | `AccountDashboard`     |
| `/brigada/ong-alta`              | `NgoAdmissionPage`     |
| `/brigada/organizacion`          | `BrigadeProfile`       |
| `/brigada/perfil`                | `ProfilePage`          |
| `/brigada/equipo`                | `BrigadeTeam`          |
| `/cuenta/dashboard`              | `AccountDashboard`     |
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
