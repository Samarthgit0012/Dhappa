// Publishes the light detector next to the web build so the test page can load it.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'public/scope'), { recursive: true });
copyFileSync(join(root, 'src/scope/detect.js'), join(root, 'public/scope/detect.js'));
console.log('scope detector copied to public/scope/detect.js');
