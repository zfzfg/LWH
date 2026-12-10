import type { Page } from '@playwright/test';

/**
 * Text-fit detector (plan S14e): finds visible text that does not fit its box.
 *
 * Kinds of findings:
 * - `clipped`   – text extends past an ancestor that hides overflow (or past
 *                 the window) and is therefore cut off.
 * - `spill`     – text runs outside its own element into neighbouring UI.
 * - `ellipsis`  – text is shortened with an ellipsis but the full text is not
 *                 reachable (no `title`/`aria-label` with the full text).
 * - `placeholder` – an input placeholder is wider than the field.
 * - `overlap`   – two text runs of the same layer overlap each other.
 *
 * Intentional cases are excluded through the allowlist below (each with its
 * reason) or with `data-overflow-ok` on an element or ancestor.
 */
export interface OverflowFinding {
  kind: 'clipped' | 'spill' | 'ellipsis' | 'placeholder' | 'overlap';
  text: string;
  path: string;
  detail: string;
}

/** Selectors (matched with `closest`) whose text may legitimately not fit. */
export const OVERFLOW_ALLOWLIST: { selector: string; reason: string }[] = [
  { selector: '.sr-only', reason: 'visually hidden text for screen readers' },
  { selector: '[data-overflow-ok]', reason: 'opt-out marker set on intended cases' },
  {
    selector: '.lwh-k-fill',
    reason: 'karaoke wipe layer sits exactly on top of the base text (clip-path wipe)',
  },
  { selector: '.cm-scroller', reason: 'CodeMirror scrolls its own content' },
  { selector: 'canvas', reason: 'canvas content is drawn, not laid out' },
  {
    selector: '.lwh-k-viewport',
    reason: 'karaoke line stack scrolls lines in and out of view on purpose',
  },
  {
    selector: '[data-sonner-toaster]',
    reason: 'toasts animate in from outside the viewport; checked once settled',
  },
];

export interface OverflowOptions {
  /** Restrict the scan to this element (CSS selector). */
  root?: string;
  /** Additional selectors to ignore for this scan (with reason in the caller). */
  ignore?: string[];
  /** Tolerance in CSS px (subpixel rounding, font hinting). */
  tolerance?: number;
}

/** Scans the page and returns all text-fit findings outside the allowlist. */
export async function findOverflow(
  page: Page,
  options: OverflowOptions = {},
): Promise<OverflowFinding[]> {
  const ignore = [...OVERFLOW_ALLOWLIST.map((a) => a.selector), ...(options.ignore ?? [])];
  return page.evaluate(
    ({ ignore, rootSelector, tol }) => {
      const findings: {
        kind: 'clipped' | 'spill' | 'ellipsis' | 'placeholder' | 'overlap';
        text: string;
        path: string;
        detail: string;
      }[] = [];
      const root = rootSelector ? document.querySelector(rootSelector) : document.body;
      if (!root) return findings;
      const ignoreSel = ignore.join(',');
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;

      const pathOf = (el: Element): string => {
        const parts: string[] = [];
        let node: Element | null = el;
        while (node && node !== document.body && parts.length < 4) {
          let part = node.tagName.toLowerCase();
          const id = node.getAttribute('id');
          const testId = node.getAttribute('data-testid');
          const role = node.getAttribute('role');
          if (testId) part += `[data-testid=${testId}]`;
          else if (id && !id.startsWith('radix-')) part += `#${id}`;
          else if (role) part += `[role=${role}]`;
          const cls = (node.getAttribute('class') ?? '')
            .split(/\s+/)
            .filter((c) => c.startsWith('lwh-') || c.startsWith('cm-'))
            .slice(0, 2);
          if (cls.length) part += `.${cls.join('.')}`;
          parts.unshift(part);
          node = node.parentElement;
        }
        return parts.join(' > ');
      };

      const isVisible = (el: Element): boolean => {
        // Also false inside closed <details>, `content-visibility: hidden` etc.
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') return false;
        if (el.closest('[aria-hidden="true"][inert], [hidden]')) return false;
        let node: Element | null = el;
        while (node) {
          const s = getComputedStyle(node);
          if (Number(s.opacity) === 0) return false;
          node = node.parentElement;
        }
        // Visually hidden (`sr-only`, also responsive variants like
        // `max-[760px]:sr-only`): a 1 × 1 px box that only screen readers read.
        let hiddenBox: Element | null = el;
        while (hiddenBox && hiddenBox !== document.body) {
          const box = hiddenBox.getBoundingClientRect();
          if (box.width <= 1 && box.height <= 1) return false;
          hiddenBox = hiddenBox.parentElement;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const hasFullText = (el: Element, text: string): boolean => {
        let node: Element | null = el;
        for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
          const title = node.getAttribute('title') ?? '';
          const label = node.getAttribute('aria-label') ?? '';
          if (title.includes(text) || label.includes(text)) return true;
        }
        return false;
      };

      // The part of a text rect that is actually painted: clipped by the
      // element itself and every ancestor that hides or scrolls overflow.
      const visibleRect = (el: Element, rect: DOMRect): DOMRect => {
        let left = rect.left;
        let top = rect.top;
        let right = rect.right;
        let bottom = rect.bottom;
        let node: Element | null = el;
        while (node && node !== document.documentElement) {
          const s = getComputedStyle(node);
          if (s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') {
            const b = node.getBoundingClientRect();
            left = Math.max(left, b.left);
            right = Math.min(right, b.right);
          }
          if (s.overflowY !== 'visible') {
            const b = node.getBoundingClientRect();
            top = Math.max(top, b.top);
            bottom = Math.min(bottom, b.bottom);
          }
          node = node.parentElement;
        }
        return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
      };

      // Text runs: each element with its own non-whitespace text nodes.
      interface Run {
        el: Element;
        rect: DOMRect;
        text: string;
        layer: Element;
      }
      const runs: Run[] = [];
      const layerOf = (el: Element): Element =>
        el.closest(
          '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],[data-radix-popper-content-wrapper],[data-sonner-toast],[data-overlay-layer]',
        ) ?? document.body;

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const seen = new Set<Element>();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement;
        if (!parent || seen.has(parent)) continue;
        if (!n.textContent?.trim()) continue;
        if (parent.closest('script,style,noscript,template,title')) continue;
        if (ignoreSel && parent.closest(ignoreSel)) continue;
        seen.add(parent);
        if (!isVisible(parent)) continue;
        // Union of the element's own text nodes.
        const range = document.createRange();
        let rect: DOMRect | null = null;
        let text = '';
        for (const child of Array.from(parent.childNodes)) {
          if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) continue;
          range.selectNodeContents(child);
          for (const r of Array.from(range.getClientRects())) {
            if (r.width === 0 || r.height === 0) continue;
            rect = rect
              ? new DOMRect(
                  Math.min(rect.left, r.left),
                  Math.min(rect.top, r.top),
                  Math.max(rect.right, r.right) - Math.min(rect.left, r.left),
                  Math.max(rect.bottom, r.bottom) - Math.min(rect.top, r.top),
                )
              : r;
          }
          text += child.textContent.trim() + ' ';
        }
        if (!rect) continue;
        text = text.trim().slice(0, 80);
        runs.push({ el: parent, rect: visibleRect(parent, rect), text, layer: layerOf(parent) });

        const style = getComputedStyle(parent);
        // 1) Ellipsis without a reachable full text.
        if (
          style.textOverflow === 'ellipsis' &&
          parent.scrollWidth > parent.clientWidth + tol &&
          !hasFullText(parent, parent.textContent.trim().slice(0, 40))
        ) {
          findings.push({
            kind: 'ellipsis',
            text,
            path: pathOf(parent),
            detail: `${String(parent.scrollWidth)} > ${String(parent.clientWidth)}`,
          });
          continue;
        }
        if (style.textOverflow === 'ellipsis') continue;
        // 2) Self box: text rendered outside its own element.
        const own = parent.getBoundingClientRect();
        if (
          style.overflow === 'visible' &&
          (rect.right > own.right + tol ||
            rect.left < own.left - tol ||
            rect.bottom > own.bottom + tol + 2)
        ) {
          findings.push({
            kind: 'spill',
            text,
            path: pathOf(parent),
            detail: `text ${rect.width.toFixed(0)}×${rect.height.toFixed(0)} vs box ${own.width.toFixed(0)}×${own.height.toFixed(0)}`,
          });
          continue;
        }
        // 3) Clipped by an overflow-hiding ancestor or the window.
        let clipped = false;
        let node: Element | null = parent;
        while (node && node !== document.documentElement) {
          const s = getComputedStyle(node);
          const hidesX = s.overflowX === 'hidden' || s.overflowX === 'clip';
          const hidesY = s.overflowY === 'hidden' || s.overflowY === 'clip';
          const scrolls =
            s.overflowX === 'auto' ||
            s.overflowX === 'scroll' ||
            s.overflowY === 'auto' ||
            s.overflowY === 'scroll';
          if (scrolls) break; // content of scroll areas is reachable by scrolling
          if (hidesX || hidesY) {
            const b = node.getBoundingClientRect();
            const overX = hidesX && (rect.right > b.right + tol || rect.left < b.left - tol);
            const overY = hidesY && (rect.bottom > b.bottom + tol || rect.top < b.top - tol);
            if (overX && !overY && s.textOverflow === 'ellipsis') {
              // Shortened by an ancestor's ellipsis (e.g. a select trigger):
              // fine when the full text is reachable as tooltip/label.
              const full = node.textContent.trim().slice(0, 40);
              if (!hasFullText(node, full)) {
                findings.push({
                  kind: 'ellipsis',
                  text,
                  path: pathOf(parent),
                  detail: `by ${pathOf(node)}`,
                });
              }
              clipped = true;
              break;
            }
            if (overX || overY) {
              findings.push({
                kind: 'clipped',
                text,
                path: pathOf(parent),
                detail: `by ${pathOf(node)} (${overX ? 'x' : 'y'})`,
              });
              clipped = true;
              break;
            }
          }
          node = node.parentElement;
        }
        if (clipped) continue;
        if (
          !node /* reached the document without a scroll container */ ||
          node === document.documentElement
        ) {
          if (rect.right > vw + tol || rect.left < -tol || rect.bottom > vh + tol) {
            const fixedOrSticky = (() => {
              let p: Element | null = parent;
              while (p) {
                const pos = getComputedStyle(p).position;
                if (pos === 'fixed') return true;
                p = p.parentElement;
              }
              return false;
            })();
            if (fixedOrSticky || rect.right > vw + tol || rect.left < -tol) {
              findings.push({
                kind: 'clipped',
                text,
                path: pathOf(parent),
                detail: `by window (${rect.right.toFixed(0)} > ${String(vw)} or bottom ${rect.bottom.toFixed(0)} > ${String(vh)})`,
              });
            }
          }
        }
      }

      // 4) Placeholders wider than their field.
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      for (const input of Array.from(
        root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          'input[placeholder], textarea[placeholder]',
        ),
      )) {
        if (!ctx || input.value || !isVisible(input)) continue;
        if (ignoreSel && input.closest(ignoreSel)) continue;
        if (input instanceof HTMLTextAreaElement) continue;
        const s = getComputedStyle(input);
        ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const width = ctx.measureText(input.placeholder).width;
        const content = input.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        if (width > content + tol) {
          findings.push({
            kind: 'placeholder',
            text: input.placeholder.slice(0, 80),
            path: pathOf(input),
            detail: `${width.toFixed(0)} > ${content.toFixed(0)}`,
          });
        }
      }

      // 5) Overlapping text runs inside the same layer.
      for (let i = 0; i < runs.length; i++) {
        const a = runs[i];
        if (!a) continue;
        for (let j = i + 1; j < runs.length; j++) {
          const b = runs[j];
          if (b?.layer !== a.layer) continue;
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (w > 2 && h > 4) {
            findings.push({
              kind: 'overlap',
              text: `${a.text} ⟷ ${b.text}`,
              path: `${pathOf(a.el)} ⟷ ${pathOf(b.el)}`,
              detail: `${w.toFixed(0)}×${h.toFixed(0)} px`,
            });
          }
        }
      }
      return findings;
    },
    { ignore, rootSelector: options.root ?? null, tol: options.tolerance ?? 1 },
  );
}

/** Human-readable list for assertion messages. */
export function formatFindings(findings: OverflowFinding[]): string {
  return findings.map((f) => `[${f.kind}] "${f.text}" @ ${f.path} (${f.detail})`).join('\n');
}
