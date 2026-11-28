import { resolve } from 'node:path';
import { inspectDatabase } from '../server/recovery.mjs';
import { defaultDataDirectory } from '../server/auth.mjs';
const path = process.argv[2] || resolve(defaultDataDirectory, 'state.sqlite');
console.log(JSON.stringify(inspectDatabase(path)));
