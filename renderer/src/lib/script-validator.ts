/**
 * Returns true if the script content is effectively empty
 * (only blank lines and comment lines starting with #).
 */
export function isScriptEmpty(content: string): boolean {
  return content
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#'))
    .length === 0;
}
