import { useState } from 'react';
import SettingsModal from './components/SettingsModal';
import SSHView from './views/SSHView';

export default function AppLayout() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden" style={{ background: 'var(--bg)', color: 'var(--text-1)' }}>
      <SSHView onOpenSettings={() => setSettingsOpen(true)} />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onApplied={async () => {}}
      />
    </div>
  );
}
