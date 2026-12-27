import React from 'react';

function isSafeUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return false;
  if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

const INLINE_TOKEN_SOURCE =
  '(`[^`]+`)|(\\[[^\\]]+\\]\\(([^)\\s]+)\\))|(\\*\\*[^*]+?\\*\\*)|(~~[^~]+?~~)|(\\*[^*\\n]+?\\*)|((?<![A-Za-z0-9])_[^_\\n]+?_(?![A-Za-z0-9]))';

function renderInline(text, keyPrefix = 'in', depth = 0) {
  const str = String(text || '');
  if (depth > 4) return [str];

  const re = new RegExp(INLINE_TOKEN_SOURCE, 'g');
  const nodes = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  let match;
  while ((match = re.exec(str)) !== null) {
    if (!match[0].length) {
      re.lastIndex += 1;
      continue;
    }

    if (match.index > lastIndex) {
      nodes.push(str.slice(lastIndex, match.index));
    }

    const [full, codeTok, linkTok, linkUrl, boldTok, strikeTok, starItalicTok, underItalicTok] =
      match;
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (codeTok) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-slate-800 px-1 py-0.5 text-[0.9em] text-cyan-200 font-mono"
        >
          {codeTok.slice(1, -1)}
        </code>
      );
    } else if (linkTok) {
      const closeBracket = linkTok.indexOf('](');
      const label = linkTok.slice(1, closeBracket);
      if (isSafeUrl(linkUrl)) {
        nodes.push(
          <a
            key={key}
            href={linkUrl}
            target={linkUrl.startsWith('mailto:') ? undefined : '_blank'}
            rel={linkUrl.startsWith('mailto:') ? undefined : 'noopener noreferrer'}
            onClick={(e) => e.stopPropagation()}
            className="text-cyan-300 underline decoration-cyan-500/60 underline-offset-2 hover:text-cyan-200 transition"
          >
            {renderInline(label, `${key}-l`, depth + 1)}
          </a>
        );
      } else {
        nodes.push(full);
      }
    } else if (boldTok) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInline(boldTok.slice(2, -2), `${key}-b`, depth + 1)}
        </strong>
      );
    } else if (strikeTok) {
      nodes.push(
        <del key={key} className="line-through text-slate-400">
          {renderInline(strikeTok.slice(2, -2), `${key}-s`, depth + 1)}
        </del>
      );
    } else if (starItalicTok || underItalicTok) {
      const tok = starItalicTok || underItalicTok;
      nodes.push(
        <em key={key} className="italic">
          {renderInline(tok.slice(1, -1), `${key}-i`, depth + 1)}
        </em>
      );
    } else {
      nodes.push(full);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < str.length) {
    nodes.push(str.slice(lastIndex));
  }

  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const HR_RE = /^\s*(?:---|\*\*\*)\s*$/;
const UL_RE = /^\s*(?:[-*•])\s+(.+)$/;
const OL_RE = /^\s*\d+\.\s+(.+)$/;
const BQ_RE = /^\s*>\s?(.*)$/;

/**
 * Safe, zero-dependency Markdown renderer using React elements only (no dangerouslySetInnerHTML).
 * Supports headings (#, ##, ###), bold, italic, strikethrough, inline code, links,
 * unordered/ordered lists, blockquotes, horizontal rules, and paragraphs.
 */
export default function MarkdownText({ text, className = '' }) {
  if (!text) return null;

  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push(<hr key={`hr-${i}`} className="border-slate-800 my-2" />);
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].trim();
      const headingCls =
        level === 1
          ? 'text-base sm:text-lg font-bold text-white pt-1'
          : level === 2
            ? 'text-sm sm:text-base font-bold text-white pt-1'
            : 'text-xs sm:text-sm font-bold text-white pt-0.5';
      const Tag = level === 1 ? 'h3' : level === 2 ? 'h4' : 'h5';
      blocks.push(
        <Tag key={`h-${i}`} className={headingCls}>
          {renderInline(content, `h-${i}`)}
        </Tag>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (BQ_RE.test(line)) {
      const quoteLines = [];
      const start = i;
      while (i < lines.length && BQ_RE.test(lines[i])) {
        quoteLines.push(lines[i].match(BQ_RE)[1]);
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${start}`}
          className="border-l-2 border-cyan-500/50 pl-3 text-slate-300 italic space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <React.Fragment key={`bql-${start}-${idx}`}>
              {idx > 0 && <br />}
              {renderInline(ql, `bq-${start}-${idx}`)}
            </React.Fragment>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (UL_RE.test(line)) {
      const items = [];
      const start = i;
      while (i < lines.length && UL_RE.test(lines[i])) {
        items.push(lines[i].match(UL_RE)[1]);
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${start}`} className="list-disc pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={`uli-${start}-${idx}`}>{renderInline(item, `ul-${start}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (OL_RE.test(line)) {
      const items = [];
      const start = i;
      while (i < lines.length && OL_RE.test(lines[i])) {
        items.push(lines[i].match(OL_RE)[1]);
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="list-decimal pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={`oli-${start}-${idx}`}>{renderInline(item, `ol-${start}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (stop before blank line or another block construct)
    const paraLines = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !HR_RE.test(lines[i]) &&
      !HEADING_RE.test(lines[i]) &&
      !BQ_RE.test(lines[i]) &&
      !UL_RE.test(lines[i]) &&
      !OL_RE.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${start}`}>
        {paraLines.map((pl, idx) => (
          <React.Fragment key={`pl-${start}-${idx}`}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${start}-${idx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className={`space-y-2 break-words ${className}`}>{blocks}</div>;
}
