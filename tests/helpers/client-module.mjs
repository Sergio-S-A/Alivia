import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

// Pure client selectors are exercised with the same source used by the UI.
export function clientModuleUrl(url, cache = new Map()) {
  if (cache.has(url.href)) return cache.get(url.href);
  const compiled = transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
  }).outputText.replace(/from ['"]([.][^'"]+)['"]/g, (_, dependency) => {
    const target = new URL(`${dependency}.ts`, url);
    return `from '${clientModuleUrl(target, cache)}'`;
  });
  const result = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
  cache.set(url.href, result);
  return result;
}
