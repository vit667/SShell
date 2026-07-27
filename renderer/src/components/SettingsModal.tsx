import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getSshTerminalFont, saveSshTerminalFont, getDefaultShell, saveDefaultShell } from '../lib/ssh-terminal-preferences';

const AVAILABLE_SHELLS = [
  { value: '', label: 'System default' },
  { value: '/bin/zsh', label: '/bin/zsh' },
  { value: '/bin/bash', label: '/bin/bash' },
  { value: '/bin/sh', label: '/bin/sh' },
  { value: '/usr/bin/fish', label: '/usr/bin/fish' },
  { value: '/bin/dash', label: '/bin/dash' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  onApplied?: () => void | Promise<void>;
}

export default function SettingsModal({ open, onClose, onApplied }: Props) {
  const [fontFamily, setFontFamily] = useState('');
  const [fontSize, setFontSize] = useState(13);
  const [defaultShell, setDefaultShell] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const f = getSshTerminalFont();
    setFontFamily(f.fontFamily);
    setFontSize(f.fontSize);
    setDefaultShell(getDefaultShell());
  }, [open]);

  if (!open) return null;

  const save = async () => {
    setSaving(true);
    try {
      saveSshTerminalFont(fontFamily, fontSize);
      saveDefaultShell(defaultShell);
      await onApplied?.();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={onClose}
    >
      <div
        className="flex flex-col overflow-hidden shadow-2xl"
        style={{
          width: 380,
          maxHeight: '85vh',
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          borderRadius: 8,
        }}
        onClick={e => e.stopPropagation()}
      >
        <div
          className="shrink-0 flex items-center justify-between px-4 py-3"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
            Settings
          </span>
          <button type="button" onClick={onClose} className="cursor-pointer p-0.5 rounded" style={{ color: 'var(--text-3)' }}>
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-5">
          {/* Terminal section */}
          <section>
            <h3 className="text-[10.5px] font-semibold tracking-widest mb-2" style={{ color: 'var(--text-3)', letterSpacing: '0.1em' }}>
              TERMINAL
            </h3>
            <div className="flex flex-col gap-2">
              <label className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>Font family</label>
              <input
                type="text"
                value={fontFamily}
                onChange={e => setFontFamily(e.target.value)}
                className="h-8 rounded px-2.5 text-[11px] outline-none w-full font-mono"
                style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}
              />
              <label className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>Font size (px)</label>
              <input
                type="number"
                min={8}
                max={32}
                value={fontSize}
                onChange={e => setFontSize(Number(e.target.value) || 13)}
                className="h-8 rounded px-2.5 text-[12px] outline-none w-24"
                style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}
              />
              <label className="text-[10.5px] mt-1" style={{ color: 'var(--text-3)' }}>Default shell</label>
              <select
                value={defaultShell}
                onChange={e => setDefaultShell(e.target.value)}
                className="h-8 rounded px-2 text-[12px] outline-none cursor-pointer"
                style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}
              >
                {AVAILABLE_SHELLS.map(s => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
          </section>

          {/* About section */}
          <section>
            <h3 className="text-[10.5px] font-semibold tracking-widest mb-2" style={{ color: 'var(--text-3)', letterSpacing: '0.1em' }}>
              ABOUT
            </h3>
            <div className="flex flex-col gap-1 text-[11.5px]" style={{ color: 'var(--text-2)' }}>
              <p><span style={{ color: 'var(--text-3)' }}>Version:</span> 1.0.0</p>
              <p><span style={{ color: 'var(--text-3)' }}>License:</span> MIT</p>
              <p className="mt-1 text-[10.5px] leading-relaxed" style={{ color: 'var(--text-3)' }}>
                SShell is free and open-source software distributed under the MIT License.
              </p>
            </div>
          </section>
        </div>

        <div className="shrink-0 flex justify-end gap-2 px-4 py-3" style={{ borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded text-[12px] cursor-pointer"
            style={{ background: 'transparent', color: 'var(--text-2)', border: '1px solid var(--border)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="h-8 px-4 rounded text-[12px] font-medium cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--accent)', color: '#fff' }}
          >
            {saving ? '...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
