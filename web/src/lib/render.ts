import * as Y from 'yjs';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const safeHref = (href: unknown) => {
  const s = String(href ?? '').trim();
  return /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(s) ? s : '#';
};

const headingLevel = (level: unknown) => Math.min(6, Math.max(1, Number.parseInt(String(level), 10) || 2));

const MARKS: Record<string, (inner: string, attrs: any) => string> = {
  bold: (i) => `<strong>${i}</strong>`,
  italic: (i) => `<em>${i}</em>`,
  strike: (i) => `<s>${i}</s>`,
  code: (i) => `<code>${i}</code>`,
  link: (i, a) => `<a href="${esc(safeHref(a?.href))}" target="_blank" rel="noopener noreferrer">${i}</a>`,
};

function wrap(name: string, attrs: Record<string, any>, inner: string) {
  switch (name) {
    case 'paragraph':
      return `<p>${inner}</p>`;
    case 'heading': {
      const level = headingLevel(attrs.level);
      return `<h${level}>${inner}</h${level}>`;
    }
    case 'bulletList':
      return `<ul>${inner}</ul>`;
    case 'orderedList':
      return `<ol>${inner}</ol>`;
    case 'listItem':
      return `<li>${inner}</li>`;
    case 'blockquote':
      return `<blockquote>${inner}</blockquote>`;
    case 'codeBlock':
      return `<pre><code>${inner}</code></pre>`;
    case 'horizontalRule':
      return '<hr/>';
    case 'hardBreak':
      return '<br/>';
    default:
      return inner;
  }
}

function node(n: Y.XmlElement | Y.XmlText): string {
  if (n instanceof Y.XmlText) {
    return (n.toDelta() as { insert: string; attributes?: Record<string, any> }[])
      .map((d) => Object.entries(d.attributes ?? {}).reduce((acc, [m, a]) => (MARKS[m] ? MARKS[m](acc, a) : acc), esc(String(d.insert))))
      .join('');
  }
  return wrap(n.nodeName, n.getAttributes(), n.toArray().map((c) => node(c as any)).join(''));
}

/** Renders a y-prosemirror XmlFragment to HTML (for live previews). */
export function fragmentToHTML(frag: Y.XmlFragment) {
  return frag.toArray().map((c) => node(c as any)).join('');
}

/** Renders ProseMirror JSON to HTML. */
export function pmToHTML(n: any): string {
  if (!n) return '';
  if (n.type === 'text') return (n.marks ?? []).reduce((acc: string, m: any) => (MARKS[m.type] ? MARKS[m.type](acc, m.attrs) : acc), esc(n.text ?? ''));
  const inner = (n.content ?? []).map(pmToHTML).join('');
  return n.type === 'doc' ? inner : wrap(n.type, n.attrs ?? {}, inner);
}
