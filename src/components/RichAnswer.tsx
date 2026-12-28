import type { ReactNode } from 'react';

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) parts.push(line.slice(lastIdx, match.index));
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      parts.push(<del key={`${keyPrefix}-d-${idx++}`}>{tok.slice(2, -2)}</del>);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(<code key={`${keyPrefix}-c-${idx++}`}>{tok.slice(1, -1)}</code>);
    } else {
      const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (linkMatch) {
        parts.push(
          <a key={`${keyPrefix}-a-${idx++}`} href={linkMatch[2]} target="_blank" rel="noreferrer">
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(tok);
      }
    }
    lastIdx = match.index + tok.length;
  }
  if (lastIdx < line.length) parts.push(line.slice(lastIdx));
  return parts;
}

/**
 * Zero-dependency safe markdown renderer for deep reasoned answers
 * (headings, bold, strikethrough, inline code, links, lists, blockquotes, hr & tables).
 */
export function RichAnswer({ text }: { text: string }) {
  const lines = String(text || '').split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listBuf: string[] = [];
  let ordered = false;
  let tableBuf: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];

  const flushList = (key: string) => {
    if (!listBuf.length) return;
    const Tag = ordered ? 'ol' : 'ul';
    blocks.push(
      <Tag key={key} className="rich-list">
        {listBuf.map((item, i) => (
          <li key={i}>{renderInline(item, `${key}-${i}`)}</li>
        ))}
      </Tag>,
    );
    listBuf = [];
  };

  const flushTable = (key: string) => {
    if (tableBuf.length < 2) {
      tableBuf.forEach((r, idx) => blocks.push(<p key={`${key}-p-${idx}`} className="rich-p">{renderInline(r, `${key}-${idx}`)}</p>));
      tableBuf = [];
      return;
    }
    const parseRow = (r: string) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const header = parseRow(tableBuf[0]);
    const bodyRows = tableBuf.slice(1).filter((r) => !/^[|\s:-]+$/.test(r)).map(parseRow);
    blocks.push(
      <div key={key} className="rich-table-wrap">
        <table className="rich-table">
          <thead>
            <tr>{header.map((h, i) => <th key={i}>{renderInline(h, `${key}-h-${i}`)}</th>)}</tr>
          </thead>
          <tbody>
            {bodyRows.map((row, ri) => (
              <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{renderInline(cell, `${key}-c-${ri}-${ci}`)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    tableBuf = [];
  };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (line.startsWith('```')) {
      flushList(`cl-${i}`);
      flushTable(`ct-${i}`);
      if (inCode) {
        blocks.push(
          <pre key={`code-${i}`} className="rich-pre">
            <code>{codeBuf.join('\n')}</code>
          </pre>,
        );
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      return;
    }
    if (inCode) {
      codeBuf.push(raw);
      return;
    }
    if (!line) {
      flushList(`l-${i}`);
      flushTable(`t-${i}`);
      return;
    }
    if (line.startsWith('|') && line.endsWith('|')) {
      flushList(`tl-${i}`);
      tableBuf.push(line);
      return;
    }
    flushTable(`pt-${i}`);

    if (/^---+$/.test(line)) {
      flushList(`hrl-${i}`);
      blocks.push(<hr key={`hr-${i}`} className="rich-hr" />);
      return;
    }
    const ulMatch = line.match(/^[-*•]\s+(.*)$/);
    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (ulMatch) {
      if (ordered && listBuf.length) flushList(`ol-${i}`);
      ordered = false;
      listBuf.push(ulMatch[1]);
      return;
    }
    if (olMatch) {
      if (!ordered && listBuf.length) flushList(`ul-${i}`);
      ordered = true;
      listBuf.push(olMatch[1]);
      return;
    }
    flushList(`pre-${i}`);
    if (line.startsWith('> ')) {
      blocks.push(<blockquote key={`q-${i}`} className="rich-quote">{renderInline(line.slice(2), `q-${i}`)}</blockquote>);
      return;
    }
    const hMatch = line.match(/^#{1,3}\s+(.*)$/);
    if (hMatch) {
      blocks.push(<h4 key={`h-${i}`} className="rich-h">{renderInline(hMatch[1], `h-${i}`)}</h4>);
      return;
    }
    blocks.push(<p key={`p-${i}`} className="rich-p">{renderInline(line, `p-${i}`)}</p>);
  });
  flushList('end-l');
  flushTable('end-t');

  return <div className="rich-answer">{blocks}</div>;
}
