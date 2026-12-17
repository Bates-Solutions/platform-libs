// Writes a package.json with only "type" into each build directory, so Node
// and TypeScript read dist/cjs as CommonJS and dist/esm as ESM whatever the
// package's own "type" is.
//
//   node scripts/mark-module-type.mjs <dir> <module|commonjs> [<dir> <type> ...]
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 2 !== 0) {
  console.error('usage: mark-module-type.mjs <dir> <module|commonjs> [...]');
  process.exit(2);
}
for (let i = 0; i < args.length; i += 2) {
  const [dir, type] = [args[i], args[i + 1]];
  if (type !== 'module' && type !== 'commonjs') {
    console.error(`unknown type ${type}`);
    process.exit(2);
  }
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ type }, null, 2)}\n`);
}
