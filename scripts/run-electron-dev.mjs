import { spawn } from 'node:child_process';
import path from 'node:path';

const DEV_URL = 'http://localhost:5173';
const shouldWait = process.argv.includes('--wait');

async function waitForDevServer(url, timeoutMs = 30000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) return;
    } catch {
      // Vite is still starting up.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for dev server at ${url}`);
}

if (shouldWait) {
  await waitForDevServer(DEV_URL);
}

const electronCli = path.join(process.cwd(), 'node_modules', 'electron', 'cli.js');
const child = spawn(process.execPath, [electronCli, '.'], {
  stdio: 'inherit',
  shell: false,
  env: {
    ...process.env,
    VITE_DEV_URL: DEV_URL,
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
