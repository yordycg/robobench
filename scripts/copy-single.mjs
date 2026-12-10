import { copyFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const src = resolve(root, 'dist-single/index.html');
const dst = resolve(root, 'HL1_platform.html');
copyFileSync(src, dst);
console.log(`HTML único: ${dst} (${Math.round(statSync(dst).size / 1024)} KB)`);
