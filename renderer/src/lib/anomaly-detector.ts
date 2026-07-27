export interface AnomalyPattern {
  id: string;
  test: (chunk: string) => boolean;
  hint: string;
  cmd: string;
}

export const ANOMALY_PATTERNS: AnomalyPattern[] = [
  {
    id: 'cpu-high',
    test: (chunk) => {
      // vmstat: last field group is cpu: us sy id wa st — idle < 10
      const m = chunk.match(/\b(\d+)\s+\d+\s+\d+\s*$/m);
      if (m) {
        const idle = parseInt(m[1], 10);
        return idle < 10;
      }
      return false;
    },
    hint: 'High CPU usage detected',
    cmd: 'ps aux --sort=-%cpu | head -10',
  },
  {
    id: 'disk-full',
    test: (chunk) => {
      const m = chunk.match(/(\d+)%\s+\//);
      return !!m && parseInt(m[1], 10) > 90;
    },
    hint: 'Disk usage above 90%',
    cmd: "du -sh /* 2>/dev/null | sort -rh | head -10",
  },
  {
    id: 'oom',
    test: (chunk) => /Out of memory/i.test(chunk),
    hint: 'OOM killer triggered',
    cmd: 'dmesg | grep -i oom | tail -20',
  },
  {
    id: 'service-fail',
    test: (chunk) => /\bfailed\b/i.test(chunk) && /systemctl|service/i.test(chunk),
    hint: 'Service failure detected',
    cmd: 'systemctl --failed',
  },
  {
    id: 'perm-denied',
    test: (chunk) => /permission denied/i.test(chunk),
    hint: 'Permission denied',
    cmd: 'sudo !!',
  },
];

export function detectAnomalies(chunk: string, patterns: AnomalyPattern[] = ANOMALY_PATTERNS): AnomalyPattern[] {
  return patterns.filter(p => p.test(chunk));
}
