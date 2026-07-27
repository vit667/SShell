import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Folder, FileText, ArrowRight, ArrowLeft, RefreshCw,
  Loader2, AlertCircle, Home, FolderOpen, FolderPlus, Trash2, Pencil, Eye, X
} from 'lucide-react';
import type { SFTPEntry } from '../types';

interface LocalEntry { name: string; path: string; type: 'file' | 'directory'; size: number; }
interface Props { sessionId: string; serverLabel: string; }
interface CtxMenuState { x: number; y: number; entry: SFTPEntry | null; isDir: boolean; }

function fmtSize(size: number): string {
  if (size > 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}M`;
  if (size > 1024) return `${(size / 1024).toFixed(0)}K`;
  return `${size}B`;
}

// ── Multi-select helper ────────────────────────────────────────────
function useMultiSelect<T extends { path: string }>(entries: T[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastClicked = useRef<string | null>(null);

  const handleClick = useCallback((path: string, e: React.MouseEvent) => {
    const meta = e.metaKey || e.ctrlKey;
    const shift = e.shiftKey;
    setSelected(prev => {
      if (shift && lastClicked.current) {
        const paths = entries.map(x => x.path);
        const a = paths.indexOf(lastClicked.current);
        const b = paths.indexOf(path);
        if (a >= 0 && b >= 0) {
          const [from, to] = a < b ? [a, b] : [b, a];
          const range = new Set(prev);
          for (let i = from; i <= to; i++) range.add(paths[i]);
          return range;
        }
      }
      if (meta) {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path); else next.add(path);
        return next;
      }
      return new Set([path]);
    });
    lastClicked.current = path;
  }, [entries]);

  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, handleClick, clear, setSelected };
}

// ── Context Menu ───────────────────────────────────────────────────
function ContextMenu({ ctx, onClose, onRename, onDelete, onPreview, onNewFolder }: {
  ctx: CtxMenuState; onClose: () => void; onRename: () => void; onDelete: () => void; onPreview: () => void; onNewFolder: () => void;
}) {
  return (<>
    <div className="fixed inset-0 z-40" onClick={onClose} />
    <div className="fixed z-50 rounded-lg overflow-hidden py-1"
      style={{ left: ctx.x, top: ctx.y, minWidth: 160, background: 'var(--surface-2)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
      {ctx.entry && !ctx.isDir && <CtxBtn label="Preview" icon={<Eye size={12} />} onClick={() => { onPreview(); onClose(); }} />}
      {ctx.entry && <CtxBtn label="Rename" icon={<Pencil size={12} />} onClick={() => { onRename(); onClose(); }} />}
      {ctx.entry && <CtxBtn label="Delete" icon={<Trash2 size={12} />} danger onClick={() => { onDelete(); onClose(); }} />}
      {ctx.entry && <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />}
      <CtxBtn label="New Folder" icon={<FolderPlus size={12} />} onClick={() => { onNewFolder(); onClose(); }} />
    </div>
  </>);
}

function CtxBtn({ label, icon, onClick, danger }: { label: string; icon?: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className="w-full text-left px-3 py-1.5 text-[12px] flex items-center gap-2 cursor-pointer"
      style={{ color: danger ? 'var(--danger)' : 'var(--text-1)', background: 'transparent' }}
      onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-4)')}
      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>{icon}{label}</button>
  );
}

// ── File Preview Modal ─────────────────────────────────────────────
function PreviewModal({ sessionId, filePath, onClose }: { sessionId: string; filePath: string; onClose: () => void }) {
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    window.api.sshSftpReadFile(sessionId, filePath).then(r => {
      setLoading(false);
      if (r.ok) { setContent(r.content ?? ''); setEditContent(r.content ?? ''); }
      else setError(r.error ?? 'Failed to read file');
    });
  }, [sessionId, filePath]);

  const save = async () => {
    setSaving(true);
    const r = await window.api.sshSftpSaveFile(sessionId, filePath, editContent);
    setSaving(false);
    if (r.ok) { setContent(editContent); setEditing(false); }
    else setError(r.error ?? 'Failed to save');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <div className="flex flex-col overflow-hidden shadow-2xl" style={{ width: '70%', maxWidth: 700, height: '70%', maxHeight: 500, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8 }} onClick={e => e.stopPropagation()}>
        <div className="shrink-0 flex items-center justify-between px-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
          <span className="text-[12px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>{filePath.split('/').pop()}</span>
          <div className="flex items-center gap-2">
            {!editing && content !== null && <button onClick={() => setEditing(true)} className="h-6 px-2 rounded text-[10px] cursor-pointer" style={{ background: 'var(--surface-4)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>Edit</button>}
            {editing && <button onClick={save} disabled={saving} className="h-6 px-2 rounded text-[10px] cursor-pointer" style={{ background: 'var(--accent)', color: '#fff' }}>{saving ? '...' : 'Save'}</button>}
            <button onClick={onClose} className="cursor-pointer" style={{ color: 'var(--text-3)' }}><X size={14} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3">
          {loading && <div className="flex justify-center py-8"><Loader2 size={16} className="spin" style={{ color: 'var(--accent)' }} /></div>}
          {error && <p className="text-[12px]" style={{ color: 'var(--danger)' }}>{error}</p>}
          {!loading && !error && !editing && <pre className="text-[11px] font-mono whitespace-pre-wrap break-all" style={{ color: 'var(--text-1)' }}>{content}</pre>}
          {editing && <textarea value={editContent} onChange={e => setEditContent(e.target.value)} className="w-full h-full text-[11px] font-mono outline-none resize-none p-2 rounded" style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }} />}
        </div>
      </div>
    </div>
  );
}

// ── Inline Input ───────────────────────────────────────────────────
function InlineInput({ initial, onSubmit, onCancel }: { initial: string; onSubmit: (v: string) => void; onCancel: () => void }) {
  const [val, setVal] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <input ref={ref} value={val} onChange={e => setVal(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') onSubmit(val); if (e.key === 'Escape') onCancel(); }}
      onBlur={() => onCancel()}
      className="h-6 rounded px-1.5 text-[11px] outline-none w-full"
      style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--accent)' }} />
  );
}

// ── Local file panel (multi-select) ───────────────────────────────
function LocalPanel({ onUpload }: { onUpload: (items: LocalEntry[]) => void }) {
  const [curPath, setCurPath] = useState('~');
  const [entries, setEntries] = useState<LocalEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { selected, handleClick, clear } = useMultiSelect(entries);

  const navigate = useCallback(async (target: string) => {
    setLoading(true); setError(''); clear();
    try {
      const result = await window.api.runCommand(`ls -la "${target}" 2>&1 | head -500`);
      const lines = result.split('\n').slice(1).filter(Boolean);
      const parsed: LocalEntry[] = [];
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 9) continue;
        const name = parts.slice(8).join(' ');
        if (name === '.' || name === '..') continue;
        const isDir = line.startsWith('d');
        const size = parseInt(parts[4] ?? '0', 10) || 0;
        const fullPath = target.replace(/\/$/, '') + '/' + name;
        parsed.push({ name, path: fullPath, type: isDir ? 'directory' : 'file', size });
      }
      setEntries(parsed.sort((a, b) => { if (a.type !== b.type) return a.type === 'directory' ? -1 : 1; return a.name.localeCompare(b.name); }));
      setCurPath(target);
    } catch (e: any) { setError(e.message); }
    setLoading(false);
  }, [clear]);

  useEffect(() => { window.api.runCommand('echo $HOME').then(h => navigate(h.trim() || '~')); }, [navigate]);
  const goUp = () => navigate(curPath.split('/').slice(0, -1).join('/') || '/');

  const selectedEntries = entries.filter(e => selected.has(e.path));
  const hasFiles = selectedEntries.length > 0;

  return (
    <div className="flex flex-col h-full overflow-hidden" style={{ borderRight: '1px solid var(--border)' }}>
      <div className="shrink-0 flex items-center gap-1 px-2 py-1.5" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-3)' }}>
        <span className="text-[10.5px] font-semibold" style={{ color: 'var(--text-2)' }}>Local</span>
        <button onClick={() => window.api.runCommand('echo $HOME').then(h => navigate(h.trim()))} className="ml-auto cursor-pointer" style={{ color: 'var(--text-3)' }} title="Home"><Home size={11} /></button>
        <button onClick={() => navigate(curPath)} className="cursor-pointer" style={{ color: 'var(--text-3)' }} title="Refresh"><RefreshCw size={11} /></button>
      </div>
      <div className="shrink-0 flex items-center gap-1 px-2 py-1 overflow-x-auto" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-2)' }}>
        <button onClick={goUp} className="text-[10px] cursor-pointer shrink-0" style={{ color: 'var(--text-3)' }}>↑</button>
        <span className="text-[10px] truncate" style={{ color: 'var(--text-3)' }}>{curPath}</span>
      </div>
      {error && <div className="shrink-0 flex items-center gap-1 px-2 py-1"><AlertCircle size={10} style={{ color: 'var(--danger)' }} /><span className="text-[10px]" style={{ color: 'var(--danger)' }}>{error}</span></div>}
      <div className="flex-1 overflow-y-auto">
        {loading && <div className="flex justify-center py-4"><Loader2 size={14} className="spin" style={{ color: 'var(--accent)' }} /></div>}
        {!loading && entries.map(e => (
          <div key={e.path} className="flex items-center gap-2 px-2 h-7 cursor-pointer select-none"
            style={{ background: selected.has(e.path) ? 'var(--accent-dim)' : 'transparent', borderLeft: `2px solid ${selected.has(e.path) ? 'var(--accent)' : 'transparent'}` }}
            onClick={ev => handleClick(e.path, ev)}
            onDoubleClick={() => e.type === 'directory' && navigate(e.path)}
            onMouseEnter={ev => { if (!selected.has(e.path)) ev.currentTarget.style.background = 'var(--surface-3)'; }}
            onMouseLeave={ev => { if (!selected.has(e.path)) ev.currentTarget.style.background = 'transparent'; }}>
            {e.type === 'directory' ? <Folder size={12} style={{ color: '#f1fa8c', flexShrink: 0 }} /> : <FileText size={12} style={{ color: 'var(--text-3)', flexShrink: 0 }} />}
            <span className="flex-1 truncate text-[11.5px]" style={{ color: 'var(--text-1)' }}>{e.name}</span>
            {e.type === 'file' && <span className="text-[9.5px] shrink-0" style={{ color: 'var(--text-3)' }}>{fmtSize(e.size)}</span>}
          </div>
        ))}
        {!loading && entries.length === 0 && !error && <p className="text-[11px] text-center py-4" style={{ color: 'var(--text-3)' }}>Empty</p>}
      </div>
      <div className="shrink-0 px-2 py-1 flex items-center justify-between" style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-3)' }}>
        <span className="text-[10px]" style={{ color: 'var(--text-3)' }}>{hasFiles ? `${selectedEntries.length} selected` : `${entries.length} items`}</span>
        {hasFiles && (
          <button onClick={() => onUpload(selectedEntries)} className="flex items-center gap-1 h-5 px-2 rounded text-[10px] cursor-pointer" style={{ background: 'var(--accent)', color: '#fff' }}>
            Upload {selectedEntries.length > 1 ? `(${selectedEntries.length})` : ''} <ArrowRight size={9} />
          </button>
        )}
      </div>
    </div>
  );
}

// ── Remote file panel (multi-select) ──────────────────────────────
function RemotePanel({ sessionId, onDownload, remotePath, onNavigate }: {
  sessionId: string; onDownload: (items: SFTPEntry[]) => void; remotePath: string; onNavigate: (p: string) => void;
}) {
  const [entries, setEntries] = useState<SFTPEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { selected, handleClick, clear } = useMultiSelect(entries);
  const [ctx, setCtx] = useState<CtxMenuState | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [previewFile, setPreviewFile] = useState<string | null>(null);

  const navigate = useCallback(async (target: string) => {
    setLoading(true); setError(''); clear(); setRenaming(null); setCreatingFolder(false);
    const result = await window.api.sshSftpList(sessionId, target);
    setLoading(false);
    if (!result.ok) { setError(result.error ?? 'Failed'); return; }
    setEntries((result.entries ?? []).sort((a, b) => { if (a.type !== b.type) return a.type === 'directory' ? -1 : 1; return a.name.localeCompare(b.name); }));
    onNavigate(target);
  }, [sessionId, onNavigate, clear]);

  useEffect(() => { navigate(remotePath); }, [sessionId]); // eslint-disable-line
  const goUp = () => { if (remotePath === '/') return; const parts = remotePath.split('/').filter(Boolean); navigate(parts.length <= 1 ? '/' : '/' + parts.slice(0, -1).join('/')); };
  const refresh = () => navigate(remotePath);

  const handleCtx = (e: React.MouseEvent, entry: SFTPEntry | null) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, entry, isDir: entry?.type === 'directory' }); };
  const handleRename = async (oldPath: string, newName: string) => {
    if (!newName.trim()) { setRenaming(null); return; }
    const dir = oldPath.split('/').slice(0, -1).join('/') || '/';
    await window.api.sshSftpRename(sessionId, oldPath, dir + '/' + newName.trim());
    setRenaming(null); refresh();
  };
  const handleDelete = async (entry: SFTPEntry) => {
    if (entry.type === 'directory') await window.api.sshSftpRmdir(sessionId, entry.path);
    else await window.api.sshSftpDelete(sessionId, entry.path);
    refresh();
  };
  const handleNewFolder = async (name: string) => {
    if (!name.trim()) { setCreatingFolder(false); return; }
    await window.api.sshSftpMkdir(sessionId, (remotePath === '/' ? '' : remotePath) + '/' + name.trim());
    setCreatingFolder(false); refresh();
  };

  const selectedEntries = entries.filter(e => selected.has(e.path));
  const hasSelected = selectedEntries.length > 0;

  return (
    <div className="flex flex-col h-full overflow-hidden" onContextMenu={e => { if (!(e.target as HTMLElement).closest('[data-entry]')) handleCtx(e, null); }}>
      <div className="shrink-0 flex items-center gap-1 px-2 py-1.5" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-3)' }}>
        <span className="text-[10.5px] font-semibold" style={{ color: 'var(--text-2)' }}>Remote</span>
        <button onClick={() => navigate('/')} className="ml-auto cursor-pointer" style={{ color: 'var(--text-3)' }} title="Root"><Home size={11} /></button>
        <button onClick={() => setCreatingFolder(true)} className="cursor-pointer" style={{ color: 'var(--text-3)' }} title="New Folder"><FolderPlus size={11} /></button>
        <button onClick={refresh} className="cursor-pointer" style={{ color: 'var(--text-3)' }} title="Refresh"><RefreshCw size={11} /></button>
      </div>
      <div className="shrink-0 flex items-center gap-1 px-2 py-1 overflow-x-auto" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-2)' }}>
        <button onClick={goUp} className="text-[10px] cursor-pointer shrink-0" style={{ color: 'var(--text-3)' }}>↑</button>
        <span className="text-[10px] truncate" style={{ color: 'var(--text-3)' }}>{remotePath}</span>
      </div>
      {error && <div className="shrink-0 flex items-center gap-1 px-2 py-1"><AlertCircle size={10} style={{ color: 'var(--danger)' }} /><span className="text-[10px]" style={{ color: 'var(--danger)' }}>{error}</span></div>}
      <div className="flex-1 overflow-y-auto">
        {loading && <div className="flex justify-center py-4"><Loader2 size={14} className="spin" style={{ color: 'var(--accent)' }} /></div>}
        {!loading && creatingFolder && (
          <div className="flex items-center gap-2 px-2 h-7"><FolderPlus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} /><InlineInput initial="new-folder" onSubmit={handleNewFolder} onCancel={() => setCreatingFolder(false)} /></div>
        )}
        {!loading && entries.map(e => (
          <div key={e.path} data-entry className="flex items-center gap-2 px-2 h-7 cursor-pointer select-none"
            style={{ background: selected.has(e.path) ? 'var(--accent-dim)' : 'transparent', borderLeft: `2px solid ${selected.has(e.path) ? 'var(--accent)' : 'transparent'}` }}
            onClick={ev => handleClick(e.path, ev)}
            onDoubleClick={() => e.type === 'directory' ? navigate(e.path) : setPreviewFile(e.path)}
            onContextMenu={ev => handleCtx(ev, e)}
            onMouseEnter={ev => { if (!selected.has(e.path)) ev.currentTarget.style.background = 'var(--surface-3)'; }}
            onMouseLeave={ev => { if (!selected.has(e.path)) ev.currentTarget.style.background = 'transparent'; }}>
            {e.type === 'directory' ? <Folder size={12} style={{ color: '#f1fa8c', flexShrink: 0 }} /> : <FileText size={12} style={{ color: 'var(--text-3)', flexShrink: 0 }} />}
            {renaming === e.path ? <InlineInput initial={e.name} onSubmit={n => handleRename(e.path, n)} onCancel={() => setRenaming(null)} />
              : <span className="flex-1 truncate text-[11.5px]" style={{ color: 'var(--text-1)' }}>{e.name}</span>}
            {e.type === 'file' && renaming !== e.path && <span className="text-[9.5px] shrink-0" style={{ color: 'var(--text-3)' }}>{fmtSize(e.size)}</span>}
          </div>
        ))}
        {!loading && entries.length === 0 && !error && <p className="text-[11px] text-center py-4" style={{ color: 'var(--text-3)' }}>Empty</p>}
      </div>
      <div className="shrink-0 px-2 py-1 flex items-center justify-between" style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-3)' }}>
        <span className="text-[10px]" style={{ color: 'var(--text-3)' }}>{hasSelected ? `${selectedEntries.length} selected` : `${entries.length} items`}</span>
        {hasSelected && (
          <button onClick={() => onDownload(selectedEntries)} className="flex items-center gap-1 h-5 px-2 rounded text-[10px] cursor-pointer" style={{ background: 'var(--surface-4)', color: 'var(--text-1)', border: '1px solid var(--border)' }}>
            <ArrowLeft size={9} /> Download {selectedEntries.length > 1 ? `(${selectedEntries.length})` : ''}
          </button>
        )}
      </div>
      {ctx && <ContextMenu ctx={ctx} onClose={() => setCtx(null)} onRename={() => { if (ctx.entry) setRenaming(ctx.entry.path); }} onDelete={() => { if (ctx.entry) handleDelete(ctx.entry); }} onPreview={() => { if (ctx.entry) setPreviewFile(ctx.entry.path); }} onNewFolder={() => setCreatingFolder(true)} />}
      {previewFile && <PreviewModal sessionId={sessionId} filePath={previewFile} onClose={() => setPreviewFile(null)} />}
    </div>
  );
}

// ── Main SFTP dual-panel view ──────────────────────────────────────
export default function SFTPPanel({ sessionId, serverLabel }: Props) {
  const [transferLog, setTransferLog] = useState<{ msg: string; ok: boolean; ts: number }[]>([]);
  const [remotePath, setRemotePath] = useState('/');

  const addLog = (msg: string, ok: boolean) =>
    setTransferLog(prev => [...prev.slice(-19), { msg, ok, ts: Date.now() }]);

  const handleUpload = async (items: LocalEntry[]) => {
    for (const item of items) {
      const dest = (remotePath === '/' ? '' : remotePath) + '/' + item.name;
      const result = await window.api.sshSftpUpload(sessionId, item.path, dest);
      if (result.ok) addLog(`↑ ${item.name}`, true);
      else addLog(`↑ ${item.name}: ${result.error}`, false);
    }
  };

  const handleDownload = async (items: SFTPEntry[]) => {
    for (const item of items) {
      const isDir = item.type === 'directory';
      const result = await window.api.sshSftpDownload(sessionId, item.path, isDir);
      if (result.ok) addLog(`↓ ${item.name} → ${result.localPath}`, true);
      else addLog(`↓ ${item.name}: ${result.error}`, false);
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden" style={{ background: 'var(--surface-2)' }}>
      <div className="shrink-0 flex items-center gap-2 px-3 py-1.5" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-1)' }}>
        <FolderOpen size={13} style={{ color: 'var(--accent)' }} />
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-1)' }}>Files — {serverLabel}</span>
        <span className="text-[10px] ml-auto" style={{ color: 'var(--text-3)' }}>Ctrl/Cmd+click or Shift+click to multi-select</span>
      </div>
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0"><LocalPanel onUpload={handleUpload} /></div>
        <div className="flex-1 min-w-0"><RemotePanel sessionId={sessionId} onDownload={handleDownload} remotePath={remotePath} onNavigate={setRemotePath} /></div>
      </div>
      {transferLog.length > 0 && (
        <div className="shrink-0 px-3 py-1.5 flex flex-col gap-0.5 overflow-y-auto" style={{ maxHeight: 72, borderTop: '1px solid var(--border)', background: 'var(--surface-1)' }}>
          {transferLog.map(l => (<span key={l.ts} className="text-[10.5px]" style={{ color: l.ok ? 'var(--success)' : 'var(--danger)' }}>{l.msg}</span>))}
        </div>
      )}
    </div>
  );
}
