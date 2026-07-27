import { useEffect, useState } from 'react';
import { Plus, X, Network, Loader2 } from 'lucide-react';
import type { TunnelInfo } from '../types';

interface Props {
  sessionId: string;
  connected: boolean;
}

export default function TunnelPanel({ sessionId, connected }: Props) {
  const [tunnels, setTunnels] = useState<TunnelInfo[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [localPort, setLocalPort] = useState('');
  const [remoteHost, setRemoteHost] = useState('localhost');
  const [remotePort, setRemotePort] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    window.api.sshGetTunnels(sessionId).then(setTunnels).catch(() => {});
    window.api.sshOnTunnelUpdate((sid, updated) => {
      if (sid === sessionId) setTunnels(updated);
    });
  }, [sessionId]);

  const openTunnel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await window.api.sshOpenTunnel(sessionId, Number(localPort), remoteHost, Number(remotePort));
    setLoading(false);
    if (!result.ok) { setError(result.error ?? 'Failed'); return; }
    setShowForm(false);
    setLocalPort(''); setRemoteHost('localhost'); setRemotePort('');
  };

  if (!connected) return null;

  return (
    <div className="flex flex-col gap-1">
      {/* Active tunnels */}
      {tunnels.map(t => (
        <div key={t.id} className="flex items-center gap-2 px-2 py-1 rounded text-[11px]"
          style={{ background: 'var(--surface-3)', border: '1px solid var(--border)' }}>
          <Network size={10} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span style={{ color: 'var(--text-2)' }}>
            localhost:{t.localPort} → {t.remoteHost}:{t.remotePort}
          </span>
          <button onClick={() => window.api.sshCloseTunnel(sessionId, t.id)}
            className="ml-auto cursor-pointer" style={{ color: 'var(--text-3)' }}>
            <X size={10} />
          </button>
        </div>
      ))}

      {/* Form */}
      {showForm && (
        <form onSubmit={openTunnel} className="flex flex-col gap-1.5 p-2 rounded"
          style={{ background: 'var(--surface-3)', border: '1px solid var(--border)' }}>
          <div className="flex gap-1">
            <input value={localPort} onChange={e => setLocalPort(e.target.value)}
              placeholder="Local port" type="number" required
              className="w-20 h-6 rounded px-2 text-[11px] outline-none"
              style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }} />
            <input value={remoteHost} onChange={e => setRemoteHost(e.target.value)}
              placeholder="Remote host" required
              className="flex-1 h-6 rounded px-2 text-[11px] outline-none"
              style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }} />
            <input value={remotePort} onChange={e => setRemotePort(e.target.value)}
              placeholder="Port" type="number" required
              className="w-16 h-6 rounded px-2 text-[11px] outline-none"
              style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }} />
          </div>
          {error && <p className="text-[10.5px]" style={{ color: 'var(--danger)' }}>{error}</p>}
          <div className="flex gap-1">
            <button type="submit" disabled={loading}
              className="h-6 px-2 rounded text-[11px] cursor-pointer flex items-center gap-1"
              style={{ background: 'var(--accent)', color: '#fff' }}>
              {loading ? <Loader2 size={10} className="spin" /> : null} Forward
            </button>
            <button type="button" onClick={() => { setShowForm(false); setError(''); }}
              className="h-6 px-2 rounded text-[11px] cursor-pointer"
              style={{ background: 'var(--surface-4)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Add button */}
      {!showForm && (
        <button onClick={() => setShowForm(true)}
          className="flex items-center gap-1 h-6 px-2 rounded text-[11px] cursor-pointer self-start"
          style={{ background: 'var(--surface-3)', color: 'var(--text-3)', border: '1px solid var(--border)' }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-1)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-3)')}>
          <Plus size={10} /> Forward Port
        </button>
      )}
    </div>
  );
}
