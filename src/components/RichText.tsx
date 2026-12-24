import { Fragment, type ReactNode } from 'react';
import type { Goal } from '../../shared/types.ts';
import { obsidianUrl } from '../format.ts';

type LinkCtx = {
  vaultName?: string;
  goals?: Goal[];
  onOpenGoal?: (g: Goal) => void;
  interactive: boolean; // false inside clickable cards: links render as plain highlighted text
};

const MONTHS = 'jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez';
// Order matters: the first alternative that matches at a position wins.
const TOKEN_RE = new RegExp(
  [
    String.raw`\[\[[^\]]+\]\]`, // [[wikilink|alias]]
    String.raw`\[[^\]]+\]\([^)\s]+\)`, // [text](url)
    String.raw`\*\*[^*]+\*\*`, // **bold**
    String.raw`~~[^~]+~~`,
    '`[^`]+`',
    String.raw`https?://[^\s)]+`,
    String.raw`(?<![\w/])_[^_\n]+_(?![\w])`, // _italic_ (not inside snake_case)
    String.raw`~?\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b`, // 24/07/2027, 15/03
    String.raw`\b\d{4}-\d{2}-\d{2}\b`, // 2027-10-30
    String.raw`~?\b(?:${MONTHS})/\d{4}\b`, // mar/2028
  ].join('|'),
  'g',
);
const DATE_RE = new RegExp(String.raw`^~?(?:\d{1,2}/\d{1,2}(?:/\d{2,4})?|\d{4}-\d{2}-\d{2}|(?:${MONTHS})/\d{4})$`);

function renderInline(text: string, ctx: LinkCtx): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<Fragment key={at}>{renderToken(tok, ctx)}</Fragment>);
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderToken(tok: string, ctx: LinkCtx): ReactNode {
  if (tok.startsWith('[[')) {
    const [target, alias] = tok.slice(2, -2).split('|');
    const label = alias ?? target.replace(/_/g, ' ');
    const goal = ctx.goals?.find((g) => g.name === target);
    if (!ctx.interactive) return <span className="rt-wiki">{label}</span>;
    if (goal && ctx.onOpenGoal) {
      return <button className="rt-wiki" onClick={() => ctx.onOpenGoal!(goal)} title={`Abrir a meta ${goal.name}`}>{label}</button>;
    }
    return ctx.vaultName
      ? <a className="rt-wiki" href={obsidianUrl(ctx.vaultName, target)} title="Abrir no Obsidian">{label}</a>
      : <span className="rt-wiki">{label}</span>;
  }
  const md = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
  if (md) {
    return ctx.interactive
      ? <a className="rt-link" href={md[2]} target="_blank" rel="noreferrer">{renderInline(md[1], ctx)}</a>
      : <span className="rt-link">{renderInline(md[1], ctx)}</span>;
  }
  if (/^https?:\/\//.test(tok)) {
    const short = tok.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    return ctx.interactive
      ? <a className="rt-link" href={tok} target="_blank" rel="noreferrer">{short}</a>
      : <span className="rt-link">{short}</span>;
  }
  if (tok.startsWith('**')) return <strong className="rt-key">{renderInline(tok.slice(2, -2), ctx)}</strong>;
  if (tok.startsWith('~~')) return <s>{tok.slice(2, -2)}</s>;
  if (tok.startsWith('`')) return <code>{tok.slice(1, -1)}</code>;
  if (tok.startsWith('_')) return <em>{renderInline(tok.slice(1, -1), ctx)}</em>;
  if (DATE_RE.test(tok)) return <span className="rt-date">{tok}</span>;
  return tok;
}

type Block = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] };

/** Groups lines into paragraphs and bullet lists (blank line = block break). */
function toBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  const flushPara = () => { if (para.length) blocks.push({ kind: 'p', text: para.join(' ') }); para = []; };
  const flushList = () => { if (list) blocks.push({ kind: 'ul', items: list }); list = null; };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const bullet = raw.match(/^\s*[-*+]\s+(.*)$/);
    if (!line) { flushPara(); flushList(); continue; }
    if (bullet) { flushPara(); (list ??= []).push(bullet[1]); continue; }
    if (list && /^\s{2,}/.test(raw)) { list[list.length - 1] += ` ${line}`; continue; } // wrapped list item
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}

type Props = {
  text: string;
  vaultName?: string;
  goals?: Goal[];
  onOpenGoal?: (g: Goal) => void;
  inline?: boolean; // single paragraph, non-interactive (cards)
  className?: string;
};

/** Markdown-lite renderer for goal descriptions: paragraphs, lists, emphasis, links and highlighted dates. */
export function RichText({ text, vaultName, goals, onOpenGoal, inline, className = '' }: Props) {
  const ctx: LinkCtx = { vaultName, goals, onOpenGoal, interactive: !inline };
  if (inline) return <p className={`rich is-inline ${className}`}>{renderInline(text, ctx)}</p>;
  return (
    <div className={`rich ${className}`}>
      {toBlocks(text).map((b, i) =>
        b.kind === 'p'
          ? <p key={i}>{renderInline(b.text, ctx)}</p>
          : <ul key={i}>{b.items.map((it, j) => <li key={j}>{renderInline(it, ctx)}</li>)}</ul>,
      )}
    </div>
  );
}
