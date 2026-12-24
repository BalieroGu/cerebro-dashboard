import type { MouseEvent } from 'react';
import type { Goal } from '../../shared/types.ts';
import { obsidianUrl } from '../format.ts';

const ICON = { url: '↗', vscode: '⌨', pasta: '📁' } as const;

/** `vault`: when given, an "Obsidian" button opening the goal's note comes first. */
type Props = { goal: Goal; vault?: string; onError?: (msg: string) => void; compact?: boolean };

/** Buttons for the goal's "atalhos": web links open in a new tab, folders are opened by the local server. */
export function Shortcuts({ goal, vault, onError, compact }: Props) {
  if (!goal.shortcuts.length && !vault) return null;

  async function openLocal(e: MouseEvent, index: number) {
    e.stopPropagation(); // shortcuts live inside clickable cards
    const res = await fetch('/api/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goalId: goal.id, index }),
    });
    if (!res.ok) onError?.((await res.json()).error ?? 'Não consegui abrir o atalho');
  }

  return (
    <div className={`shortcuts ${compact ? 'is-compact' : ''}`}>
      {vault && (
        <a className="shortcut" href={obsidianUrl(vault, goal.path)} onClick={(e) => e.stopPropagation()} title={`Abrir no Obsidian: ${goal.path}`}>
          <span className="shortcut-icon">◆</span>Obsidian
        </a>
      )}
      {goal.shortcuts.map((s, i) =>
        s.kind === 'url' ? (
          <a key={i} className="shortcut" href={s.target} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={s.target}>
            <span className="shortcut-icon">{ICON.url}</span>{s.label}
          </a>
        ) : (
          <button key={i} className="shortcut" onClick={(e) => openLocal(e, i)} title={`${s.kind === 'vscode' ? 'Abrir no VS Code' : 'Abrir no Finder'}: ${s.target}`}>
            <span className="shortcut-icon">{ICON[s.kind]}</span>{s.label}
          </button>
        ),
      )}
    </div>
  );
}
