import { restoreDatabase } from '../apps/api/src/recovery.mjs';
const [source, directory] = process.argv.slice(2);
if (!source || !directory)
  throw new Error('Uso: npm run db:restore -- respaldo.sqlite directorio-nuevo');
console.log(`Restauración verificada: ${await restoreDatabase(source, directory)}`);
