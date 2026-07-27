/**
 * Преобразует ответ ассистента: блоки ```tool с JSON — в короткую заметку, без сырого JSON.
 * Поддерживает незакрытый ```tool при стриминге.
 */
export function formatAssistantTextForDisplay(text: string): string {
  if (!text) return text;

  let s = text;

  s = s.replace(/```\s*tool\s*\n([\s\S]*?)```/g, (_, body) => toolFenceToBlockquote(body));
  s = s.replace(/```\s*json\s*\n\s*(\{[\s\S]*?"tool"[\s\S]*?})\s*```/g, (_, json) => {
    try {
      return toolFenceToBlockquote(json);
    } catch {
      return '';
    }
  });
  s = s.replace(/```\s*\n(\{[\s\S]*?"tool"\s*:\s*"[^"]+"[\s\S]*?})\s*```/g, (full, json) => {
    try {
      return toolFenceToBlockquote(json);
    } catch {
      return full;
    }
  });

  const openIdx = s.search(/```\s*tool\s*\n/i);
  if (openIdx >= 0) {
    const tail = s.slice(openIdx);
    const closeIdx = tail.indexOf('```', 4);
    if (closeIdx < 0) {
      s = s.slice(0, openIdx) + '\n\n> *Готовлю вызов инструмента…*\n\n';
    }
  }

  return s.replace(/\n{4,}/g, '\n\n\n').trimEnd();
}

function toolFenceToBlockquote(jsonBody: string): string {
  const trimmed = jsonBody.trim();
  try {
    const j = JSON.parse(trimmed);
    const t = (j as { tool?: string }).tool;
    if (!t) return '';
    const p = (j as { params?: Record<string, unknown> }).params ?? (j as { arguments?: Record<string, unknown> }).arguments;
    const lines: string[] = [];
    if (p && typeof p === 'object') {
      for (const [k, v] of Object.entries(p)) {
        const str = String(v);
        const short = str.length > 120 ? `${str.slice(0, 120)}…` : str;
        lines.push(`> **${k}** · \`${short.replace(/`/g, "'")}\``);
      }
    }
    return `\n\n> **Инструмент** \`${t}\`  \n${lines.length ? `${lines.join('  \n')}` : '> *(без параметров)*'}\n\n`;
  } catch {
    return '\n\n> *Вызов инструмента*\n\n';
  }
}
