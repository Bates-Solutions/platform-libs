// Checks a built package loads both ways: every file its package.json points
// at exists, require() of the CommonJS build and import() of the ESM build
// both work, and the two export the same names.
//
//   node scripts/check-dual-build.mjs <package dir>
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = path.resolve(process.argv[2] ?? '.');
const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
const failures = [];

const targets = new Set([pkg.main, pkg.types]);
(function collect(value) {
  if (typeof value === 'string') targets.add(value);
  else if (value && typeof value === 'object') Object.values(value).forEach(collect);
})(pkg.exports);
for (const target of targets) {
  if (!existsSync(path.join(dir, target))) failures.push(`missing ${target}`);
}

const cjsType = JSON.parse(readFileSync(path.join(dir, 'dist/cjs/package.json'), 'utf8')).type;
if (cjsType !== 'commonjs') failures.push(`dist/cjs is "${cjsType}", not commonjs`);

const require = createRequire(path.join(dir, 'package.json'));
const cjs = require(path.join(dir, pkg.exports['.'].require.default));
const esm = await import(pathToFileURL(path.join(dir, pkg.exports['.'].import.default)).href);
const names = (mod) =>
  Object.keys(mod)
    .filter((name) => name !== 'default' && name !== '__esModule')
    .sort();
const [cjsNames, esmNames] = [names(cjs), names(esm)];
if (cjsNames.join() !== esmNames.join()) {
  failures.push(`exports differ: cjs [${cjsNames}] esm [${esmNames}]`);
}
if (cjsNames.length === 0) failures.push('the build exports nothing');

if (failures.length > 0) {
  console.error(`${pkg.name}: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`${pkg.name}: cjs and esm both load, exporting ${esmNames.join(', ')}`);
