import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Checks the documented contract against declarations, without opening a database.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const manifest = JSON.parse(read('docs/especificacion/trazabilidad.json'));
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };
const serverFiles = ['communities', 'ngos', 'responders', 'identity-access', 'emergency-operations', 'actor-choice', 'inventory', 'transport'];
const implemented = new Set();
for (const file of serverFiles) {
  const text = read(`server/${file}.mjs`);
  for (const match of text.matchAll(/export const \w+Commands = new Set\(\[([\s\S]*?)\]\)/g))
    for (const command of match[1].matchAll(/'([A-Z_]+)'/g)) implemented.add(command[1]);
}
for (const match of read('server/validation.mjs').matchAll(/^  ([A-Z_]+): \{/gm)) implemented.add(match[1]);
const commandsDoc = read('docs/especificacion/COMANDOS.md');
const documented = new Set([...commandsDoc.matchAll(/^\| `([A-Z_]+)` \|/gm)].map(m => m[1]));
for (const command of implemented) check(documented.has(command), `Comando sin documentar: ${command}`);
for (const command of documented) check(implemented.has(command), `Comando inexistente en documentación: ${command}`);
for (const match of read('server/validation.mjs').matchAll(/^  ([A-Z_]+): \{ (.*?) \},?$/gm))
  check(commandsDoc.includes(`{ ${match[2]} }`), `Esquema de entrada desactualizado: ${match[1]}`);
for (const file of ['communities', 'ngos', 'responders', 'identity-access', 'emergency-operations']) {
  for (const line of read(`server/${file}.mjs`).split('\n')) {
    const declaration = line.trim();
    if ((/(fieldsOnly|only)\(body,/.test(line) && !declaration.startsWith('function ')) || file === 'identity-access' && line.includes('const keys = type'))
      check(commandsDoc.includes(declaration), `Campos de entrada desactualizados: server/${file}.mjs`);
  }
}

const patterns = { rules: /^RN-\d{3}$/, cases: /^CU-\d{3}$/, functional: /^RF-F1-\d{3}$/, nonfunctional: /^RNF-F1-\d{3}$/ };
const headings = text => [...text.matchAll(/^#{1,6} (.+)$/gm)].map(match => match[1].trim());
const headingSlug = title => title.toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, '').trim().replace(/\s+/g, '-');
const annex = read('docs/especificacion/ANEXO_TECNICO.md');
const identifiers = {};
for (const [kind, pattern] of Object.entries(patterns)) {
  const entries = manifest.catalog?.[kind];
  check(Array.isArray(entries) && entries.length > 0, `Catálogo documental ausente: ${kind}`);
  identifiers[kind] = new Set();
  for (const entry of entries ?? []) {
    check(pattern.test(entry.id), `Identificador inválido: ${entry.id}`);
    check(!identifiers[kind].has(entry.id), `Identificador duplicado: ${entry.id}`);
    identifiers[kind].add(entry.id);
    check(annex.includes(`| \`${entry.id}\` |`), `Referencia ausente del anexo: ${entry.id}`);
    const path = resolve(root, entry.document);
    if (!path.startsWith(`${root}/`) || !existsSync(path)) {
      errors.push(`Documento de referencia inválido: ${entry.document}`);
      continue;
    }
    const matches = headings(read(entry.document)).filter(title => title === entry.heading);
    check(matches.length === 1, `${entry.id}: apartado ausente o ambiguo: ${entry.heading}`);
  }
}
const covered = Object.fromEntries(Object.keys(patterns).map(kind => [kind, new Set()]));
const mappedCommands = new Set();
for (const group of manifest.groups) {
  check(Boolean(group.id && group.sources.length && group.tests.length), 'Familia de trazabilidad incompleta');
  for (const command of group.commands) {
    check(implemented.has(command), `${group.id}: comando inexistente ${command}`);
    check(!mappedCommands.has(command), `Comando con familia duplicada: ${command}`);
    mappedCommands.add(command);
    check(commandsDoc.includes(`| ${group.id} |`), `Familia ausente del inventario: ${group.id}`);
  }
  for (const kind of Object.keys(patterns)) for (const identifier of group[kind]) {
    check(identifiers[kind].has(identifier), `${group.id}: referencia ${identifier} inexistente`);
    covered[kind].add(identifier);
  }
  for (const path of [...group.sources, ...group.tests]) check(existsSync(resolve(root, path)), `${group.id}: archivo inexistente ${path}`);
}
for (const command of implemented) check(mappedCommands.has(command), `Comando sin caso/requisito: ${command}`);
for (const kind of Object.keys(patterns)) for (const identifier of identifiers[kind])
  check(covered[kind].has(identifier), `Identificador sin trazabilidad: ${identifier}`);

const app = ts.createSourceFile('App.tsx', read('src/App.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const routes = [];
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(app) === 'screenPages' && node.initializer && ts.isObjectLiteralExpression(node.initializer))
    for (const property of node.initializer.properties) if (property.name && ts.isStringLiteral(property.name)) routes.push(property.name.text);
  ts.forEachChild(node, visit);
}
visit(app);
check(routes.length > 0, 'No se pudo leer screenPages; actualizar verificador');
for (const route of routes) check(commandsDoc.includes(`\`${route}\``), `Pantalla sin inventario: ${route}`);

// Validate local file references in the new specification, including screenshots.
const specificationFiles = ['README.md', 'docs/CONFIGURACION.md', 'docs/ESPECIFICACION_F1.md', 'docs/CIERRE_F1.md', 'docs/PLAN_PILOTO.md', 'docs/PREPARACION_F2.md', 'docs/especificacion/REGLAS_NEGOCIO.md', 'docs/especificacion/CASOS_USO.md', 'docs/especificacion/REQUISITOS.md', 'docs/especificacion/INTERFACES_FLUJOS.md', 'docs/especificacion/ARQUITECTURA_OPERACION.md', 'docs/especificacion/COMANDOS.md', 'docs/especificacion/ANEXO_TECNICO.md'];
for (const path of specificationFiles) {
  if (!existsSync(resolve(root, path))) { errors.push(`Documento ausente: ${path}`); continue; }
  for (const match of read(path).matchAll(/\]\(([^)]+)\)/g)) {
    const [target, anchor] = match[1].replace(/^<|>$/g, '').split('#');
    if (/^[a-z]+:/i.test(target)) continue;
    if (!target && !anchor) continue;
    const local = target.replace(/:\d+$/, '');
    const destination = target ? resolve(root, dirname(path), local) : resolve(root, path);
    check(existsSync(destination), `${path}: enlace roto ${target}`);
    if (anchor && destination.endsWith('.md') && existsSync(destination)) {
      const anchors = headings(readFileSync(destination, 'utf8')).map(headingSlug);
      check(anchors.includes(decodeURIComponent(anchor)), `${path}: apartado enlazado inexistente ${target}#${anchor}`);
    }
  }
}
const httpSource = read('server/index.mjs').replace(/\s+/g, ' ');
for (const contract of manifest.httpContracts ?? []) {
  check(annex.includes(`\`${contract.path}\``), `Ruta HTTP sin documentar: ${contract.path}`);
  check(httpSource.includes(contract.lookup.replace(/\s+/g, ' ')), `Selección de identificador HTTP modificada: ${contract.path}`);
}
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(JSON.stringify({ ok: true, commands: implemented.size, screens: routes.length, ...Object.fromEntries(Object.entries(identifiers).map(([kind, values]) => [kind, values.size])), note: 'Cobertura documental; no sustituye pruebas funcionales, revisión visual ni aceptación humana.' }, null, 2));
