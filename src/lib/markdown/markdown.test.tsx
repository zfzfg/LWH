import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown, parseBlocks, parseInline } from './markdown';

describe('markdown (S15)', () => {
  it('splits headings, lists, tables, code and paragraphs', () => {
    const blocks = parseBlocks(
      [
        '### Neu',
        '',
        '- eins',
        '- zwei',
        '  weiter',
        '',
        '1. erst',
        '2. dann',
        '',
        '| A | B |',
        '|---|---|',
        '| x | y \\| z |',
        '',
        '```',
        'code',
        '```',
        'Absatz eins',
        'Absatz zwei',
        '---',
      ].join('\n'),
    );
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'list',
      'list',
      'table',
      'code',
      'paragraph',
      'rule',
    ]);
    expect(blocks[1]).toEqual({ type: 'list', ordered: false, items: ['eins', 'zwei weiter'] });
    expect(blocks[3]).toEqual({ type: 'table', header: ['A', 'B'], rows: [['x', 'y | z']] });
    expect(blocks[5]).toEqual({ type: 'paragraph', text: 'Absatz eins Absatz zwei' });
  });

  it('parses inline marks and keeps unknown syntax literal', () => {
    expect(parseInline('a **b** *c* `d` [e](https://x.y) <https://z.w>')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'strong', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'd' },
      { type: 'text', text: ' ' },
      { type: 'link', children: [{ type: 'text', text: 'e' }], href: 'https://x.y' },
      { type: 'text', text: ' ' },
      {
        type: 'link',
        children: [{ type: 'text', text: 'https://z.w' }],
        href: 'https://z.w',
      },
    ]);
    expect(parseInline('2 * 3 * 4')).toEqual([{ type: 'text', text: '2 * 3 * 4' }]);
  });

  it('never renders raw HTML or navigable links', () => {
    const { container } = render(
      <Markdown source={'<img src=x onerror="alert(1)"> **fett** [Link](javascript:alert(1))'} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
    expect(screen.getByText('Link').getAttribute('title')).toMatch(/^javascript:/);
    expect(screen.getByText('fett').tagName).toBe('STRONG');
  });
});
