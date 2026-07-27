import { useEffect, useRef, useState, useCallback } from 'react';
import { Plus, X, Wifi, WifiOff, Loader2, SquareTerminal, ChevronRight, Terminal, Settings, Server } from 'lucide-react';
import { cn } from '../lib/cn';
import type { SSHProfile, SSHSession } from '../types';
import TunnelPanel from '../components/TunnelPanel';
import SFTPPanel from '../components/SFTPPanel';
import { getSshTerminalFont, SSH_TERMINAL_SETTINGS_EVENT } from '../lib/ssh-terminal-preferences';

const IS_MAC = navigator.platform.toLowerCase().includes('mac');

// ── Profiles persistence ───────────────────────────────────────────
const PROFILES_KEY = 'ssh:profiles';
function loadProfiles(): SSHProfile[] {
  try { return JSON.parse(localStorage.getItem(PROFILES_KEY) ?? '[]'); } catch { return []; }
}
function saveProfiles(p: SSHProfile[]) { localStorage.setItem(PROFILES_KEY, JSON.stringify(p)); }

/** When host/port/username change, profile id changes — move snapshot keys. */
function migrateSshProfileStorage(oldId: string, newId: string) {
  if (oldId === newId) return;
  const prefix = `ssh:snapshots:${oldId}:`;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(prefix)) keys.push(k);
  }
  for (const k of keys) {
    const tail = k.slice(`ssh:snapshots:${oldId}`.length);
    localStorage.setItem(`ssh:snapshots:${newId}${tail}`, localStorage.getItem(k) ?? '{}');
    localStorage.removeItem(k);
  }
}


// ── Connect form ───────────────────────────────────────────────────
function ConnectForm({
  onConnect,
  onCancel,
  editingId,
  initialProfile,
  onSaveEdit,
}: {
  onConnect: (p: SSHProfile) => void;
  onCancel?: () => void;
  editingId?: string | null;
  initialProfile?: SSHProfile | null;
  onSaveEdit?: (previousId: string, p: SSHProfile) => void;
}) {
  const [form, setForm] = useState<Partial<SSHProfile>>({ port: 22, label: '' });
  const [authMode, setAuthMode] = useState<'password' | 'key'>('password');
  const set = (k: keyof SSHProfile, v: any) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    if (editingId && initialProfile) {
      setForm({
        ...initialProfile,
        port: initialProfile.port ?? 22,
        label: initialProfile.label ?? '',
        host: initialProfile.host,
        username: initialProfile.username,
        password: initialProfile.password,
        privateKey: initialProfile.privateKey,
        passphrase: initialProfile.passphrase,
      });
      setAuthMode(initialProfile.privateKey ? 'key' : 'password');
    } else if (!editingId) {
      setForm({ port: 22, label: '' });
      setAuthMode('password');
    }
  }, [editingId, initialProfile]);

  const buildProfile = (): SSHProfile => ({
    id: `${form.host}:${form.port ?? 22}:${form.username}`,
    label: form.label?.trim() || `${form.username}@${form.host}`,
    host: form.host!, port: form.port ?? 22, username: form.username!,
    ...(authMode === 'password'
      ? { password: form.password }
      : { privateKey: form.privateKey, passphrase: form.passphrase }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.host || !form.username) return;
    const profile = buildProfile();
    if (editingId && onSaveEdit) onSaveEdit(editingId, profile);
    else onConnect(profile);
  };

  const isEdit = Boolean(editingId);

  return (
    <div className="flex items-start justify-center flex-1 overflow-y-auto py-4 px-3">
      <form onSubmit={submit} className="w-full flex flex-col gap-3 p-4 rounded-lg"
        style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between">
          <h2 className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>{isEdit ? 'Edit Connection' : 'New Connection'}</h2>
          {onCancel && (
            <button type="button" onClick={onCancel} className="cursor-pointer" style={{ color: 'var(--text-3)' }}>
              <X size={13} />
            </button>
          )}
        </div>
        <FField label="Label (optional)">
          <FInput value={form.label ?? ''} onChange={v => set('label', v)} placeholder="My Server" />
        </FField>
        <div className="flex gap-2">
          <FField label="Host" className="flex-1">
            <FInput value={form.host ?? ''} onChange={v => set('host', v)} placeholder="192.168.1.1" required />
          </FField>
          <FField label="Port" className="w-16">
            <FInput value={String(form.port ?? 22)} onChange={v => set('port', Number(v))} type="number" />
          </FField>
        </div>
        <FField label="Username">
          <FInput value={form.username ?? ''} onChange={v => set('username', v)} placeholder="root" required />
        </FField>
        <div className="flex gap-1 p-0.5 rounded-md" style={{ background: 'var(--surface-4)' }}>
          {(['password', 'key'] as const).map(m => (
            <button key={m} type="button" onClick={() => setAuthMode(m)}
              className="flex-1 py-1 rounded text-[11px] cursor-pointer"
              style={{ background: authMode === m ? 'var(--surface-2)' : 'transparent', color: authMode === m ? 'var(--text-1)' : 'var(--text-3)' }}>
              {m === 'password' ? 'Password' : 'Private Key'}
            </button>
          ))}
        </div>
        {authMode === 'password' ? (
          <FField label="Password">
            <FInput value={form.password ?? ''} onChange={v => set('password', v)} type="password" placeholder="••••••••" />
          </FField>
        ) : (
          <>
            <FField label="Private Key (PEM)">
              <textarea value={form.privateKey ?? ''} onChange={e => set('privateKey', e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" rows={3}
                className="w-full rounded-md px-3 py-2 text-[11.5px] resize-none outline-none font-mono"
                style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}
                onFocus={e => (e.currentTarget.style.borderColor = 'var(--accent-border)')}
                onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')} />
            </FField>
            <FField label="Passphrase (optional)">
              <FInput value={form.passphrase ?? ''} onChange={v => set('passphrase', v)} type="password" placeholder="••••••••" />
            </FField>
          </>
        )}
        <button type="submit" className="mt-1 h-8 rounded-md text-[12px] font-medium cursor-pointer hover:opacity-90"
          style={{ background: 'var(--accent)', color: '#fff' }}>
          {isEdit ? 'Save' : 'Connect'}
        </button>
      </form>
    </div>
  );
}

function FField({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>{label}</span>
      {children}
    </div>
  );
}
function FInput({ value, onChange, type = 'text', placeholder, required }: {
  value: string; onChange: (v: string) => void; type?: string; placeholder?: string; required?: boolean;
}) {
  return (
    <input type={type} value={value} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} required={required}
      className="h-7 rounded-md px-2.5 text-[12px] outline-none w-full"
      style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}
      onFocus={e => (e.currentTarget.style.borderColor = 'var(--accent-border)')}
      onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')} />
  );
}

// ── Terminal pane ──────────────────────────────────────────────────
function TerminalPane({ session, onReady }: {
  session: SSHSession;
  onReady: (write: (cmd: string) => void, writeTerm: (data: string) => void) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<any>(null);
  const fitAddonRef = useRef<any>(null);

  useEffect(() => {
    const onSettings = () => {
      const term = termRef.current;
      const fit = fitAddonRef.current;
      if (!term) return;
      const { fontFamily, fontSize } = getSshTerminalFont();
      term.options.fontFamily = fontFamily;
      term.options.fontSize = fontSize;
      try { fit?.fit(); window.api.sshResize(session.id, term.cols, term.rows); } catch {}
    };
    window.addEventListener(SSH_TERMINAL_SETTINGS_EVENT, onSettings);
    return () => window.removeEventListener(SSH_TERMINAL_SETTINGS_EVENT, onSettings);
  }, [session.id]);

  useEffect(() => {
    if (!containerRef.current) return;
    let term: any, fitAddon: any, ro: ResizeObserver, handleResize: () => void;

    Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/addon-web-links'),
    ]).then(([{ Terminal }, { FitAddon }, { WebLinksAddon }]) => {
      if (!containerRef.current) return;
      const { fontFamily, fontSize } = getSshTerminalFont();
      term = new Terminal({
        cursorBlink: true, fontSize, fontFamily,
        theme: {
          background: '#1a1a1a', foreground: '#f8f8f2', cursor: '#f8f8f2',
          selectionBackground: '#44475a',
          black: '#21222c', red: '#ff5555', green: '#50fa7b', yellow: '#f1fa8c',
          blue: '#bd93f9', magenta: '#ff79c6', cyan: '#8be9fd', white: '#f8f8f2',
          brightBlack: '#6272a4', brightRed: '#ff6e6e', brightGreen: '#69ff94',
          brightYellow: '#ffffa5', brightBlue: '#d6acff', brightMagenta: '#ff92df',
          brightCyan: '#a4ffff', brightWhite: '#ffffff',
        },
        allowTransparency: false, convertEol: true, scrollback: 5000,
      });
      fitAddon = new FitAddon();
      fitAddonRef.current = fitAddon;
      term.loadAddon(fitAddon);
      term.loadAddon(new WebLinksAddon());
      term.open(containerRef.current);
      termRef.current = term;

      const doFit = () => {
        if (containerRef.current && containerRef.current.offsetWidth > 0) {
          try { fitAddon.fit(); } catch {} return true;
        }
        return false;
      };
      if (!doFit()) requestAnimationFrame(() => { if (!doFit()) setTimeout(doFit, 100); });

      term.onData((data: string) => window.api.sshWrite(session.id, data));
      onReady(
        (cmd: string) => window.api.sshWrite(session.id, cmd + '\n'),
        (data: string) => term.write(data),
      );

      handleResize = () => {
        if (containerRef.current && containerRef.current.offsetWidth > 0) {
          try { fitAddon.fit(); window.api.sshResize(session.id, term.cols, term.rows); } catch {}
        }
      };
      window.addEventListener('resize', handleResize);
      ro = new ResizeObserver(handleResize);
      ro.observe(containerRef.current);
      term.focus();
    });

    return () => {
      ro?.disconnect();
      if (handleResize) window.removeEventListener('resize', handleResize);
      term?.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, [session.id]); // eslint-disable-line

  return (
    <div ref={containerRef} className="flex-1 overflow-hidden"
      style={{ background: '#1a1a1a', minHeight: 0 }}
      onClick={() => termRef.current?.focus()} />
  );
}


// ── Context menu ───────────────────────────────────────────────────
interface CtxMenu {
  x: number; y: number;
  profile: SSHProfile;
  isConnected: boolean;
  isConnecting: boolean;
}

function ServerSidebar({ profiles, tabs, activeId, selectedId, onSelect, onConnect, onDelete, onNewForm, onModify, onOpenSftp, onDisconnect, onForwardPort }: {
  profiles: SSHProfile[];
  tabs: TabState[];
  activeId: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onConnect: (p: SSHProfile) => void;
  onDelete: (id: string) => void;
  onNewForm: () => void;
  onModify: (id: string) => void;
  onOpenSftp: (id: string) => void;
  onDisconnect: (id: string) => void;
  onForwardPort: (id: string) => void;
}) {
  const [ctx, setCtx] = useState<CtxMenu | null>(null);

  const openCtx = (e: React.MouseEvent, p: SSHProfile, isConnected: boolean, isConnecting: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ x: e.clientX, y: e.clientY, profile: p, isConnected, isConnecting });
  };

  const closeCtx = () => setCtx(null);

  return (
    <div className="flex flex-col h-full overflow-hidden" style={{ borderRight: '1px solid var(--border)', background: 'var(--surface-2)', width: '100%' }}>
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between px-3" style={{ height: 36, borderBottom: '1px solid var(--border)' }}>
        <span className="text-[10.5px] font-semibold tracking-widest" style={{ color: 'var(--text-3)', letterSpacing: '0.1em' }}>SERVERS</span>
        <button onClick={onNewForm}
          className="w-6 h-6 flex items-center justify-center rounded cursor-pointer"
          style={{ color: 'var(--text-3)' }}
          onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-4)'; e.currentTarget.style.color = 'var(--text-1)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = ''; e.currentTarget.style.color = 'var(--text-3)'; }}>
          <Plus size={13} />
        </button>
      </div>

      {/* Server list */}
      <div className="flex-1 overflow-y-auto py-1">
        {profiles.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 py-8 px-3">
            <Wifi size={24} style={{ color: 'var(--text-3)', opacity: 0.4 }} />
            <p className="text-[11px] text-center" style={{ color: 'var(--text-3)' }}>No servers yet</p>
            <button onClick={onNewForm}
              className="h-7 px-3 rounded text-[11.5px] font-medium cursor-pointer"
              style={{ background: 'var(--accent)', color: '#fff' }}>
              Add Server
            </button>
          </div>
        )}
        {profiles.map(p => {
          const tab = tabs.find(t => t.session.id === p.id);
          const isActive = activeId === p.id;
          const isSelected = selectedId === p.id;
          const isConnected = tab?.session.state === 'connected';
          const isConnecting = tab?.session.state === 'connecting';
          const isError = tab?.session.state === 'error';
          const isHighlighted = isSelected || isActive;
          const iconColor = isConnected ? '#50fa7b' : isConnecting ? 'var(--warning)' : isError ? 'var(--danger)' : 'var(--text-3)';

          return (
            <div key={p.id}
              className="flex items-center gap-2 px-3 h-10 cursor-pointer group select-none"
              style={{
                background: isHighlighted ? 'var(--surface-4)' : 'transparent',
                borderLeft: `2px solid ${isActive ? 'var(--accent)' : 'transparent'}`,
              }}
              onClick={() => onSelect(p.id)}
              onDoubleClick={() => onConnect(p)}
              onContextMenu={e => openCtx(e, p, !!isConnected, !!isConnecting)}
              onMouseEnter={e => { if (!isHighlighted) e.currentTarget.style.background = 'var(--surface-3)'; }}
              onMouseLeave={e => { if (!isHighlighted) e.currentTarget.style.background = 'transparent'; }}>
              <SquareTerminal size={14} className="shrink-0" style={{ color: iconColor }} />
              <div className="flex-1 min-w-0">
                <p className="truncate text-[12px]" style={{ color: isHighlighted ? 'var(--text-1)' : 'var(--text-2)' }}>{p.label}</p>
                <p className="truncate text-[10px]" style={{ color: 'var(--text-3)' }}>{p.host}:{p.port}</p>
              </div>
              {isConnecting && <Loader2 size={11} className="spin shrink-0" style={{ color: 'var(--warning)' }} />}
            </div>
          );
        })}
      </div>

      <div className="shrink-0 px-3 py-2" style={{ borderTop: '1px solid var(--border)' }}>
        <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>SShell v1.0</p>
      </div>

      {/* Context menu */}
      {ctx && (
        <>
          <div className="fixed inset-0 z-40" onClick={closeCtx} />
          <div className="fixed z-50 rounded-lg overflow-hidden py-1"
            style={{
              left: ctx.x, top: ctx.y,
              minWidth: 180,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            }}>
            <CtxItem label="Connect" onClick={() => { onConnect(ctx.profile); closeCtx(); }} />
            <CtxItem label="Connect using SFTP" onClick={() => {
              if (!ctx.isConnected) onConnect(ctx.profile);
              onOpenSftp(ctx.profile.id);
              closeCtx();
            }} />
            <CtxDivider />
            <CtxItem label="Forward Port…" disabled={!ctx.isConnected}
              onClick={() => { onForwardPort(ctx.profile.id); closeCtx(); }} />
            <CtxDivider />
            <CtxItem label="Disconnect" disabled={!ctx.isConnected && !ctx.isConnecting}
              onClick={() => { onDisconnect(ctx.profile.id); closeCtx(); }} />
            <CtxDivider />
            <CtxItem label="Modify…" onClick={() => { onModify(ctx.profile.id); closeCtx(); }} />
            <CtxDivider />
            <CtxItem label="Delete" danger onClick={() => { onDelete(ctx.profile.id); closeCtx(); }} />
          </div>
        </>
      )}
    </div>
  );
}

function CtxItem({ label, onClick, disabled, danger }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button onClick={disabled ? undefined : onClick}
      className="w-full text-left px-3 py-1.5 text-[12.5px] cursor-pointer"
      style={{ color: disabled ? 'var(--text-3)' : danger ? 'var(--danger)' : 'var(--text-1)', cursor: disabled ? 'default' : 'pointer', background: 'transparent' }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.background = 'var(--surface-4)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
      {label}
    </button>
  );
}
function CtxDivider() { return <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />; }

// ── Local Shell Pane ───────────────────────────────────────────────

function LocalShellPane({ shellId, active }: { shellId: string; active: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<any>(null);
  const fitAddonRef = useRef<any>(null);
  const spawnedRef = useRef(false);


  // Init xterm + spawn PTY once
  useEffect(() => {
    if (!containerRef.current) return;
    let term: any, fitAddon: any, ro: ResizeObserver;

    Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/addon-web-links'),
    ]).then(([{ Terminal: XTerm }, { FitAddon }, { WebLinksAddon }]) => {
      if (!containerRef.current) return;
      const { fontFamily, fontSize } = getSshTerminalFont();
      term = new XTerm({
        cursorBlink: true, fontSize,
        fontFamily,
        theme: {
          background: '#1a1a1a', foreground: '#f8f8f2', cursor: '#f8f8f2',
          selectionBackground: '#44475a',
          black: '#21222c', red: '#ff5555', green: '#50fa7b', yellow: '#f1fa8c',
          blue: '#bd93f9', magenta: '#ff79c6', cyan: '#8be9fd', white: '#f8f8f2',
          brightBlack: '#6272a4', brightRed: '#ff6e6e', brightGreen: '#69ff94',
          brightYellow: '#ffffa5', brightBlue: '#d6acff', brightMagenta: '#ff92df',
          brightCyan: '#a4ffff', brightWhite: '#ffffff',
        },
        allowTransparency: false, convertEol: true, scrollback: 5000,
      });
      fitAddon = new FitAddon();
      fitAddonRef.current = fitAddon;
      term.loadAddon(fitAddon);
      term.loadAddon(new WebLinksAddon());
      term.open(containerRef.current);
      termRef.current = term;

      const doFit = () => {
        if (containerRef.current?.offsetWidth ?? 0 > 0) {
          try { fitAddon.fit(); } catch {} return true;
        }
        return false;
      };
      if (!doFit()) requestAnimationFrame(() => { if (!doFit()) setTimeout(doFit, 100); });

      // Forward keystrokes to PTY
      term.onData((data: string) => {
        window.api.localShellWrite(shellId, data);
      });

      // Resize handler
      const handleResize = () => {
        if ((containerRef.current?.offsetWidth ?? 0) > 0) {
          try {
            fitAddon.fit();
            window.api.localShellResize(shellId, term.cols, term.rows);
          } catch {}
        }
      };
      window.addEventListener('resize', handleResize);
      ro = new ResizeObserver(handleResize);
      ro.observe(containerRef.current);

      // Spawn PTY after terminal is ready
      if (!spawnedRef.current) {
        spawnedRef.current = true;
        window.api.localShellSpawn(shellId, term.cols, term.rows).then(() => {
          term.focus();
        });
      }

      // Receive PTY output
      window.api.localShellOnData((id, data) => {
        if (id !== shellId) return;
        term.write(data);
      });

      // Handle PTY exit — show message and offer restart
      window.api.localShellOnExit((id) => {
        if (id !== shellId) return;
        spawnedRef.current = false;
        term.write('\r\n\x1b[33m[Shell exited — press Enter to restart]\x1b[0m\r\n');
        const disposable = term.onData((d: string) => {
          if (d === '\r') {
            disposable.dispose();
            spawnedRef.current = true;
            term.clear();
            window.api.localShellSpawn(shellId, term.cols, term.rows).then(() => {
              term.focus();
            });
          }
        });
      });

      return () => {
        ro?.disconnect();
        window.removeEventListener('resize', handleResize);
      };
    });

    return () => {
      term?.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, [shellId]); // eslint-disable-line

  // Re-fit when tab becomes visible
  useEffect(() => {
    if (!active) return;
    const term = termRef.current;
    const fitAddon = fitAddonRef.current;
    if (!term || !fitAddon) return;
    requestAnimationFrame(() => {
      try {
        fitAddon.fit();
        window.api.localShellResize(shellId, term.cols, term.rows);
        term.focus();
      } catch {}
    });
  }, [active, shellId]);

  return (
    <div ref={containerRef} className="flex-1 overflow-hidden"
      style={{ background: '#1a1a1a', minHeight: 0 }}
      onClick={() => termRef.current?.focus()} />
  );
}

// ── State ──────────────────────────────────────────────────────────
interface TabState {
  session: SSHSession;
}

interface LocalShellTab {
  id: string;
  label: string;
}

let shellCounter = 0;
function makeShellId() { return `__shell_${++shellCounter}_${Date.now()}`; }

const INITIAL_SHELL_ID = makeShellId();

// ── Main SSH View ──────────────────────────────────────────────────
export default function SSHView({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const [profiles, setProfiles] = useState<SSHProfile[]>(loadProfiles);
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [localShells, setLocalShells] = useState<LocalShellTab[]>([{ id: INITIAL_SHELL_ID, label: 'Shell' }]);
  const [activeId, setActiveId] = useState<string | null>(INITIAL_SHELL_ID);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [sftpSessionId, setSftpSessionId] = useState<string | null>(null);
  const [tunnelFormId, setTunnelFormId] = useState<string | null>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const writeFns = useRef<Map<string, (cmd: string) => void>>(new Map());
  const termWriteFns = useRef<Map<string, (data: string) => void>>(new Map());

  const addLocalShell = useCallback(() => {
    const shell: LocalShellTab = { id: makeShellId(), label: 'Shell' };
    setLocalShells(prev => [...prev, shell]);
    setActiveId(shell.id);
  }, []);

  const closeLocalShell = useCallback((shellId: string) => {
    window.api.localShellKill(shellId);
    setLocalShells(prev => {
      const next = prev.filter(s => s.id !== shellId);
      // If closing the active tab, switch to adjacent
      setActiveId(aid => {
        if (aid !== shellId) return aid;
        if (next.length > 0) return next[0].id;
        // No shells left — check SSH tabs
        return tabs[0]?.session.id ?? null;
      });
      return next;
    });
  }, [tabs]);

  // Route SSH data to correct terminal — registered once
  useEffect(() => {
    window.api.sshOnData((sessionId: string, data: string) => {
      const fn = termWriteFns.current.get(sessionId);
      if (fn) fn(data);
    });
    window.api.sshOnState((session: SSHSession) => {
      setTabs(prev => prev.map(t => t.session.id === session.id ? { ...t, session } : t));
    });
  }, []);

  const connect = useCallback(async (profile: SSHProfile) => {
    setShowForm(false);
    setProfiles(prev => {
      const next = prev.some(p => p.id === profile.id)
        ? prev.map(p => p.id === profile.id ? profile : p)
        : [profile, ...prev];
      saveProfiles(next);
      return next;
    });
    const session: SSHSession = { id: profile.id, profile, state: 'connecting' };
    setTabs(prev => {
      const existing = prev.find(t => t.session.id === profile.id);
      if (existing?.session.state === 'connected') { setActiveId(profile.id); return prev; }
      if (existing) return prev.map(t => t.session.id === profile.id ? { ...t, session } : t);
      return [...prev, { session }];
    });
    setActiveId(profile.id);
    const existingTab = tabs.find(t => t.session.id === profile.id);
    if (existingTab?.session.state === 'connected') return;
    const result = await window.api.sshConnect(profile);
    if (!result.ok) {
      setTabs(prev => prev.map(t =>
        t.session.id === profile.id
          ? { ...t, session: { ...t.session, state: 'error', error: result.error } }
          : t
      ));
    }
  }, [tabs]);

  const closeTab = useCallback((id: string) => {
    window.api.sshDisconnect(id);
    writeFns.current.delete(id);
    termWriteFns.current.delete(id);
    setTabs(prev => {
      const next = prev.filter(t => t.session.id !== id);
      setActiveId(prev2 => prev2 === id ? (next[0]?.session.id ?? localShells[0]?.id ?? null) : prev2);
      return next;
    });
  }, [localShells]);

  const deleteProfile = useCallback((id: string) => {
    setProfiles(prev => { const next = prev.filter(p => p.id !== id); saveProfiles(next); return next; });
    closeTab(id);
  }, [closeTab]);

  const saveProfileEdit = useCallback((previousId: string, profile: SSHProfile) => {
    if (previousId !== profile.id) {
      migrateSshProfileStorage(previousId, profile.id);
      closeTab(previousId);
      setActiveId(aid => (aid === previousId ? profile.id : aid));
      setSelectedId(sid => (sid === previousId ? profile.id : sid));
      setSftpSessionId(sid => (sid === previousId ? profile.id : sid));
      setTunnelFormId(tid => (tid === previousId ? profile.id : tid));
    } else {
      setTabs(prev => prev.map(t =>
        t.session.id === previousId ? { ...t, session: { ...t.session, profile } } : t
      ));
    }
    setProfiles(prev => {
      const next = prev.map(p => (p.id === previousId ? profile : p));
      saveProfiles(next);
      return next;
    });
    setEditingProfileId(null);
    setShowForm(false);
  }, [closeTab]);


  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* ── Titlebar with tabs ── */}
      <div className="drag shrink-0 flex items-center overflow-hidden"
        style={{ height: 38, borderBottom: '1px solid var(--border)', background: 'var(--surface-1)', paddingLeft: IS_MAC ? 80 : 12 }}>
        {/* Servers toggle */}
        <button
          onClick={() => setSidebarVisible(v => !v)}
          className="no-drag shrink-0 h-7 px-2 flex items-center gap-1.5 rounded cursor-pointer mr-1"
          style={{ color: sidebarVisible ? 'var(--text-1)' : 'var(--text-3)', background: sidebarVisible ? 'var(--surface-4)' : 'transparent' }}
          title={sidebarVisible ? 'Hide servers' : 'Show servers'}
          onMouseEnter={e => { if (!sidebarVisible) e.currentTarget.style.background = 'var(--surface-3)'; }}
          onMouseLeave={e => { if (!sidebarVisible) e.currentTarget.style.background = 'transparent'; }}>
          <Server size={13} />
          <span className="text-[11px]">Servers</span>
        </button>

        {/* Settings */}
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="no-drag shrink-0 w-7 h-7 flex items-center justify-center rounded cursor-pointer mr-2"
            style={{ color: 'var(--text-3)' }}
            title="Settings"
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-1)'; e.currentTarget.style.background = 'var(--surface-3)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-3)'; e.currentTarget.style.background = ''; }}>
            <Settings size={13} />
          </button>
        )}

        {/* Divider */}
        <div className="shrink-0 w-px h-4 mr-1" style={{ background: 'var(--border)' }} />

        {/* Tabs: local shells + SSH sessions + [+] button */}
        <div className="no-drag flex items-end overflow-x-auto h-full shrink min-w-0">
          {/* Local shell tabs */}
          {localShells.map((shell, idx) => {
            const isActive = shell.id === activeId;
            return (
              <div key={shell.id}
                onClick={() => { setActiveId(shell.id); setSftpSessionId(null); }}
                className="flex items-center gap-1.5 px-3 h-full cursor-pointer select-none shrink-0 group"
                style={{
                  fontSize: 12,
                  color: isActive ? 'var(--text-1)' : 'var(--text-3)',
                  background: isActive ? 'var(--surface-3)' : 'transparent',
                  borderRight: '1px solid var(--border)',
                  borderTop: `2px solid ${isActive ? 'var(--accent)' : 'transparent'}`,
                }}
                onMouseEnter={e => { if (!isActive) e.currentTarget.style.color = 'var(--text-2)'; }}
                onMouseLeave={e => { if (!isActive) e.currentTarget.style.color = 'var(--text-3)'; }}>
                <Terminal size={12} style={{ color: isActive ? 'var(--accent)' : 'var(--text-3)', flexShrink: 0 }} />
                <span>{localShells.length > 1 ? `Shell ${idx + 1}` : 'Shell'}</span>
                <button
                  onClick={e => { e.stopPropagation(); closeLocalShell(shell.id); }}
                  className="opacity-0 group-hover:opacity-60 hover:!opacity-100 w-4 h-4 flex items-center justify-center rounded cursor-pointer shrink-0"
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-5)')}
                  onMouseLeave={e => (e.currentTarget.style.background = '')}>
                  <X size={9} />
                </button>
              </div>
            );
          })}

          {/* SSH session tabs */}
          {tabs.map(t => {
            const isActive = t.session.id === activeId;
            const label = t.session.profile.label || `${t.session.profile.username}@${t.session.profile.host}`;
            const dotColor = t.session.state === 'connected' ? '#50fa7b'
              : t.session.state === 'connecting' ? 'var(--warning)'
              : t.session.state === 'error' ? 'var(--danger)' : 'var(--text-3)';
            return (
              <div key={t.session.id}
                onClick={() => { setActiveId(t.session.id); setSftpSessionId(null); }}
                className="flex items-center gap-1.5 px-3 h-full cursor-pointer select-none shrink-0 group"
                style={{
                  fontSize: 12, maxWidth: 180,
                  color: isActive ? 'var(--text-1)' : 'var(--text-3)',
                  background: isActive ? 'var(--surface-3)' : 'transparent',
                  borderRight: '1px solid var(--border)',
                  borderTop: `2px solid ${isActive ? 'var(--accent)' : 'transparent'}`,
                }}
                onMouseEnter={e => { if (!isActive) e.currentTarget.style.color = 'var(--text-2)'; }}
                onMouseLeave={e => { if (!isActive) e.currentTarget.style.color = 'var(--text-3)'; }}>
                <span className="rounded-full shrink-0" style={{ width: 6, height: 6, background: dotColor }} />
                <span className="truncate">{label}</span>
                <button
                  onClick={e => { e.stopPropagation(); closeTab(t.session.id); }}
                  className="opacity-0 group-hover:opacity-60 hover:!opacity-100 w-4 h-4 flex items-center justify-center rounded cursor-pointer shrink-0"
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-5)')}
                  onMouseLeave={e => (e.currentTarget.style.background = '')}>
                  <X size={9} />
                </button>
              </div>
            );
          })}

          {/* [+] New shell tab button — after last tab */}
          <button
            onClick={addLocalShell}
            className="shrink-0 w-8 h-full flex items-center justify-center cursor-pointer"
            style={{ color: 'var(--text-3)' }}
            title="New shell"
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-1)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-3)')}>
            <Plus size={13} />
          </button>
        </div>

        {/* Drag spacer — fills remaining titlebar space for window dragging */}
        <div className="flex-1 h-full" />
      </div>

      {/* ── Body: sidebar + terminal ── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Server sidebar */}
        <div className="shrink-0 flex flex-col overflow-hidden transition-all"
          style={{ width: sidebarVisible ? 200 : 0, borderRight: sidebarVisible ? '1px solid var(--border)' : 'none' }}>
          {showForm
            ? <ConnectForm
                key={editingProfileId ?? 'new'}
                onConnect={connect}
                onCancel={() => { setShowForm(false); setEditingProfileId(null); }}
                editingId={editingProfileId}
                initialProfile={editingProfileId ? profiles.find(p => p.id === editingProfileId) ?? null : null}
                onSaveEdit={saveProfileEdit}
              />
            : <ServerSidebar
                profiles={profiles}
                tabs={tabs}
                activeId={activeId}
                selectedId={selectedId}
                onSelect={id => setSelectedId(id)}
                onConnect={connect}
                onDelete={deleteProfile}
                onNewForm={() => { setEditingProfileId(null); setShowForm(true); }}
                onModify={id => { setEditingProfileId(id); setShowForm(true); }}
                onOpenSftp={id => { setSftpSessionId(id); setActiveId(id); }}
                onDisconnect={closeTab}
                onForwardPort={id => { setTunnelFormId(id); setActiveId(id); setSftpSessionId(null); }}
              />
          }
        </div>

        {/* ── Terminal area ── */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Local Shell panes — each stays mounted, shown when active */}
          {localShells.map(shell => (
            <div key={shell.id} className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden"
              style={{ display: activeId === shell.id ? 'flex' : 'none' }}>
              <LocalShellPane shellId={shell.id} active={activeId === shell.id} />
            </div>
          ))}

          {/* SSH session panes — all stay mounted, only active one visible */}
          {tabs.map(t => {
            const isActive = t.session.id === activeId && !localShells.some(s => s.id === activeId);
            const isSftp = sftpSessionId === t.session.id;
            return (
              <div key={t.session.id} className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden"
                style={{ display: isActive ? 'flex' : 'none' }}>
                {/* Status bar */}
                <div className="shrink-0 flex items-center gap-2 px-3"
                  style={{ height: 26, borderBottom: '1px solid var(--border)', background: 'var(--surface-1)', fontSize: 11 }}>
                  <ChevronRight size={11} style={{ color: 'var(--text-3)' }} />
                  <span style={{ color: 'var(--text-3)' }}>
                    {t.session.profile.username}@{t.session.profile.host}:{t.session.profile.port}
                  </span>
                  {t.session.state === 'error' && (
                    <span style={{ color: 'var(--danger)' }}>{t.session.error}</span>
                  )}
                  <div className="flex-1" />
                  {t.session.state === 'connected' && isSftp && (
                    <button onClick={() => setSftpSessionId(null)}
                      className="h-5 px-1.5 rounded text-[10px] cursor-pointer mr-1"
                      style={{ background: 'var(--surface-4)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                      ← Terminal
                    </button>
                  )}
                  <button onClick={() => closeTab(t.session.id)}
                    className="w-5 h-5 flex items-center justify-center rounded cursor-pointer"
                    style={{ color: 'var(--text-3)' }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-4)'; e.currentTarget.style.color = 'var(--danger)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = ''; e.currentTarget.style.color = 'var(--text-3)'; }}>
                    <X size={11} />
                  </button>
                </div>

                {/* Connecting state */}
                {t.session.state === 'connecting' && (
                  <div className="flex-1 flex items-center justify-center gap-2" style={{ color: 'var(--text-2)' }}>
                    <Loader2 size={16} className="spin" style={{ color: 'var(--accent)' }} />
                    <span className="text-[13px]">Connecting…</span>
                  </div>
                )}

                {/* Error state */}
                {t.session.state === 'error' && (
                  <div className="flex-1 flex flex-col items-center justify-center gap-3">
                    <WifiOff size={28} style={{ color: 'var(--danger)', opacity: 0.7 }} />
                    <p className="text-[13px]" style={{ color: 'var(--danger)' }}>{t.session.error ?? 'Connection failed'}</p>
                    <button onClick={() => connect(t.session.profile)}
                      className="h-7 px-3 rounded text-[12px] cursor-pointer"
                      style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}>
                      Retry
                    </button>
                  </div>
                )}

                {/* SFTP view */}
                {isSftp && t.session.state === 'connected' && (
                  <SFTPPanel
                    sessionId={t.session.id}
                    serverLabel={t.session.profile.label}
                  />
                )}

                {/* Terminal — always mounted when connected, hidden when SFTP is open */}
                {t.session.state === 'connected' && (
                  <div className={cn('flex-1 flex flex-col min-h-0 min-w-0', isSftp && 'hidden')}>
                    <TerminalPane
                      session={t.session}
                      onReady={(writeFn, writeTermFn) => {
                        writeFns.current.set(t.session.id, writeFn);
                        termWriteFns.current.set(t.session.id, writeTermFn);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {/* No tabs at all — empty state */}
          {!localShells.some(s => s.id === activeId) && !tabs.some(t => t.session.id === activeId) && (
            <div className="flex-1 flex flex-col items-center justify-center gap-4" style={{ color: 'var(--text-3)' }}>
              <Wifi size={32} style={{ opacity: 0.2 }} />
              <div className="text-center">
                <p className="text-[13px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>No active session</p>
                <p className="text-[12px]">Select a server or add a new one</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tunnel form modal */}
      {tunnelFormId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.6)' }}
          onClick={() => setTunnelFormId(null)}>
          <div onClick={e => e.stopPropagation()} className="rounded-lg overflow-hidden"
            style={{ width: 340, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>Forward Port</span>
            </div>
            <TunnelPanel sessionId={tunnelFormId} connected={true} />
            <div className="px-4 py-2" style={{ borderTop: '1px solid var(--border)' }}>
              <button onClick={() => setTunnelFormId(null)}
                className="h-7 px-3 rounded text-[12px] cursor-pointer"
                style={{ background: 'var(--surface-4)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}