import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const inventory = read('docs/especificacion/COMANDOS.md');

const commandSource = ts.createSourceFile(
  'commands.ts',
  read('apps/api/src/browser/commands.ts'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);
const commandTables = new Set(['enrollment', 'invitations', 'memberships']);
const commandSets = new Set(['reviews', 'transport']);
const commands = new Set();
function visitCommands(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
    if (commandTables.has(node.name.text) && ts.isObjectLiteralExpression(node.initializer)) {
      for (const property of node.initializer.properties)
        if (
          property.name &&
          (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
          /^[A-Z_]+$/.test(property.name.text)
        )
          commands.add(property.name.text);
    }
    if (
      commandSets.has(node.name.text) &&
      ts.isNewExpression(node.initializer) &&
      node.initializer.arguments?.[0] &&
      ts.isArrayLiteralExpression(node.initializer.arguments[0])
    ) {
      for (const element of node.initializer.arguments[0].elements)
        if (ts.isStringLiteral(element) && /^[A-Z_]+$/.test(element.text))
          commands.add(element.text);
    }
  }
  if (ts.isSwitchStatement(node) && node.expression.getText(commandSource) === 'type') {
    for (const clause of node.caseBlock.clauses)
      if (
        ts.isCaseClause(clause) &&
        ts.isStringLiteral(clause.expression) &&
        /^[A-Z_]+$/.test(clause.expression.text)
      )
        commands.add(clause.expression.text);
  }
  ts.forEachChild(node, visitCommands);
}
visitCommands(commandSource);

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
function visitScreens(node) {
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText(app) === 'screenPages' &&
    node.initializer &&
    ts.isObjectLiteralExpression(node.initializer)
  )
    for (const property of node.initializer.properties)
      if (property.name && ts.isStringLiteral(property.name)) screens.push(property.name.text);
  ts.forEachChild(node, visitScreens);
}
visitScreens(app);
assert(screens.length > 0, 'El inventario debe incluir rutas de la aplicación.');
const documentedScreens = [...inventory.matchAll(/^\| `(\/(?!api\/)[^\x60]+)`\s+\|/gm)].map(
  (match) => match[1],
);
assert.deepEqual(documentedScreens.sort(), screens.sort(), 'Actualiza el inventario de pantallas.');

const routes = read('apps/api/src/browser/routes.ts');
for (const route of inventory.matchAll(/^\| (?:GET|POST)\s+\| `([^\x60]+)`\s+\|/gm)) {
  assert(routes.includes(`'${route[1]}'`), 'Ruta HTTP sin declaración vigente: ' + route[1]);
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
