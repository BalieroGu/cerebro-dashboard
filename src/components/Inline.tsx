import { Fragment } from 'react';

const TOKEN_RE = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|_[^_]+_)/g;

/** Renders the small subset of inline markdown used in step text. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(TOKEN_RE).map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) return <s key={i}>{part.slice(2, -2)}</s>;
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
        if (part.startsWith('_') && part.endsWith('_') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}
