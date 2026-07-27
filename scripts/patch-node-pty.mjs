import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const targets = [
  path.join(root, 'node_modules', 'node-pty', 'binding.gyp'),
  path.join(root, 'node_modules', 'node-pty', 'deps', 'winpty', 'src', 'winpty.gyp'),
];

function patchFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return { changed: false, missing: true };
  }

  const original = fs.readFileSync(filePath, 'utf8');
  const patched = original.replace(/^\s*'SpectreMitigation': 'Spectre'\s*,?\r?\n/gm, '');

  if (patched === original) {
    return { changed: false, missing: false };
  }

  fs.writeFileSync(filePath, patched, 'utf8');
  return { changed: true, missing: false };
}

if (process.platform !== 'win32') {
  process.exit(0);
}

let changedAny = false;

for (const filePath of targets) {
  const result = patchFile(filePath);
  if (result.changed) {
    changedAny = true;
    console.log(`Patched ${path.relative(root, filePath)}`);
  }
}

if (!changedAny) {
  console.log('No node-pty Spectre patch needed');
}
