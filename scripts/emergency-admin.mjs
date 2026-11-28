import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { openStore } from '../server/database.mjs';
import { administerEmergency } from '../server/emergencies.mjs';
import { defaultDataDirectory } from '../server/auth.mjs';
const [action, emergencyId, eventId, operator, reason, name] = process.argv.slice(2);
if (!action || !reason) throw new Error('Uso: npm run emergencia -- activate|close-assignments|finalize ID EVENTO OPERADOR "MOTIVO" ["NOMBRE"]');
const dir = defaultDataDirectory;
if (!existsSync(resolve(dir, 'state.sqlite'))) throw new Error('Selecciona una base existente mediante RETO21_DATA_DIR.');
const store = openStore(dir, { allowCreate: false });
try { console.log(JSON.stringify(store.update(d => administerEmergency(d, { action, emergencyId, eventId, operator, reason, name })))); }
finally { store.close(); }
