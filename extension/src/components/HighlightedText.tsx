import { Fragment, memo } from 'react';

export function buildHighlightPattern(query: string): RegExp | null {
  const tokens = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(token => token.toLowerCase())
    )
  )
    .sort((a, b) => b.length - a.length)
    .map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  if (tokens.length === 0) return null;
  return new RegExp(`(${tokens.join('|')})`, 'gi');
}

interface HighlightedTextProps {
  text: string;
  pattern: RegExp | null;
}

export const HighlightedText = memo(function HighlightedText({ text, pattern }: HighlightedTextProps) {
  if (!pattern) return <>{text}</>;
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className="search-mark">
            {part}
          </mark>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        )
      )}
    </>
  );
});
