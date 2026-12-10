import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

/**
 * Minimal, safe Markdown for release notes and licence notices (plan S15):
 * headings, paragraphs, bullet/numbered lists, pipe tables, rules, block
 * quotes, code fences and inline `code`, **bold**, *italic* and links.
 * Raw HTML is never interpreted (it stays visible text) and links render as
 * plain text with the address as `title` – nothing in the notes can run
 * script or navigate the webview.
 */

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'code'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'rule' };

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'link'; children: MdInline[]; href: string };

const LIST_ITEM = /^\s{0,3}(?:[-*+]|(\d+)[.)])\s+(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

/** Splits Markdown into blocks (line based, no nesting beyond lists). */
export function parseBlocks(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i] ?? '')) {
        body.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = Math.min(4, heading[1]?.length ?? 1) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: heading[2] ?? '' });
      i += 1;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (line.includes('|') && TABLE_SEPARATOR.test(lines[i + 1] ?? '')) {
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        rows.push(splitRow(lines[i] ?? ''));
        i += 1;
      }
      blocks.push({ type: 'table', header, rows });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? '';
        const match = LIST_ITEM.exec(current);
        if (match && (match[1] !== undefined) === ordered) {
          items.push(match[2] ?? '');
        } else if (current.trim() !== '' && /^\s{2,}/.test(current) && items.length > 0) {
          items[items.length - 1] = `${items[items.length - 1] ?? ''} ${current.trim()}`;
        } else {
          break;
        }
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i] ?? '')) {
        body.push((lines[i] ?? '').replace(/^\s{0,3}>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', text: body.join(' ') });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? '';
      if (
        current.trim() === '' ||
        /^\s{0,3}(#{1,6}\s|```|>)/.test(current) ||
        /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(current) ||
        LIST_ITEM.test(current)
      ) {
        break;
      }
      body.push(current.trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: body.join(' ') });
  }
  return blocks;
}

/** Parses inline Markdown; unknown syntax stays literal text. */
export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ type: 'text', text: buffer });
    buffer = '';
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const code = /^`([^`]+)`/.exec(rest);
    if (code) {
      flush();
      out.push({ type: 'code', text: code[1] ?? '' });
      i += code[0].length;
      continue;
    }
    const strong = /^(\*\*|__)(.+?)\1/.exec(rest);
    if (strong) {
      flush();
      out.push({ type: 'strong', children: parseInline(strong[2] ?? '') });
      i += strong[0].length;
      continue;
    }
    const em = /^([*_])(?!\s)(.+?)(?<!\s)\1(?![*_\w])/.exec(rest);
    if (em) {
      flush();
      out.push({ type: 'em', children: parseInline(em[2] ?? '') });
      i += em[0].length;
      continue;
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (link) {
      flush();
      out.push({ type: 'link', children: parseInline(link[1] ?? ''), href: link[2] ?? '' });
      i += link[0].length;
      continue;
    }
    const auto = /^<(https?:\/\/[^>\s]+)>/.exec(rest);
    if (auto) {
      flush();
      const href = auto[1] ?? '';
      out.push({ type: 'link', children: [{ type: 'text', text: href }], href });
      i += auto[0].length;
      continue;
    }
    if (rest.startsWith('\\') && rest.length > 1) {
      buffer += rest.charAt(1);
      i += 2;
      continue;
    }
    buffer += text.charAt(i);
    i += 1;
  }
  flush();
  return out;
}

function Inline({ nodes }: { nodes: MdInline[] }): ReactNode {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={index}>{node.text}</Fragment>;
      case 'code':
        return (
          <code key={index} className="rounded-control bg-fill-subtle px-1 font-mono">
            {node.text}
          </code>
        );
      case 'strong':
        return (
          <strong key={index} className="font-semibold text-fg-1">
            <Inline nodes={node.children} />
          </strong>
        );
      case 'em':
        return (
          <em key={index}>
            <Inline nodes={node.children} />
          </em>
        );
      case 'link':
        // Plain text on purpose: notes never navigate the webview (§2.6).
        return (
          <span
            key={index}
            className="text-fg-1 underline decoration-line-strong"
            title={node.href}
          >
            <Inline nodes={node.children} />
          </span>
        );
    }
  });
}

const HEADING_CLASS: Record<1 | 2 | 3 | 4, string> = {
  1: 'text-title-3 font-semibold text-fg-1',
  2: 'text-headline text-fg-1',
  3: 'text-headline text-fg-1',
  4: 'text-body font-semibold text-fg-1',
};

/** Renders Markdown safely (see module docs). */
export function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = parseBlocks(source);
  return (
    <div className={cn('flex min-w-0 flex-col gap-2 text-body text-fg-2', className)}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            const Tag = `h${String(block.level + 2 > 6 ? 6 : block.level + 2)}` as 'h3';
            return (
              <Tag key={index} className={cn(HEADING_CLASS[block.level], index > 0 && 'pt-1')}>
                <Inline nodes={parseInline(block.text)} />
              </Tag>
            );
          }
          case 'paragraph':
            return (
              <p key={index} className="break-words">
                <Inline nodes={parseInline(block.text)} />
              </p>
            );
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Tag
                key={index}
                className={cn(
                  'flex flex-col gap-1 pl-5',
                  block.ordered ? 'list-decimal' : 'list-disc',
                )}
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="break-words">
                    <Inline nodes={parseInline(item)} />
                  </li>
                ))}
              </Tag>
            );
          }
          case 'table':
            return (
              <div key={index} className="max-w-full overflow-x-auto">
                <table className="w-full border-collapse text-footnote">
                  <thead>
                    <tr>
                      {block.header.map((cell, cellIndex) => (
                        <th
                          key={cellIndex}
                          scope="col"
                          className="border-b border-line px-2 py-1 text-left font-semibold text-fg-1"
                        >
                          <Inline nodes={parseInline(cell)} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className="border-b border-line px-2 py-1 align-top break-words"
                          >
                            <Inline nodes={parseInline(cell)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'code':
            return (
              <pre
                key={index}
                className="overflow-x-auto rounded-control bg-fill-subtle p-2 font-mono text-footnote whitespace-pre-wrap"
              >
                {block.text}
              </pre>
            );
          case 'quote':
            return (
              <blockquote key={index} className="border-l-2 border-line-strong pl-3">
                <Inline nodes={parseInline(block.text)} />
              </blockquote>
            );
          case 'rule':
            return <hr key={index} className="border-line" />;
        }
      })}
    </div>
  );
}
