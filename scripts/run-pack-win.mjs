import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = process.cwd();
const cacheDir = path.join(root, '.cache', 'electron-builder');
const electronBuilderCli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');

fs.mkdirSync(cacheDir, { recursive: true });

const child = spawn(process.execPath, [electronBuilderCli, '--win', 'portable'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_BUILDER_CACHE: cacheDir,
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
