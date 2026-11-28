import { preparePublicDemo } from '../server/public-demo.mjs';

if (process.env.RETO21_PUBLIC_DEMO !== 'true' || process.env.RETO21_MODE !== 'operation' || !process.env.RETO21_DATA_DIR)
  throw new Error('La demo pública requiere RETO21_PUBLIC_DEMO=true, RETO21_MODE=operation y su propio RETO21_DATA_DIR.');

const result = preparePublicDemo(process.env.RETO21_DATA_DIR);
console.log(`Demostración pública ${result.created ? 'preparada' : 'recuperada'}: ${result.users} cuentas con datos sintéticos.`);
await import('../server/index.mjs');
