import { EventEmitter } from 'events';
import type { SSHManager } from './manager';

export interface ServerMetrics {
  sessionId: string;
  cpu: number;       // 0–100
  ramUsedMB: number;
  ramTotalMB: number;
  diskPct: number;   // 0–100
  ts: number;
}

const METRICS_CMD =
  "vmstat 1 2 2>/dev/null | tail -1; free -m 2>/dev/null | grep Mem; df -h / 2>/dev/null | tail -1";

export function parseMetrics(sessionId: string, raw: string): ServerMetrics | null {
  try {
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);

    // vmstat line: procs -----------memory---------- ---swap-- -----io---- -system-- ------cpu-----
    // fields: r b swpd free buff cache si so bi bo in cs us sy id wa st
    // idle is the 15th field (index 14)
    let cpu = 0;
    const vmstatLine = lines.find(l => /^\d/.test(l) && l.split(/\s+/).length >= 15);
    if (vmstatLine) {
      const parts = vmstatLine.split(/\s+/);
      const idle = parseFloat(parts[14] ?? '100');
      cpu = Math.min(100, Math.max(0, Math.round(100 - idle)));
    }

    // free -m line: Mem: total used free shared buff/cache available
    let ramUsedMB = 0, ramTotalMB = 1;
    const freeLine = lines.find(l => /^Mem:/i.test(l));
    if (freeLine) {
      const parts = freeLine.split(/\s+/);
      ramTotalMB = parseInt(parts[1] ?? '1', 10) || 1;
      ramUsedMB  = parseInt(parts[2] ?? '0', 10) || 0;
    }

    // df -h line: Filesystem Size Used Avail Use% Mounted
    let diskPct = 0;
    const dfLine = lines.find(l => /\d+%/.test(l) && l.includes('/'));
    if (dfLine) {
      const m = dfLine.match(/(\d+)%/);
      if (m) diskPct = Math.min(100, Math.max(0, parseInt(m[1], 10)));
    }

    return { sessionId, cpu, ramUsedMB, ramTotalMB, diskPct, ts: Date.now() };
  } catch {
    return null;
  }
}

export class MetricsMonitor extends EventEmitter {
  private intervals = new Map<string, ReturnType<typeof setInterval>>();
  private ssh: SSHManager;

  constructor(ssh: SSHManager) {
    super();
    this.ssh = ssh;
  }

  start(sessionId: string): void {
    if (this.intervals.has(sessionId)) return;
    const tick = async () => {
      try {
        const raw = await this.ssh.execCommand(sessionId, METRICS_CMD);
        const metrics = parseMetrics(sessionId, raw);
        if (metrics) this.emit('metrics', metrics);
      } catch { /* skip silently */ }
    };
    tick(); // immediate first sample
    this.intervals.set(sessionId, setInterval(tick, 10_000));
  }

  stop(sessionId: string): void {
    const id = this.intervals.get(sessionId);
    if (id) { clearInterval(id); this.intervals.delete(sessionId); }
  }

  stopAll(): void {
    for (const id of this.intervals.values()) clearInterval(id);
    this.intervals.clear();
  }
}
