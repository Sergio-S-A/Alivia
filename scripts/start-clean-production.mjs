import { prepareCleanProduction } from '../apps/api/src/production-bootstrap.mjs';

if (process.env.RETO21_MODE !== 'operation' || !process.env.RETO21_DATA_DIR) {
  throw new Error('El arranque operativo requiere RETO21_MODE=operation y RETO21_DATA_DIR.');
}

const result = prepareCleanProduction(process.env.RETO21_DATA_DIR);
console.log(
  `Base operativa ${result.created ? 'inicializada limpia' : 'recuperada'}: ${result.users} cuenta(s) registrada(s).`,
);
await import('../apps/api/src/index.mjs');
