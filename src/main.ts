import { app, BrowserWindow, ipcMain, shell, nativeTheme } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { SSHManager, type SSHProfile } from './ssh/manager';

nativeTheme.themeSource = 'dark';

let win: BrowserWindow | null = null;
const ssh = new SSHManager();

// Forward SSH events to renderer
ssh.on('data',  (sessionId: string, data: string) => win?.webContents.send('ssh:data',  { sessionId, data }));
ssh.on('state', (session: any)                    => win?.webContents.send('ssh:state', session));
ssh.on('tunnelUpdate', (sessionId: string, tunnels: any[]) => win?.webContents.send('ssh:tunnelUpdate', sessionId, tunnels));

function createWindow() {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 820, minHeight: 560,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: isWin ? { color: '#0f0f0e', symbolColor: '#999', height: 38 } : undefined,
    ...(isMac ? { trafficLightPosition: { x: 14, y: 14 } } : {}),
    backgroundColor: '#0f0f0e',
    ...(isMac ? { vibrancy: 'under-window', visualEffectState: 'active' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
    show: false,
  });
  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '../out/renderer/index.html'));
  }
  win.once('ready-to-show', () => win!.show());
  win.on('closed', () => { win = null; });
}

// ── SSH IPC ───────────────────────────────────────────────────────────────────

ipcMain.handle('ssh:getSessions', () => ssh.getSessions());

ipcMain.handle('ssh:connect', async (_e, profile: SSHProfile) => {
  try {
    await ssh.connect(profile);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('ssh:disconnect', (_e, sessionId: string) => {
  ssh.disconnect(sessionId);
  return 'ok';
});

ipcMain.handle('ssh:write', (_e, sessionId: string, data: string) => {
  ssh.write(sessionId, data);
  return 'ok';
});

ipcMain.handle('ssh:resize', (_e, sessionId: string, cols: number, rows: number) => {
  ssh.resize(sessionId, cols, rows);
  return 'ok';
});

// ── Tunnel IPC ────────────────────────────────────────────────────────────────

ipcMain.handle('ssh:openTunnel', async (_e, sessionId: string, localPort: number, remoteHost: string, remotePort: number) => {
  try {
    await ssh.openTunnel(sessionId, localPort, remoteHost, remotePort);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('ssh:closeTunnel', (_e, sessionId: string, tunnelId: string) => {
  ssh.closeTunnel(sessionId, tunnelId);
  return 'ok';
});

ipcMain.handle('ssh:getTunnels', (_e, sessionId: string) => ssh.getTunnels(sessionId));

// ── SFTP IPC ──────────────────────────────────────────────────────────────────

ipcMain.handle('ssh:sftpList', async (_e, sessionId: string, remotePath: string) => {
  try {
    const entries = await ssh.sftpList(sessionId, remotePath);
    return { ok: true, entries };
  } catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpUpload', async (_e, sessionId: string, localPath: string, remotePath: string) => {
  try {
    // Check if local path is a directory
    const st = fs.statSync(localPath);
    if (st.isDirectory()) {
      await ssh.sftpUploadDir(sessionId, localPath, remotePath);
    } else {
      await ssh.sftpUpload(sessionId, localPath, remotePath);
    }
    return { ok: true };
  } catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpDownload', async (_e, sessionId: string, remotePath: string, isDir?: boolean) => {
  try {
    if (isDir) {
      const localDir = path.join(os.tmpdir(), 'sshell-downloads', path.basename(remotePath));
      const result = await ssh.sftpDownloadDir(sessionId, remotePath, localDir);
      return { ok: true, localPath: result };
    }
    const localPath = await ssh.sftpDownload(sessionId, remotePath);
    return { ok: true, localPath };
  } catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpClose', (_e, sessionId: string) => {
  ssh.sftpClose(sessionId);
  return 'ok';
});

ipcMain.handle('ssh:sftpMkdir', async (_e, sessionId: string, remotePath: string) => {
  try { await ssh.sftpMkdir(sessionId, remotePath); return { ok: true }; }
  catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpRename', async (_e, sessionId: string, oldPath: string, newPath: string) => {
  try { await ssh.sftpRename(sessionId, oldPath, newPath); return { ok: true }; }
  catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpDelete', async (_e, sessionId: string, remotePath: string) => {
  try { await ssh.sftpDelete(sessionId, remotePath); return { ok: true }; }
  catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpRmdir', async (_e, sessionId: string, remotePath: string) => {
  try { await ssh.sftpRmdir(sessionId, remotePath); return { ok: true }; }
  catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpReadFile', async (_e, sessionId: string, remotePath: string) => {
  try {
    const buf = await ssh.sftpReadFile(sessionId, remotePath);
    // Return as UTF-8 string (for text files preview, limit 500KB)
    if (buf.length > 500_000) return { ok: true, content: '(File too large to preview)' };
    return { ok: true, content: buf.toString('utf-8') };
  } catch (e: any) { return { ok: false, error: e.message }; }
});

ipcMain.handle('ssh:sftpSaveFile', async (_e, sessionId: string, remotePath: string, content: string) => {
  try {
    // Write content to a temp file, then upload
    const tmpPath = path.join(os.tmpdir(), `sshell_save_${Date.now()}`);
    fs.writeFileSync(tmpPath, content, 'utf8');
    await ssh.sftpUpload(sessionId, tmpPath, remotePath);
    fs.unlinkSync(tmpPath);
    return { ok: true };
  } catch (e: any) { return { ok: false, error: e.message }; }
});

// ── Local Shell IPC (node-pty) ────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pty = require('node-pty') as typeof import('node-pty');

const localShells = new Map<string, ReturnType<typeof pty.spawn>>();

ipcMain.handle('localShell:spawn', (_e, id: string, cols: number, rows: number) => {
  if (localShells.has(id)) return 'exists';

  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';

  const sh = isWin ? 'powershell.exe' : (process.env.SHELL || '/bin/zsh');
  const args = isWin ? [] : ['-l'];
  const env: Record<string, string> = { ...process.env as Record<string, string> };

  if (!isWin) {
    // Ensure UTF-8 locale for proper Unicode display
    if (!env.LANG) env.LANG = 'en_US.UTF-8';
    if (!env.LC_ALL) env.LC_ALL = 'en_US.UTF-8';
  }

  // On macOS GUI apps often miss PATH — ensure common paths are included
  if (isMac) {
    const extra = ['/usr/local/bin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/sbin'];
    const current = env.PATH || '/usr/bin:/bin';
    const missing = extra.filter(p => !current.includes(p));
    if (missing.length) env.PATH = [...missing, current].join(':');
  }

  const ptyProcess = pty.spawn(sh, args, {
    name: 'xterm-256color',
    cols, rows,
    cwd: os.homedir(),
    env,
    ...(isWin ? { useConpty: true } : {}),
  });
  localShells.set(id, ptyProcess);
  ptyProcess.onData((data: string) => {
    win?.webContents.send('localShell:data', id, data);
  });
  ptyProcess.onExit(() => {
    localShells.delete(id);
    win?.webContents.send('localShell:exit', id);
  });
  return 'ok';
});

ipcMain.handle('localShell:write', (_e, id: string, data: string) => {
  localShells.get(id)?.write(data);
  return 'ok';
});

ipcMain.handle('localShell:resize', (_e, id: string, cols: number, rows: number) => {
  localShells.get(id)?.resize(cols, rows);
  return 'ok';
});

ipcMain.handle('localShell:kill', (_e, id: string) => {
  const p = localShells.get(id);
  if (p) { try { p.kill(); } catch {} localShells.delete(id); }
  return 'ok';
});

// ── Utility IPC ───────────────────────────────────────────────────────────────

ipcMain.handle('shell:openExternal', (_e, url: string) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.handle('shell:runCommand', (_e, cmd: string) => {
  const { execSync } = require('child_process');
  try {
    const isWin = process.platform === 'win32';
    return execSync(cmd, {
      cwd: os.homedir(),
      encoding: 'utf8',
      timeout: 30_000,
      shell: isWin ? 'cmd.exe' : '/bin/sh',
    });
  } catch (e: any) { return (e.stdout ?? '') + (e.stderr ?? ''); }
});

// ── App lifecycle ─────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', () => {
  ssh.destroyAll();
  for (const p of localShells.values()) { try { p.kill(); } catch {} }
  localShells.clear();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  ssh.destroyAll();
  for (const p of localShells.values()) { try { p.kill(); } catch {} }
  localShells.clear();
});
