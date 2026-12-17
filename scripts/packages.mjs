import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The directory names under packages/ that hold a package.json, sorted. */
export function discoverPackages(root) {
  const dir = join(root, 'packages');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'package.json')))
    .map((entry) => entry.name)
    .sort();
}
