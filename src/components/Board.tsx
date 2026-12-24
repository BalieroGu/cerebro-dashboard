import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';

export type Column = 'main' | 'side';

export type PanelDef = {
  id: string;
  home: Column; // column used until the user moves it
  fixed?: boolean; // stays where it is; others can be dropped around it
  /** wide = main column form, compact = side column summary. Return null to hide (layout slot is kept). */
  render: (wide: boolean) => ReactNode;
};

type Layout = Record<Column, string[]>;
type Drop = { col: Column; index: number };

const COLUMNS: Column[] = ['main', 'side'];

function loadLayout(key: string): Layout | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (raw && Array.isArray(raw.main) && Array.isArray(raw.side)) return raw;
  } catch { /* corrupted entry: fall back to defaults */ }
  return null;
}

/** Stored order first; panels never placed go to their home column. */
function resolve(stored: Layout | null, panels: PanelDef[]): Layout {
  const out: Layout = { main: [], side: [] };
  const placed = new Set<string>();
  for (const col of COLUMNS) {
    for (const id of stored?.[col] ?? []) {
      if (!placed.has(id)) { out[col].push(id); placed.add(id); } // keep unknown ids: the panel may come back
    }
  }
  for (const p of panels) if (!placed.has(p.id)) out[p.home].push(p.id);
  return out;
}

type Props = { storageKey: string; panels: PanelDef[]; mainHeader?: ReactNode; className?: string };

/** Two-column board: drag a panel left to get its wide form, right to get its compact form. */
export function Board({ storageKey, panels, mainHeader, className = '' }: Props) {
  const [stored, setStored] = useState<Layout | null>(() => loadLayout(storageKey));
  const [armed, setArmed] = useState<string | null>(null); // grip pressed: panel becomes draggable
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [moved, setMoved] = useState<string | null>(null); // last moved panel: scrolled into view and flashed
  const colRefs = { main: useRef<HTMLDivElement>(null), side: useRef<HTMLDivElement>(null) };

  useEffect(() => {
    if (!armed) return;
    const disarm = () => { if (!dragging) setArmed(null); };
    window.addEventListener('pointerup', disarm);
    return () => window.removeEventListener('pointerup', disarm);
  }, [armed, dragging]);

  useEffect(() => {
    if (!moved) return;
    const el = document.querySelector<HTMLElement>(`[data-panel="${CSS.escape(moved)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const t = setTimeout(() => setMoved(null), 1200);
    return () => clearTimeout(t);
  }, [moved]);

  const layout = resolve(stored, panels);
  const byId = new Map(panels.map((p) => [p.id, p]));
  const rendered: Record<Column, { id: string; node: ReactNode; fixed?: boolean }[]> = { main: [], side: [] };
  for (const col of COLUMNS) {
    for (const id of layout[col]) {
      const p = byId.get(id);
      const node = p?.render(col === 'main');
      if (node) rendered[col].push({ id, node, fixed: p?.fixed });
    }
  }

  function save(next: Layout) {
    setStored(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  /** beforeId: insert before it; 'top': first in the column; undefined: last. */
  function moveTo(id: string, col: Column, beforeId?: string) {
    if (byId.get(id)?.fixed) return;
    const next: Layout = { main: layout.main.filter((x) => x !== id), side: layout.side.filter((x) => x !== id) };
    const at = beforeId === 'top' ? 0 : beforeId ? next[col].indexOf(beforeId) : -1;
    if (at >= 0) next[col].splice(at, 0, id);
    else next[col].push(id);
    save(next);
    setMoved(id);
  }

  function onDragOver(col: Column, e: DragEvent) {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const items = [...(colRefs[col].current?.querySelectorAll<HTMLElement>(':scope > .panel') ?? [])];
    let index = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    if (index < 0) index = items.length;
    if (drop?.col !== col || drop.index !== index) setDrop({ col, index });
  }

  function onDrop(col: Column, e: DragEvent) {
    e.preventDefault();
    if (dragging && drop) {
      const visible = rendered[col].map((r) => r.id);
      const before = visible.slice(drop.index).find((id) => id !== dragging);
      moveTo(dragging, col, before);
    }
    endDrag();
  }

  function endDrag() {
    setDragging(null);
    setArmed(null);
    setDrop(null);
  }

  const reset = stored && (
    <button className="board-reset small" onClick={() => { localStorage.removeItem(storageKey); setStored(null); }}>
      restaurar layout
    </button>
  );

  return (
    <div className={`today board ${className} ${dragging ? 'is-dragging' : ''}`}>
      {COLUMNS.map((col) => (
        <div
          key={col}
          ref={colRefs[col]}
          className={col === 'main' ? 'today-main' : 'today-side'}
          onDragOver={(e) => onDragOver(col, e)}
          onDrop={(e) => onDrop(col, e)}
        >
          {col === 'main' && mainHeader}
          {rendered[col].map(({ id, node, fixed }, i) => (
            <PanelSlot
              key={id}
              id={id}
              fixed={fixed}
              showLine={drop?.col === col && drop.index === i}
              draggable={armed === id}
              dragging={dragging === id}
              moveLabel={col === 'main' ? 'Mover para a direita (resumo)' : 'Mover para a esquerda (expandido)'}
              moveIcon={col === 'main' ? '→' : '←'}
              onArm={() => setArmed(id)}
              flash={moved === id}
              onMove={() => moveTo(id, col === 'main' ? 'side' : 'main', 'top')}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
                setDragging(id);
              }}
              onDragEnd={endDrag}
            >
              {node}
            </PanelSlot>
          ))}
          {drop?.col === col && drop.index === rendered[col].length && <div className="drop-line" />}
          {dragging && rendered[col].length === 0 && <div className="drop-empty">Solte aqui</div>}
          {col === 'side' && reset}
        </div>
      ))}
    </div>
  );
}

type SlotProps = {
  id: string;
  flash: boolean;
  children: ReactNode;
  fixed?: boolean;
  showLine: boolean;
  draggable: boolean;
  dragging: boolean;
  moveLabel: string;
  moveIcon: string;
  onArm: () => void;
  onMove: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
};

function PanelSlot({ id, flash, children, fixed, showLine, draggable, dragging, moveLabel, moveIcon, onArm, onMove, onDragStart, onDragEnd }: SlotProps) {
  return (
    <>
      {showLine && <div className="drop-line" />}
      <div
        data-panel={id}
        className={`panel ${dragging ? 'is-dragged' : ''} ${flash ? 'is-flash' : ''}`}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      >
        {!fixed && (
          <div className="panel-tools">
            <span className="panel-grip" onPointerDown={onArm} title="Arrastar">⠿</span>
            <button className="panel-move" onClick={onMove} title={moveLabel} aria-label={moveLabel}>{moveIcon}</button>
          </div>
        )}
        {children}
      </div>
    </>
  );
}
