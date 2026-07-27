import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  // ── SSH ──
  sshGetSessions: () => ipcRenderer.invoke('ssh:getSessions'),
  sshConnect:     (profile: any) => ipcRenderer.invoke('ssh:connect', profile),
  sshDisconnect:  (id: string) => ipcRenderer.invoke('ssh:disconnect', id),
  sshWrite:       (id: string, data: string) => ipcRenderer.invoke('ssh:write', id, data),
  sshResize:      (id: string, cols: number, rows: number) => ipcRenderer.invoke('ssh:resize', id, cols, rows),
  sshOnData:  (cb: (sessionId: string, data: string) => void) => {
    ipcRenderer.removeAllListeners('ssh:data');
    ipcRenderer.on('ssh:data', (_e, { sessionId, data }) => cb(sessionId, data));
  },
  sshOnState: (cb: (session: any) => void) => {
    ipcRenderer.removeAllListeners('ssh:state');
    ipcRenderer.on('ssh:state', (_e, session) => cb(session));
  },
  // ── Tunnels ──
  sshOpenTunnel: (sessionId: string, localPort: number, remoteHost: string, remotePort: number) =>
    ipcRenderer.invoke('ssh:openTunnel', sessionId, localPort, remoteHost, remotePort),
  sshCloseTunnel: (sessionId: string, tunnelId: string) =>
    ipcRenderer.invoke('ssh:closeTunnel', sessionId, tunnelId),
  sshGetTunnels: (sessionId: string) =>
    ipcRenderer.invoke('ssh:getTunnels', sessionId),
  sshOnTunnelUpdate: (cb: (sessionId: string, tunnels: any[]) => void) => {
    ipcRenderer.removeAllListeners('ssh:tunnelUpdate');
    ipcRenderer.on('ssh:tunnelUpdate', (_e, sessionId, tunnels) => cb(sessionId, tunnels));
  },
  // ── SFTP ──
  sshSftpList: (sessionId: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpList', sessionId, remotePath),
  sshSftpUpload: (sessionId: string, localPath: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpUpload', sessionId, localPath, remotePath),
  sshSftpDownload: (sessionId: string, remotePath: string, isDir?: boolean) =>
    ipcRenderer.invoke('ssh:sftpDownload', sessionId, remotePath, isDir),
  sshSftpClose: (sessionId: string) =>
    ipcRenderer.invoke('ssh:sftpClose', sessionId),
  sshSftpMkdir: (sessionId: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpMkdir', sessionId, remotePath),
  sshSftpRename: (sessionId: string, oldPath: string, newPath: string) =>
    ipcRenderer.invoke('ssh:sftpRename', sessionId, oldPath, newPath),
  sshSftpDelete: (sessionId: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpDelete', sessionId, remotePath),
  sshSftpRmdir: (sessionId: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpRmdir', sessionId, remotePath),
  sshSftpReadFile: (sessionId: string, remotePath: string) =>
    ipcRenderer.invoke('ssh:sftpReadFile', sessionId, remotePath),
  sshSftpSaveFile: (sessionId: string, remotePath: string, content: string) =>
    ipcRenderer.invoke('ssh:sftpSaveFile', sessionId, remotePath, content),
  // ── Local Shell ──
  localShellSpawn:  (id: string, cols: number, rows: number) => ipcRenderer.invoke('localShell:spawn', id, cols, rows),
  localShellWrite:  (id: string, data: string) => ipcRenderer.invoke('localShell:write', id, data),
  localShellResize: (id: string, cols: number, rows: number) => ipcRenderer.invoke('localShell:resize', id, cols, rows),
  localShellKill:   (id: string) => ipcRenderer.invoke('localShell:kill', id),
  localShellOnData: (cb: (id: string, data: string) => void) => {
    ipcRenderer.removeAllListeners('localShell:data');
    ipcRenderer.on('localShell:data', (_e, id, data) => cb(id, data));
  },
  localShellOnExit: (cb: (id: string) => void) => {
    ipcRenderer.removeAllListeners('localShell:exit');
    ipcRenderer.on('localShell:exit', (_e, id) => cb(id));
  },
  // ── Utility ──
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  runCommand:   (cmd: string) => ipcRenderer.invoke('shell:runCommand', cmd),
});
