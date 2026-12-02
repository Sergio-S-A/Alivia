import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const inventory = read('docs/especificacion/COMANDOS.md');
const modules = [
  'actor-choice',
  'communities',
  'identity-access',
  'inventory',
  'ngos',
  'responders',
  'transport',
];
const commands = new Set();
for (const name of modules) {
  const source = read('apps/api/src/' + name + '.mjs');
  for (const set of source.matchAll(/export const \w+Commands = new Set\(\[([\s\S]*?)\]\)/g))
    for (const command of set[1].matchAll(/'([A-Z_]+)'/g)) commands.add(command[1]);
}
for (const command of read('apps/api/src/validation.mjs').matchAll(/^ {2}([A-Z_]+): \{/gm))
  commands.add(command[1]);
const documentedCommands = [...inventory.matchAll(/^\| `([A-Z_]+)`\s+\|/gm)].map(
  (match) => match[1],
);
assert.deepEqual(
  documentedCommands.sort(),
  [...commands].sort(),
  'Actualiza el inventario de comandos HTTP.',
);

const app = ts.createSourceFile(
  'App.tsx',
  read('apps/web/src/App.tsx'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const screens = [];
function visit(node) {
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText(app) === 'screenPages' &&
    node.initializer &&
    ts.isObjectLiteralExpression(node.initializer)
  )
    for (const property of node.initializer.properties)
      if (property.name && ts.isStringLiteral(property.name)) screens.push(property.name.text);
  ts.forEachChild(node, visit);
}
visit(app);
assert(screens.length > 0, 'El inventario debe incluir rutas de la aplicación.');
const documentedScreens = [...inventory.matchAll(/^\| `(\/(?!api\/)[^\x60]+)`\s+\|/gm)].map(
  (match) => match[1],
);
assert.deepEqual(documentedScreens.sort(), screens.sort(), 'Actualiza el inventario de pantallas.');

const server = read('apps/api/src/index.mjs');
for (const route of inventory.matchAll(/^\| (?:GET|POST)\s+\| `([^\x60]+)`\s+\|/gm)) {
  assert(server.includes(route[1]), 'Ruta HTTP sin declaración vigente: ' + route[1]);
}

const docs = readdirSync(resolve(root, 'docs'), { recursive: true })
  .filter((name) => name.endsWith('.md'))
  .map((name) => 'docs/' + name);
for (const path of ['README.md', ...docs]) {
  for (const match of read(path).matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^[a-z]+:/i.test(target)) continue;
    assert(
      existsSync(resolve(root, dirname(path), target)),
      'Enlace roto en ' + path + ': ' + target,
    );
  }
}
console.log(
  JSON.stringify({
    ok: true,
    commands: commands.size,
    screens: screens.length,
    documents: docs.length + 1,
  }),
);
