import { EventEmitter } from 'events';
import type { SSHManager } from './manager';

export interface ServerSnapshot {
  profileId: string;
  date: string;          // YYYY-MM-DD
  os: string;
  uptime: string;
  diskSummary: string;
  ramSummary: string;
  topProcesses: string[];
  failedServices: string[];
  ipAddresses: string[];
  collectedAt: number;
}

const SNAPSHOT_CMDS = [
  { key: 'os',             cmd: 'uname -a' },
  { key: 'uptime',         cmd: 'uptime' },
  { key: 'disk',           cmd: 'df -h' },
  { key: 'ram',            cmd: 'free -m' },
  { key: 'procs',          cmd: 'ps aux --sort=-%cpu | head -20' },
  { key: 'failed',         cmd: 'systemctl list-units --state=failed --no-pager 2>/dev/null || echo "(systemd unavailable)"' },
  { key: 'ip',             cmd: 'ip addr 2>/dev/null || ifconfig 2>/dev/null || echo "(ip unavailable)"' },
];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export class SnapshotManager extends EventEmitter {
  private ssh: SSHManager;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private chat: ((model: string, msgs: any[], opts?: any) => Promise<string>) | null = null;
  private model = 'llama3.1:8b';

  constructor(ssh: SSHManager) {
    super();
    this.ssh = ssh;
  }

  setAI(chatFn: (model: string, msgs: any[], opts?: any) => Promise<string>, model: string) {
    this.chat = chatFn;
    this.model = model;
  }

  scheduleSnapshot(sessionId: string, profileId: string): void {
    if (this.timers.has(sessionId)) return;
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      this.collectSnapshot(sessionId, profileId);
    }, 60_000);
    this.timers.set(sessionId, timer);
  }

  cancelSnapshot(sessionId: string): void {
    const t = this.timers.get(sessionId);
    if (t) { clearTimeout(t); this.timers.delete(sessionId); }
  }

  async collectSnapshot(sessionId: string, profileId: string): Promise<void> {
    const raw: Record<string, string> = {};
    for (const { key, cmd } of SNAPSHOT_CMDS) {
      try {
        raw[key] = (await this.ssh.execCommand(sessionId, cmd)).slice(0, 2000);
      } catch (e: any) {
        raw[key] = `Error: ${e.message}`;
      }
    }

    let snapshot: ServerSnapshot = {
      profileId,
      date: todayStr(),
      os: raw.os ?? '',
      uptime: raw.uptime ?? '',
      diskSummary: raw.disk ?? '',
      ramSummary: raw.ram ?? '',
      topProcesses: [],
      failedServices: [],
      ipAddresses: [],
      collectedAt: Date.now(),
    };

    // Try AI summarisation
    if (this.chat) {
      try {
        const prompt = `Summarise this server state as JSON with keys: os (string), uptime (string), diskSummary (string), ramSummary (string), topProcesses (string[]), failedServices (string[]), ipAddresses (string[]).

uname: ${raw.os}
uptime: ${raw.uptime}
df: ${raw.disk}
free: ${raw.ram}
ps: ${raw.procs}
systemctl: ${raw.failed}
ip: ${raw.ip}

Respond with JSON only, no markdown.`;
        const resp = await this.chat(this.model, [{ role: 'user', content: prompt }], { temperature: 0 });
        const cleaned = resp.replace(/^```(?:json)?\s*/m, '').replace(/\s*```$/m, '').trim();
        const parsed = JSON.parse(cleaned);
        snapshot = { ...snapshot, ...parsed, profileId, date: todayStr(), collectedAt: Date.now() };
      } catch { /* use raw fields */ }
    }

    this.emit('snapshot', sessionId, snapshot);
  }

  cancelAll(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
