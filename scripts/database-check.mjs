import { resolve } from 'node:path';
import { inspectDatabase } from '../apps/api/src/recovery.mjs';
import { defaultDataDirectory } from '../apps/api/src/auth.mjs';
const path = process.argv[2] || resolve(defaultDataDirectory, 'state.sqlite');
console.log(JSON.stringify(inspectDatabase(path)));
