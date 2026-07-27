import { Client, type ConnectConfig } from 'ssh2';
import { EventEmitter } from 'events';
import * as net from 'net';
import { randomUUID } from 'crypto';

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

export interface TunnelInfo {
  id: string;
  sessionId: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
}

interface Tunnel extends TunnelInfo {
  server: net.Server;
}

export type SessionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface SSHSession {
  id: string;           // = profile.id
  profile: SSHProfile;
  state: SessionState;
  error?: string;
  stream?: any;         // ssh2 ClientChannel (shell)
  client?: Client;
}

/**
 * Manages SSH connections for the main process.
 * Emits events that main.ts forwards to the renderer via IPC.
 */
export class SSHManager extends EventEmitter {
  private sessions = new Map<string, SSHSession>();
  private tunnels = new Map<string, Tunnel[]>(); // sessionId → tunnels
  private sftpChannels = new Map<string, any>();  // sessionId → sftp channel

  // ── Public API ─────────────────────────────────────────────────────

  getSessions(): Omit<SSHSession, 'stream' | 'client'>[] {
    return [...this.sessions.values()].map(({ stream, client, ...rest }) => rest);
  }

  async connect(profile: SSHProfile): Promise<void> {
    const existing = this.sessions.get(profile.id);
    if (existing?.state === 'connected') return;

    const session: SSHSession = { id: profile.id, profile, state: 'connecting' };
    this.sessions.set(profile.id, session);
    this.emitState(session);

    const client = new Client();
    session.client = client;

    const config: ConnectConfig = {
      host: profile.host,
      port: profile.port,
      username: profile.username,
      readyTimeout: 15000,
      ...(profile.privateKey
        ? { privateKey: profile.privateKey, ...(profile.passphrase && { passphrase: profile.passphrase }) }
        : { password: profile.password }),
    };

    return new Promise((resolve, reject) => {
      client
        .on('ready', () => {
          session.state = 'connected';
          this.emitState(session);

          // Open interactive shell
          client.shell({ term: 'xterm-256color', cols: 220, rows: 50 }, (err: Error | undefined, stream: any) => {
            if (err) {
              session.state = 'error';
              session.error = err.message;
              this.emitState(session);
              reject(err);
              return;
            }

            session.stream = stream;

            stream.on('data', (data: Buffer) => {
              this.emit('data', profile.id, data.toString('utf-8'));
            });

            stream.stderr.on('data', (data: Buffer) => {
              this.emit('data', profile.id, data.toString('utf-8'));
            });

            stream.on('close', () => {
              session.state = 'disconnected';
              session.stream = undefined;
              this.emitState(session);
              this.emit('data', profile.id, '\r\n\x1b[33m[Session closed]\x1b[0m\r\n');
            });

            resolve();
          });
        })
        .on('error', (err: Error) => {
          session.state = 'error';
          session.error = err.message;
          this.emitState(session);
          reject(err);
        })
        .on('close', () => {
          if (session.state === 'connected') {
            session.state = 'disconnected';
            this.emitState(session);
          }
        })
        .connect(config);
    });
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (session?.stream) session.stream.write(data);
  }

  // ── Tunnel management ──────────────────────────────────────────────

  openTunnel(sessionId: string, localPort: number, remoteHost: string, remotePort: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const session = this.sessions.get(sessionId);
      if (!session?.client || session.state !== 'connected') {
        return reject(new Error('Not connected'));
      }

      const server = net.createServer((sock) => {
        session.client!.forwardOut(
          sock.remoteAddress ?? '127.0.0.1', sock.remotePort ?? 0,
          remoteHost, remotePort,
          (err, stream) => {
            if (err) { sock.destroy(); return; }
            sock.pipe(stream).pipe(sock);
            sock.on('close', () => stream.close());
            stream.on('close', () => sock.destroy());
          }
        );
      });

      server.on('error', (err) => reject(err));

      server.listen(localPort, '127.0.0.1', () => {
        const tunnel: Tunnel = {
          id: randomUUID(),
          sessionId,
          localPort,
          remoteHost,
          remotePort,
          server,
        };
        const list = this.tunnels.get(sessionId) ?? [];
        list.push(tunnel);
        this.tunnels.set(sessionId, list);
        this.emitTunnelUpdate(sessionId);
        resolve();
      });
    });
  }

  closeTunnel(sessionId: string, tunnelId: string): void {
    const list = this.tunnels.get(sessionId) ?? [];
    const idx = list.findIndex(t => t.id === tunnelId);
    if (idx === -1) return;
    list[idx].server.close();
    list.splice(idx, 1);
    this.tunnels.set(sessionId, list);
    this.emitTunnelUpdate(sessionId);
  }

  getTunnels(sessionId: string): TunnelInfo[] {
    return (this.tunnels.get(sessionId) ?? []).map(({ server, ...info }) => info);
  }

  private closeAllTunnels(sessionId: string): void {
    const list = this.tunnels.get(sessionId) ?? [];
    list.forEach(t => t.server.close());
    this.tunnels.delete(sessionId);
    this.emitTunnelUpdate(sessionId);
  }

  private emitTunnelUpdate(sessionId: string): void {
    this.emit('tunnelUpdate', sessionId, this.getTunnels(sessionId));
  }

  // ── SFTP ──────────────────────────────────────────────────────────

  sftpOpen(sessionId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const session = this.sessions.get(sessionId);
      if (!session?.client || session.state !== 'connected') return reject(new Error('Not connected'));
      if (this.sftpChannels.has(sessionId)) return resolve();
      session.client.sftp((err, sftp) => {
        if (err) return reject(err);
        this.sftpChannels.set(sessionId, sftp);
        resolve();
      });
    });
  }

  async sftpList(sessionId: string, remotePath: string): Promise<any[]> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.readdir(remotePath, (err: any, list: any[]) => {
        if (err) return reject(err);
        resolve(list.map((e: any) => {
          // ssh2 attrs.mode: directory bit is 0o040000
          const isDir = e.longname?.startsWith('d') ||
            (e.attrs?.mode != null && (e.attrs.mode & 0o170000) === 0o040000);
          const cleanBase = remotePath.replace(/\/$/, '');
          return {
            name: e.filename,
            path: cleanBase + '/' + e.filename,
            type: isDir ? 'directory' : 'file',
            size: e.attrs?.size ?? 0,
            modifiedAt: (e.attrs?.mtime ?? 0) * 1000,
          };
        }));
      });
    });
  }

  async sftpUpload(sessionId: string, localPath: string, remotePath: string): Promise<void> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.fastPut(localPath, remotePath, (err: any) => err ? reject(err) : resolve());
    });
  }

  /** Recursively upload a local directory to remote */
  async sftpUploadDir(sessionId: string, localDir: string, remoteDir: string): Promise<void> {
    const fs = await import('fs');
    const path = await import('path');
    await this.sftpMkdir(sessionId, remoteDir).catch(() => {}); // ignore if exists
    const items = fs.readdirSync(localDir);
    for (const item of items) {
      const localItem = path.join(localDir, item);
      const remoteItem = remoteDir + '/' + item;
      const st = fs.statSync(localItem);
      if (st.isDirectory()) {
        await this.sftpUploadDir(sessionId, localItem, remoteItem);
      } else {
        await this.sftpUpload(sessionId, localItem, remoteItem);
      }
    }
  }

  async sftpDownload(sessionId: string, remotePath: string): Promise<string> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    const os = await import('os');
    const path = await import('path');
    const localPath = path.join(os.tmpdir(), 'sshell-downloads', path.basename(remotePath));
    const fs = await import('fs');
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    return new Promise((resolve, reject) => {
      sftp.fastGet(remotePath, localPath, (err: any) => err ? reject(err) : resolve(localPath));
    });
  }

  /** Recursively download a remote directory to local */
  async sftpDownloadDir(sessionId: string, remoteDir: string, localDir: string): Promise<string> {
    const fs = await import('fs');
    const path = await import('path');
    fs.mkdirSync(localDir, { recursive: true });
    const entries = await this.sftpList(sessionId, remoteDir);
    for (const entry of entries) {
      const remotePath = remoteDir + '/' + entry.name;
      const localPath = path.join(localDir, entry.name);
      if (entry.type === 'directory') {
        await this.sftpDownloadDir(sessionId, remotePath, localPath);
      } else {
        await new Promise<void>((resolve, reject) => {
          const sftp = this.sftpChannels.get(sessionId);
          sftp.fastGet(remotePath, localPath, (err: any) => err ? reject(err) : resolve());
        });
      }
    }
    return localDir;
  }

  sftpClose(sessionId: string): void {
    const sftp = this.sftpChannels.get(sessionId);
    if (sftp) { sftp.end(); this.sftpChannels.delete(sessionId); }
  }

  async sftpMkdir(sessionId: string, remotePath: string): Promise<void> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.mkdir(remotePath, (err: any) => err ? reject(err) : resolve());
    });
  }

  async sftpRename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err: any) => err ? reject(err) : resolve());
    });
  }

  async sftpDelete(sessionId: string, remotePath: string): Promise<void> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.unlink(remotePath, (err: any) => err ? reject(err) : resolve());
    });
  }

  async sftpRmdir(sessionId: string, remotePath: string): Promise<void> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      sftp.rmdir(remotePath, (err: any) => err ? reject(err) : resolve());
    });
  }

  async sftpReadFile(sessionId: string, remotePath: string): Promise<Buffer> {
    await this.sftpOpen(sessionId);
    const sftp = this.sftpChannels.get(sessionId);
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      const stream = sftp.createReadStream(remotePath);
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  }

  /**
   * Execute a single command via a dedicated exec channel (not the shell stream).
   * Returns combined stdout+stderr output. Timeout: 15s.
   */
  execCommand(sessionId: string, cmd: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const session = this.sessions.get(sessionId);
      if (!session?.client || session.state !== 'connected') {
        return reject(new Error('Not connected'));
      }
      let out = '';
      const timer = setTimeout(() => resolve(out || '(timeout)'), 15000);
      session.client.exec(cmd, (err: Error | undefined, stream: any) => {
        if (err) { clearTimeout(timer); return reject(err); }
        stream.on('data', (d: Buffer) => { out += d.toString('utf-8'); });
        stream.stderr.on('data', (d: Buffer) => { out += d.toString('utf-8'); });
        stream.on('close', () => { clearTimeout(timer); resolve(out); });
      });
    });
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId);
    if (session?.stream) session.stream.setWindow(rows, cols, 0, 0);
  }

  disconnect(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.closeAllTunnels(sessionId);
    this.sftpClose(sessionId);
    session.stream?.end();
    session.client?.end();
    session.state = 'disconnected';
    this.emitState(session);
  }

  destroyAll(): void {
    for (const s of this.sessions.values()) {
      this.closeAllTunnels(s.id);
      this.sftpClose(s.id);
      s.stream?.end();
      s.client?.end();
    }
    this.sessions.clear();
  }

  // ── Profiles persistence (simple JSON in userData) ─────────────────

  private emitState(session: SSHSession) {
    const { stream, client, ...safe } = session;
    this.emit('state', safe);
  }
}
