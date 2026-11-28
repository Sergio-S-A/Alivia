# Referencia técnica de operaciones y pantallas

Esta referencia está dirigida a integración y mantenimiento. Enumera las operaciones reconocidas por el servidor y las pantallas del cliente. Los permisos y efectos se explican en las reglas y casos de uso; los campos técnicos se definen aquí para contrastarlos con los validadores. Las rutas HTTP completas y el significado de sus parámetros se consultan en el [anexo técnico](ANEXO_TECNICO.md#referencia-de-intercambio-con-el-servidor).

## Comandos de POST /api/action

| Comando | Familia | Estado | Declaración / contrato |
|---|---|---|---|
| `ACCEPT_HANDOFF` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:40](../../server/validation.mjs) |
| `ACCEPT_INVITATION` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `ACCEPT_RETURN` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:42](../../server/validation.mjs) |
| `ADD_LOGIN_ACCESS` | T01 | Implementado; exige permisos y estado | [server/identity-access.mjs:91](../../server/identity-access.mjs) |
| `ADD_STOCK` | T08 | Implementado; exige permisos y estado | [server/validation.mjs:22](../../server/validation.mjs) |
| `ADJUST_STOCK` | T08 | Implementado; exige permisos y estado | [server/validation.mjs:23](../../server/validation.mjs) |
| `AMEND_REQUEST` | T06 | Implementado; exige permisos y estado | [server/validation.mjs:21](../../server/validation.mjs) |
| `ARRIVE` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:36](../../server/validation.mjs) |
| `AUTHORIZE` | T11 | Retirado: rechazo 403 | [server/validation.mjs:32](../../server/validation.mjs) |
| `AUTHORIZE_REPLACEMENT` | T06 | Implementado; exige permisos y estado | [server/validation.mjs:45](../../server/validation.mjs) |
| `CLAIM_DELIVERY` | T09 | Implementado; exige permisos y estado | [server/actor-choice.mjs:8](../../server/actor-choice.mjs); [server/validation.mjs:31](../../server/validation.mjs) |
| `CLOSE_EMERGENCY_ASSIGNMENTS` | T05 | Implementado; exige permisos y estado | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `COMMIT_SUPPORT` | T09 | Implementado; exige permisos y estado | [server/actor-choice.mjs:8](../../server/actor-choice.mjs); [server/validation.mjs:29](../../server/validation.mjs) |
| `CREATE_EMERGENCY` | T05 | Implementado; exige permisos y estado | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `CREATE_REQUEST` | T06 | Implementado; exige permisos y estado | [server/validation.mjs:20](../../server/validation.mjs) |
| `DECIDE_PROPOSAL` | T07 | Implementado; exige permisos y estado | [server/validation.mjs:27](../../server/validation.mjs) |
| `DISPATCH_INCIDENT` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:37](../../server/validation.mjs) |
| `FINALIZE_EMERGENCY` | T05 | Implementado; exige permisos y estado | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `INVITE_BRIGADE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `INVITE_BRIGADE_MEMBER` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `INVITE_BRIGADE_RESPONSIBLE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `INVITE_COMMUNITY` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `INVITE_MEMBER` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `INVITE_NGO` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `INVITE_NGO_MEMBER` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `INVITE_REPRESENTATIVE` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `INVITE_SUPERVISOR` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `MARK_LOT` | T08 | Implementado; exige permisos y estado | [server/inventory.mjs:4](../../server/inventory.mjs); [server/validation.mjs:25](../../server/validation.mjs) |
| `OFFER_HANDOFF` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:39](../../server/validation.mjs) |
| `PREPARE_DELIVERY` | T09 | Implementado; exige permisos y estado | [server/actor-choice.mjs:8](../../server/actor-choice.mjs); [server/validation.mjs:30](../../server/validation.mjs) |
| `REASSIGN_DISPATCH` | T11 | Retirado: rechazo 403 | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:33](../../server/validation.mjs) |
| `REASSIGN_EMERGENCY` | T11 | Retirado: rechazo 403 | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `RECEIVE` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:44](../../server/validation.mjs) |
| `RECONSIDER_PROPOSAL` | T07 | Implementado; exige permisos y estado | [server/validation.mjs:28](../../server/validation.mjs) |
| `REQUEST_RETURN` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:41](../../server/validation.mjs) |
| `RESOLVE_LOSS` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:43](../../server/validation.mjs) |
| `RESOLVE_RESERVATION` | T08 | Implementado; exige permisos y estado | [server/inventory.mjs:4](../../server/inventory.mjs); [server/validation.mjs:26](../../server/validation.mjs) |
| `RESUME_DISPATCH` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:38](../../server/validation.mjs) |
| `REVIEW_ADMISSION` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `REVIEW_BRIGADE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `REVIEW_NGO` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `REVOKE_INVITATION` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `REVOKE_NGO_INVITATION` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `REVOKE_RESPONDER_INVITATION` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `REVOKE_SUPERVISION_ACCESS` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `SAVE_CENTER` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `SAVE_WAREHOUSE` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `SET_ACCOUNT_STATE` | T01 | Implementado; exige permisos y estado | [server/identity-access.mjs:91](../../server/identity-access.mjs) |
| `SET_BRIGADE_ACTIVE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `SET_CAP` | T08 | Implementado; exige permisos y estado | [server/inventory.mjs:4](../../server/inventory.mjs); [server/validation.mjs:24](../../server/validation.mjs) |
| `SET_CENTER_ACTIVE` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `SET_COORDINATION_ACCESS` | T11 | Retirado: rechazo 403 | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `SET_WAREHOUSE_ACTIVE` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `SUBMIT_BRIGADE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `SUBMIT_COMMUNITY` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `SUBMIT_NGO` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `SWITCH_BRIGADE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `SWITCH_COMMUNITY` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `SWITCH_NGO` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `SWITCH_SUPERVISION` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `TRANSFER_BRIGADE_RESPONSIBLE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `TRANSFER_NGO_RESPONSIBLE` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `TRANSFER_REPRESENTATIVE` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `UPDATE_BRIGADE` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `UPDATE_BRIGADE_MEMBER` | T04 | Implementado; exige permisos y estado | [server/responders.mjs:96](../../server/responders.mjs) |
| `UPDATE_COMMUNITY` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `UPDATE_EMERGENCY` | T05 | Implementado; exige permisos y estado | [server/emergency-operations.mjs:6](../../server/emergency-operations.mjs) |
| `UPDATE_MEMBER` | T02 | Implementado; exige permisos y estado | [server/communities.mjs:157](../../server/communities.mjs) |
| `UPDATE_NGO` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `UPDATE_NGO_MEMBER` | T03 | Implementado; exige permisos y estado | [server/ngos.mjs:76](../../server/ngos.mjs) |
| `VERIFY_ROUTE` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:35](../../server/validation.mjs) |
| `WITHDRAW` | T10 | Implementado; exige permisos y estado | [server/transport.mjs:5](../../server/transport.mjs); [server/validation.mjs:34](../../server/validation.mjs) |

La familia enlaza fuentes, pruebas, CU, RF y RN en [trazabilidad.json](trazabilidad.json). Un comando con declaración de validación sigue sujeto a reglas de dominio; aceptar un campo de entrada no concede permiso. Otros endpoints (registro, login, invitaciones, documentos) se describen en [arquitectura](ARQUITECTURA_OPERACION.md).

## Esquemas de entrada logísticos

Declaraciones literales de validation.mjs. `...base` añade id; optional admite ausencia, nullable admite null, quantity es entero 0–1 000 000 000, positive es >0, identifier usa alfanumérico/guion/guion bajo (1–100). `lines` y `receiptLines` tienen validaciones por producto y conciliación adicionales. Los campos no declarados se rechazan.

### CREATE_REQUEST

```javascript
{ emergencyId: optional(nullable(identifier)), centerId: optional(nullable(identifier)), destinationConfirmed: optional(boolean), destinationVersion: optional(positive), population: nullable(positive), situation: text(4000), justification: optional(text(4000, 0)), lines, duplicateReason: optional(reason) }
```

### AMEND_REQUEST

```javascript
{ ...base, version: positive, population: nullable(positive), situation: text(4000), justification: optional(text(4000, 0)), lines, reason }
```

### ADD_STOCK

```javascript
{ productId: identifier, warehouseId: identifier, quantity: positive, unit: optional(text(100)), batch: optional(text(200, 0)), expiry: optional(nullable(text(10))), cap: optional(nullable(positive)) }
```

### ADJUST_STOCK

```javascript
{ ...base, delta: v => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= 1000000000, reason }
```

### SET_CAP

```javascript
{ productId: identifier, cap: nullable(positive), reason }
```

### MARK_LOT

```javascript
{ ...base, condition: oneOf('APTO', 'CUARENTENA', 'DANADO', 'VENCIDO'), physical: optional(quantity), reason }
```

### RESOLVE_RESERVATION

```javascript
{ ...base, mode: oneOf('RELEASE', 'SUBSTITUTE'), reason }
```

### DECIDE_PROPOSAL

```javascript
{ ...base, reject: optional(boolean), lines: optional(lines), reason: optional(text(2000, 0)), rejectionKind: optional(oneOf('TEMPORAL', 'PERMANENTE')), retryMinutes: optional(v => positive(v) && v <= 10080) }
```

### RECONSIDER_PROPOSAL

```javascript
{ ...base, reason }
```

### COMMIT_SUPPORT

```javascript
{ ...base, version: positive, warehouseId: identifier, lines }
```

### PREPARE_DELIVERY

```javascript
{ ...base, confirmed: boolean, version: quantity }
```

### CLAIM_DELIVERY

```javascript
{ ...base, version: quantity, capacityConfirmed: boolean }
```

### AUTHORIZE

```javascript
{ ...base, brigadeId: optional(identifier) }
```

### REASSIGN_DISPATCH

```javascript
{ ...base, brigadeId: identifier, reason }
```

### WITHDRAW

```javascript
{ ...base, complete: optional(boolean), lines: optional(lines), reason: optional(reason) }
```

### VERIFY_ROUTE

```javascript
{ ...base, available: boolean, source: reason, location: text(300) }
```

### ARRIVE

```javascript
{ ...base, complete: optional(boolean), location: optional(text(300)) }
```

### DISPATCH_INCIDENT

```javascript
{ ...base, kind: oneOf('RUTA_BLOQUEADA', 'INTERRUPCION', 'ENTREGA_FALLIDA', 'RETIRO_IMPOSIBLE'), reason, location: text(300) }
```

### RESUME_DISPATCH

```javascript
{ ...base, reason, location: text(300) }
```

### OFFER_HANDOFF

```javascript
{ ...base, brigadeId: identifier, reason, location: text(300) }
```

### ACCEPT_HANDOFF

```javascript
{ ...base, reason, location: text(300) }
```

### REQUEST_RETURN

```javascript
{ ...base, lines, reason, location: text(300) }
```

### ACCEPT_RETURN

```javascript
{ ...base, reason }
```

### RESOLVE_LOSS

```javascript
{ ...base, lines, reason, location: text(300) }
```

### RECEIVE

```javascript
{ ...base, lines: receiptLines, final: optional(boolean), version: optional(quantity), observation: optional(text(4000, 0)), evidence: optional(evidence) }
```

### AUTHORIZE_REPLACEMENT

```javascript
{ ...base, reason, version: positive }
```

## Campos de administración y organizaciones

Estas son las declaraciones exactas de campos permitidos de cada módulo; las obligaciones de valor, versiones y permisos se aplican en sus ramas de comando. En ternarias la lista depende del tipo. Con identidad nueva recipientKey es username; email se conserva para instalaciones legadas. No se debe enviar el objeto de lectura completo como payload.

### communities

```javascript
// línea 114
fieldsOnly(body, ['name', 'username', 'accessType', 'password', 'invitationToken']);
// línea 129
fieldsOnly(body, ['name', 'email', 'password', 'invitationToken']);
// línea 144
fieldsOnly(body, ['token', 'name', 'password']);
// línea 162
fieldsOnly(body, ['name', 'zone', 'population', 'position', 'reference', 'locationConfirmed', 'administrativeArea']);
// línea 180
requireRole(user, 'ADMIN'); fieldsOnly(body, ['id', 'approve', 'reason']);
// línea 194
fieldsOnly(body, type === 'INVITE_REPRESENTATIVE' ? [recipientKey, 'communeId', 'reason'] : [recipientKey, 'permissions']);
// línea 215
if (type === 'ACCEPT_INVITATION') { fieldsOnly(body, ['token']); return acceptInvitation(d, user, body.token); }
// línea 217
fieldsOnly(body, ['id']); const invite = d.invitations.find(i => i.id === body.id);
// línea 224
fieldsOnly(body, ['communeId']); const membership = d.memberships.find(m => m.userId === user.id && m.communeId === body.communeId && m.active);
// línea 230
requireRole(user, 'ADMIN'); fieldsOnly(body, ['communeId', 'membershipId', 'version', 'reason']);
// línea 238
requireCommunityPermission(d, user, 'members'); fieldsOnly(body, ['id', 'version', 'active', 'permissions']);
// línea 255
requireCommunityPermission(d, user, 'representative'); fieldsOnly(body, ['version', 'name', 'zone', 'population', 'position', 'reference', 'locationConfirmed', 'administrativeArea']);
// línea 264
requireCommunityPermission(d, user, 'centers'); fieldsOnly(body, ['id', 'version', 'name', 'function', 'position', 'reference', 'locationConfirmed']);
// línea 279
requireCommunityPermission(d, user, 'centers'); fieldsOnly(body, ['id', 'version', 'active']);
```

### ngos

```javascript
// línea 81
only(body, ['name', 'zone', 'contact']);
// línea 99
requireRole(user, 'ADMIN'); only(body, ['id', 'approve', 'reason']);
// línea 110
only(body, type === 'INVITE_NGO' ? [recipientKey] : [recipientKey, 'permissions']);
// línea 124
only(body, ['id']); const invite = d.ngoInvitations.find(i => i.id === body.id);
// línea 131
only(body, ['ngoId']); if (!d.ngoMemberships.some(m => m.userId === user.id && m.ngoId === body.ngoId && m.active)) fail('No perteneces a esta ONG.', 403);
// línea 135
const actor = requireNgoPermission(d, user, 'members'); only(body, ['id', 'version', 'permissions', 'active']);
// línea 150
requireRole(user, 'ADMIN'); only(body, ['ngoId', 'membershipId', 'version', 'reason']);
// línea 163
requireNgoPermission(d, user, 'responsible'); only(body, ['name', 'zone', 'contact', 'version']);
// línea 173
only(body, type === 'SAVE_WAREHOUSE' ? ['id', 'version', 'name', 'position', 'reference', 'locationConfirmed'] : ['id', 'version', 'active']);
```

### responders

```javascript
// línea 100
assertPersonalAccess(d, user, 'BRI'); only(body, ['name', 'zone', 'contact', 'administrativeArea']);
// línea 119
requireRole(user, 'ADMIN'); only(body, ['id', 'approve', 'reason']);
// línea 132
only(body, [recipientKey, ...(memberInvite ? ['permissions'] : succession ? ['brigadeId', 'reason'] : [])]);
// línea 155
only(body, ['id']); const invite = d.responderInvitations.find(i => i.id === body.id);
// línea 162
only(body, type === 'SWITCH_BRIGADE' ? ['brigadeId'] : []);
// línea 168
const actor = requireBrigadePermission(d, user, 'members'); only(body, ['id', 'version', 'active', 'permissions']);
// línea 184
requireRole(user, 'ADMIN'); only(body, ['brigadeId', 'membershipId', 'version', 'reason']);
// línea 192
only(body, type === 'UPDATE_BRIGADE' ? ['version', 'name', 'zone', 'contact', 'administrativeArea'] : ['id', 'version', 'active', 'reason']);
// línea 214
requireRole(user, 'ADMIN'); only(body, ['id', 'version', 'reason']);
```

### identity-access

```javascript
const keys = type === 'ADD_LOGIN_ACCESS' ? ['accessType', 'username'] : ['id', 'version', 'state', 'reason'];
```

### emergency-operations

```javascript
// línea 60
only(body, ['name', 'hazardType', 'description', 'scope', 'districts', 'location', 'source', 'informationStatus', 'communityIds']);
// línea 70
only(body, ['id', 'version', 'name', 'hazardType', 'description', 'scope', 'districts', 'location', 'source', 'informationStatus', 'communityIds', 'reason']);
// línea 79
only(body, ['id', 'version', 'reason']);
```

## Pantallas estáticas reconocidas

El acceso efectivo depende de rol, membresías y estado; no todas aparecen en el menú. Las rutas de DC de creación no conceden coordinación: servidor deniega escrituras.

| Ruta | Componente |
|---|---|
| `/admin/emergencias` | `EmergenciesPage` |
| `/defensa-civil/emergencias` | `EmergenciesPage` |
| `/admin/emergencias/nueva` | `NewEmergency` |
| `/defensa-civil/emergencias/nueva` | `NewEmergency` |
| `/admin/dashboard` | `AdminAccounts` |
| `/admin/comunidades` | `AdminCommunities` |
| `/admin/ong` | `AdminNgos` |
| `/admin/usuarios` | `AdminAccounts` |
| `/admin/brigadas` | `AdminBrigades` |
| `/brigada/alta` | `BrigadeAdmissionPage` |
| `/comuna/brigada-alta` | `BrigadeAdmissionPage` |
| `/ong/brigada-alta` | `BrigadeAdmissionPage` |
| `/defensa-civil/brigada-alta` | `BrigadeAdmissionPage` |
| `/brigada/comunidad-alta` | `AccountDashboard` |
| `/defensa-civil/comunidad-alta` | `AccountDashboard` |
| `/brigada/ong-alta` | `NgoAdmissionPage` |
| `/defensa-civil/ong-alta` | `NgoAdmissionPage` |
| `/brigada/organizacion` | `BrigadeProfile` |
| `/brigada/equipo` | `BrigadeTeam` |
| `/cuenta/dashboard` | `AccountDashboard` |
| `/comuna/alta` | `AccountDashboard` |
| `/comuna/ong-alta` | `NgoAdmissionPage` |
| `/comuna/centros` | `CentersPage` |
| `/comuna/equipo` | `TeamPage` |
| `/comuna/dashboard` | `CommunityProfile` |
| `/comuna/solicitudes` | `RequestsPage` |
| `/comuna/solicitudes/nueva` | `NewRequest` |
| `/comuna/recepciones` | `ReceiptsPage` |
| `/ong/dashboard` | `OngDashboard` |
| `/ong/alta` | `NgoAdmissionPage` |
| `/ong/comunidad-alta` | `AccountDashboard` |
| `/ong/organizacion` | `NgoProfile` |
| `/ong/equipo` | `NgoTeam` |
| `/ong/almacenes` | `NgoWarehouses` |
| `/ong/propuestas` | `ProposalsPage` |
| `/ong/solicitudes` | `NgoRequestsPage` |
| `/brigada/disponibles` | `AvailablePickups` |
| `/ong/asignaciones` | `AssignmentsPage` |
| `/ong/despachos` | `DispatchesPage` |
| `/ong/inventario` | `InventoryPage` |
| `/ong/inventario/ingresos/nuevo` | `StockEntry` |
| `/brigada/dashboard` | `BrigadaDashboard` |
| `/brigada/despachos` | `BrigadeDispatches` |
| `/defensa-civil/dashboard` | `DefensaDashboard` |
| `/defensa-civil/mapa` | `DefensaDashboard` |
| `/defensa-civil/entregas` | `DeliveredAid` |
| `/defensa-civil/brechas` | `GapsPage` |
| `/defensa-civil/informes` | `ReportsPage` |

## Rutas dinámicas y públicas

- Públicas: `/`, `/login`, `/registro`, `/configuracion`, `/invitacion`; el servidor conserva fallback SPA y controles de acceso de API.
- Detalle de simulacro: `/admin/emergencias/:id` y consulta compatible `/defensa-civil/emergencias/:id`.
- Comunidad: `/comuna/solicitudes/:id`, `/comuna/recepciones/:id`; alias `/comuna/comunidad` redirige a `/comuna/dashboard`.
- ONG: `/ong/solicitudes/:id`, `/ong/propuestas/:id`, `/ong/asignaciones/:id`, `/ong/despachos/:id`, `/ong/inventario/productos/:id`.
- Brigada: `/brigada/despachos/:id`.
- DC: `/defensa-civil/informes/:id`; `/defensa-civil/mapa` es acceso compatible al inicio.
- `/acceso-denegado` muestra acceso restringido sin entregar datos de otro rol.

## Exportaciones HTTP exactas

- Comunidad: `GET /api/receipts/:dispatchId/manifest.xlsx` y `GET /api/receipts/:dispatchId/acta.pdf`, solo recepción final de su comunidad.
- Evidencia: `GET /api/receipts/:dispatchId/evidence`, identifica el traslado, con acceso de la comunidad destinataria.
- DC: `GET /api/defensa/reports/:kind/:id.pdf` con kind community/receipt/route/final; `GET /api/defensa/routes.xlsx`.
- Filtrado y autorización se aplican antes de generar; nombre del archivo descargado no es necesariamente nombre del endpoint.

Verificación de completitud: `node scripts/check-f1-documentation.mjs`. El verificador falla si aparece/desaparece un comando, falta una pantalla estática o quedan identificadores/referencias sin trazabilidad.
