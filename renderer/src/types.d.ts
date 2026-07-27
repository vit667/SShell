export interface SSHProfile {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
}

export interface SSHSession {
  id: string;
  profile: SSHProfile;
  state: 'disconnected' | 'connecting' | 'connected' | 'error';
  error?: string;
}

export interface TunnelInfo {
  id: string;
  sessionId: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
}

export interface SFTPEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: number;
}

export interface ServerMetrics {
  sessionId: string;
  cpu: number;
  ramUsedMB: number;
  ramTotalMB: number;
  diskPct: number;
  ts: number;
}

declare global {
  interface Window {
    api: {
      // ── SSH ──
      sshGetSessions:  () => Promise<SSHSession[]>;
      sshConnect:      (profile: SSHProfile) => Promise<{ ok: boolean; error?: string }>;
      sshDisconnect:   (id: string) => Promise<string>;
      sshWrite:        (id: string, data: string) => Promise<string>;
      sshResize:       (id: string, cols: number, rows: number) => Promise<string>;
      sshOnData:       (cb: (sessionId: string, data: string) => void) => void;
      sshOnState:      (cb: (session: SSHSession) => void) => void;
      // ── Tunnels ──
      sshOpenTunnel:   (sessionId: string, localPort: number, remoteHost: string, remotePort: number) => Promise<{ ok: boolean; error?: string }>;
      sshCloseTunnel:  (sessionId: string, tunnelId: string) => Promise<string>;
      sshGetTunnels:   (sessionId: string) => Promise<TunnelInfo[]>;
      sshOnTunnelUpdate: (cb: (sessionId: string, tunnels: TunnelInfo[]) => void) => void;
      // ── SFTP ──
      sshSftpList:     (sessionId: string, remotePath: string) => Promise<{ ok: boolean; entries?: SFTPEntry[]; error?: string }>;
      sshSftpUpload:   (sessionId: string, localPath: string, remotePath: string) => Promise<{ ok: boolean; error?: string }>;
      sshSftpDownload: (sessionId: string, remotePath: string, isDir?: boolean) => Promise<{ ok: boolean; localPath?: string; error?: string }>;
      sshSftpClose:    (sessionId: string) => Promise<string>;
      sshSftpMkdir:    (sessionId: string, remotePath: string) => Promise<{ ok: boolean; error?: string }>;
      sshSftpRename:   (sessionId: string, oldPath: string, newPath: string) => Promise<{ ok: boolean; error?: string }>;
      sshSftpDelete:   (sessionId: string, remotePath: string) => Promise<{ ok: boolean; error?: string }>;
      sshSftpRmdir:    (sessionId: string, remotePath: string) => Promise<{ ok: boolean; error?: string }>;
      sshSftpReadFile: (sessionId: string, remotePath: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
      sshSftpSaveFile: (sessionId: string, remotePath: string, content: string) => Promise<{ ok: boolean; error?: string }>;
      // ── Local Shell ──
      localShellSpawn:  (id: string, cols: number, rows: number) => Promise<string>;
      localShellWrite:  (id: string, data: string) => Promise<string>;
      localShellResize: (id: string, cols: number, rows: number) => Promise<string>;
      localShellKill:   (id: string) => Promise<string>;
      localShellOnData: (cb: (id: string, data: string) => void) => void;
      localShellOnExit: (cb: (id: string) => void) => void;
      // ── Utility ──
      openExternal:    (url: string) => Promise<void>;
      runCommand:      (cmd: string) => Promise<string>;
    };
  }
}
