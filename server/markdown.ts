import { parse as parseYaml } from 'yaml';

// "- [ ] text", "* [x] text"... groups: indent, bullet, status char, rest
export const TASK_RE = /^(\s*)([-*+]) \[(.)\] (.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const DONE_RE = /\s*✅\s*(\d{4}-\d{2}-\d{2})/;
const PINNED_RE = /\s*📅\s*(\d{4}-\d{2}-\d{2})/;
const LOCKED_RE = /\s*🔒\s*(\d{4}-\d{2}-\d{2})/;
// "⏱ 40min", "⏱ 1h30", "⏱ 2h": time this step takes (overrides the goal's "duracao").
const DURATION_RE = /\s*⏱\uFE0F?\s*(\d+\s*h(?:\s*\d+\s*(?:min|m)?)?|\d+\s*(?:min|m))(?![\w])/u;
// Other Obsidian Tasks date markers we do not use but should hide from display.
const OTHER_DATE_MARKERS_RE = /\s*[⏳🛫➕❌]\s*\d{4}-\d{2}-\d{2}/gu;
const WIKILINK_RE = /\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]/g;

export type Frontmatter = Record<string, unknown>;

/** "1h30", "2h", "45min", "45m", 90 (minutes) → minutes; undefined when unparseable. */
export function parseDuration(value: unknown): number | undefined {
  if (typeof value === 'number' && value > 0) return Math.round(value);
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase().replace(/\s+/g, '');
  const hm = v.match(/^(\d+(?:[.,]\d+)?)h(?:(\d+)(?:min|m)?)?$/);
  if (hm) return Math.round(parseFloat(hm[1].replace(',', '.')) * 60 + (hm[2] ? +hm[2] : 0));
  const m = v.match(/^(\d+)(?:min|m)?$/);
  return m && +m[1] > 0 ? +m[1] : undefined;
}

export type ParsedTask = {
  line: number;
  raw: string;
  indent: number;
  done: boolean;
  cancelled: boolean;
  inReview: boolean;
  doneDate?: string;
  pinned?: string;
  lockedUntil?: string;
  minutes?: number;
  text: string;
  section?: string;
};

export function splitFrontmatter(lines: string[]): { fm: Frontmatter; bodyStart: number } {
  if (lines[0]?.trim() !== '---') return { fm: {}, bodyStart: 0 };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end === -1) return { fm: {}, bodyStart: 0 };
  try {
    const parsed = parseYaml(lines.slice(1, end).join('\n'));
    return { fm: parsed && typeof parsed === 'object' ? (parsed as Frontmatter) : {}, bodyStart: end + 1 };
  } catch {
    // Malformed YAML: treat as plain note instead of crashing the whole scan.
    return { fm: {}, bodyStart: end + 1 };
  }
}

/** Replace [[target|alias]] with alias (or target basename) for display. */
export function stripWikilinks(text: string): string {
  return text.replace(WIKILINK_RE, (_m, target: string, alias?: string) =>
    alias ?? target.split('/').pop()!.replace(/\.md$/, ''),
  );
}

/** Lower-cased basenames of every [[wikilink]] in the text. */
export function extractLinks(text: string): Set<string> {
  const links = new Set<string>();
  for (const m of text.matchAll(WIKILINK_RE)) {
    links.add(m[1].trim().split('/').pop()!.replace(/\.md$/, '').toLowerCase());
  }
  return links;
}

export function parseTasks(lines: string[], bodyStart: number): ParsedTask[] {
  const tasks: ParsedTask[] = [];
  let section: string | undefined;
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(HEADING_RE);
    if (heading) {
      // H1 is the note title, not a section.
      if (heading[1].length > 1) section = stripWikilinks(heading[2]);
      continue;
    }
    const m = line.match(TASK_RE);
    if (!m) continue;
    const [, indent, , status, rest] = m;
    const text = stripWikilinks(
      rest.replace(DONE_RE, '').replace(PINNED_RE, '').replace(LOCKED_RE, '').replace(DURATION_RE, '').replace(OTHER_DATE_MARKERS_RE, ''),
    ).trim();
    tasks.push({
      line: i,
      raw: line,
      indent: indent.replace(/\t/g, '    ').length,
      done: status === 'x' || status === 'X',
      cancelled: status === '-',
      inReview: status === '/', // submitted, awaiting approval
      doneDate: rest.match(DONE_RE)?.[1],
      pinned: rest.match(PINNED_RE)?.[1],
      lockedUntil: rest.match(LOCKED_RE)?.[1],
      minutes: parseDuration(rest.match(DURATION_RE)?.[1]),
      text,
      section,
    });
  }
  return tasks;
}

/** First meaningful prose line of the body (skips headings, tasks and empty lines). */
/**
 * Intro block of a note: everything between the H1 and the first H2+ heading or task,
 * as markdown (blockquote markers removed, wikilinks kept for the client to render).
 */
export function introBlock(lines: string[], bodyStart: number): string | undefined {
  const out: string[] = [];
  for (let i = bodyStart; i < lines.length; i++) {
    const raw = lines[i];
    const h = raw.trim().match(HEADING_RE);
    if (h && h[1].length === 1 && !out.length) continue; // the title
    if (h || TASK_RE.test(raw)) break;
    if (raw.trim() === '---') continue;
    out.push(raw.replace(/^\s*>\s?/, '').replace(/\s+$/, ''));
  }
  const text = out.join('\n').replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n');
  return text || undefined;
}

/** First paragraph of a markdown block, joined into one line (markdown kept). */
export function leadParagraph(md: string | undefined): string | undefined {
  if (!md) return undefined;
  const para = md.split(/\n\s*\n/)[0].split('\n').filter((l) => !/^\s*[-*]\s/.test(l)).join(' ').trim();
  return para || undefined;
}

export function firstParagraph(lines: string[], bodyStart: number): string | undefined {
  for (let i = bodyStart; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || HEADING_RE.test(l) || TASK_RE.test(lines[i]) || l === '---') continue;
    return stripWikilinks(l.replace(/^>\s*/, '').replace(/^[-*]\s+/, '')).trim() || undefined;
  }
  return undefined;
}
