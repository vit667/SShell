const FONT_FAMILY_KEY = 'ssh:termFontFamily';
const FONT_SIZE_KEY = 'ssh:termFontSize';
const DEFAULT_SHELL_KEY = 'ssh:defaultShell';

export const SSH_TERMINAL_SETTINGS_EVENT = 'ssh-terminal-settings';

const DEFAULT_FAMILY = "'JetBrains Mono', 'Fira Code', ui-monospace, monospace";
const DEFAULT_SIZE = 13;

export function getSshTerminalFont(): { fontFamily: string; fontSize: number } {
  try {
    const fontFamily = localStorage.getItem(FONT_FAMILY_KEY) || DEFAULT_FAMILY;
    const n = Number(localStorage.getItem(FONT_SIZE_KEY) ?? DEFAULT_SIZE);
    const fontSize = Number.isFinite(n) ? Math.min(32, Math.max(8, n)) : DEFAULT_SIZE;
    return { fontFamily, fontSize };
  } catch {
    return { fontFamily: DEFAULT_FAMILY, fontSize: DEFAULT_SIZE };
  }
}

export function saveSshTerminalFont(fontFamily: string, fontSize: number) {
  const sz = Math.min(32, Math.max(8, Math.round(fontSize)));
  localStorage.setItem(FONT_FAMILY_KEY, fontFamily.trim() || DEFAULT_FAMILY);
  localStorage.setItem(FONT_SIZE_KEY, String(sz));
  window.dispatchEvent(new CustomEvent(SSH_TERMINAL_SETTINGS_EVENT));
}

export function getDefaultShell(): string {
  return localStorage.getItem(DEFAULT_SHELL_KEY) || '';
}

export function saveDefaultShell(shell: string) {
  localStorage.setItem(DEFAULT_SHELL_KEY, shell.trim());
}
