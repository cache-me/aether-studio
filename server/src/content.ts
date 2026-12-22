import * as Y from 'yjs';
import { z } from 'zod';

export const FIELD_TYPES = [
  'text',
  'longtext',
  'richtext',
  'slug',
  'number',
  'boolean',
  'date',
  'select',
  'reference',
  'media',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const fieldSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  apiId: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/, 'apiId must be alphanumeric camelCase'),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  helpText: z.string().max(200).optional().default(''),
  options: z.array(z.string().max(120)).max(200).optional(),
  refTypeId: z.string().optional(),
  multiple: z.boolean().optional(),
});
export type Field = z.infer<typeof fieldSchema>;

export interface ContentType {
  id: string;
  project_id: string;
  name: string;
  api_id: string;
  description: string;
  icon: string;
  fields: Field[];
  display_field: string | null;
  position: number;
}

/** Yjs layout: Y.Text `text:<apiId>`, Y.XmlFragment `rich:<apiId>`, Y.Map `values` for scalars. */
export const isTextField = (t: FieldType) => t === 'text' || t === 'longtext' || t === 'slug';

export interface PMNode {
  type: string;
  attrs?: Record<string, any>;
  content?: PMNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, any> }[];
}

function xmlToPM(node: Y.XmlElement | Y.XmlText): PMNode[] {
  if (node instanceof Y.XmlText) {
    return (node.toDelta() as { insert: string; attributes?: Record<string, any> }[])
      .filter((d) => typeof d.insert === 'string' && d.insert.length)
      .map((d) => {
        const out: PMNode = { type: 'text', text: d.insert };
        const marks = Object.entries(d.attributes ?? {}).map(([type, attrs]) =>
          attrs && typeof attrs === 'object' && Object.keys(attrs).length ? { type, attrs } : { type },
        );
        if (marks.length) out.marks = marks;
        return out;
      });
  }
  const attrs = node.getAttributes();
  const content = node.toArray().flatMap((c) => xmlToPM(c as Y.XmlElement | Y.XmlText));
  const out: PMNode = { type: node.nodeName };
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (content.length) out.content = content;
  return [out];
}

export function fragmentToPM(frag: Y.XmlFragment): PMNode {
  const content = frag.toArray().flatMap((c) => xmlToPM(c as Y.XmlElement | Y.XmlText));
  return { type: 'doc', content };
}

function pmToXml(node: PMNode): Y.XmlElement | Y.XmlText {
  if (node.type === 'text') {
    const t = new Y.XmlText();
    const attrs: Record<string, any> = {};
    for (const m of node.marks ?? []) attrs[m.type] = m.attrs ?? {};
    t.insert(0, node.text ?? '', Object.keys(attrs).length ? attrs : undefined);
    return t;
  }
  const el = new Y.XmlElement(node.type);
  for (const [k, v] of Object.entries(node.attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v);
  appendChildren(el, node.content ?? []);
  return el;
}

function fillFragment(frag: Y.XmlFragment, doc: PMNode | null | undefined) {
  if (frag.length) frag.delete(0, frag.length);
  const blocks = (doc?.content ?? []).map(pmToXml);
  if (blocks.length) frag.insert(0, blocks);
}

/** y-prosemirror keeps consecutive text runs inside a single Y.XmlText. */
function appendChildren(el: Y.XmlElement, children: PMNode[]) {
  const out: (Y.XmlElement | Y.XmlText)[] = [];
  let run: PMNode[] = [];
  const flush = () => {
    if (!run.length) return;
    const t = new Y.XmlText();
    let pos = 0;
    for (const r of run) {
      const attrs: Record<string, any> = {};
      for (const m of r.marks ?? []) attrs[m.type] = m.attrs ?? {};
      t.insert(pos, r.text ?? '', attrs);
      pos += (r.text ?? '').length;
    }
    out.push(t);
    run = [];
  };
  for (const c of children) {
    if (c.type === 'text') run.push(c);
    else {
      flush();
      const child = new Y.XmlElement(c.type);
      for (const [k, v] of Object.entries(c.attrs ?? {})) if (v !== null && v !== undefined) child.setAttribute(k, v);
      appendChildren(child, c.content ?? []);
      out.push(child);
    }
  }
  flush();
  if (out.length) el.insert(0, out);
}

export function docToData(doc: Y.Doc, fields: Field[]): Record<string, unknown> {
  const values = doc.getMap('values');
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    if (isTextField(f.type)) data[f.apiId] = doc.getText(`text:${f.apiId}`).toString();
    else if (f.type === 'richtext') data[f.apiId] = fragmentToPM(doc.getXmlFragment(`rich:${f.apiId}`));
    else data[f.apiId] = values.has(f.apiId) ? values.get(f.apiId) : null;
  }
  return data;
}

export function applyDataToDoc(doc: Y.Doc, fields: Field[], data: Record<string, any>) {
  doc.transact(() => {
    const values = doc.getMap('values');
    for (const f of fields) {
      const v = data[f.apiId];
      if (isTextField(f.type)) {
        const t = doc.getText(`text:${f.apiId}`);
        const next = typeof v === 'string' ? v : '';
        if (t.toString() !== next) {
          t.delete(0, t.length);
          t.insert(0, next);
        }
      } else if (f.type === 'richtext') {
        fillFragment(doc.getXmlFragment(`rich:${f.apiId}`), v as PMNode);
      } else if (v === undefined || v === null) values.delete(f.apiId);
      else values.set(f.apiId, v);
    }
  }, 'server');
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Only http(s), mailto, tel, relative and anchor links survive; anything else (javascript:, data:, …) becomes "#". */
export function safeHref(href: unknown) {
  const s = String(href ?? '').trim();
  return /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(s) ? s : '#';
}

const headingLevel = (level: unknown) => Math.min(6, Math.max(1, Number.parseInt(String(level), 10) || 2));

const MARKS: Record<string, (inner: string, attrs: any) => string> = {
  bold: (i) => `<strong>${i}</strong>`,
  italic: (i) => `<em>${i}</em>`,
  strike: (i) => `<s>${i}</s>`,
  code: (i) => `<code>${i}</code>`,
  link: (i, a) => `<a href="${esc(safeHref(a?.href))}" rel="noopener noreferrer nofollow">${i}</a>`,
};

export function renderHTML(node: PMNode | null | undefined): string {
  if (!node) return '';
  const inner = () => (node.content ?? []).map(renderHTML).join('');
  switch (node.type) {
    case 'doc':
      return inner();
    case 'text':
      return (node.marks ?? []).reduce((acc, m) => (MARKS[m.type] ? MARKS[m.type](acc, m.attrs) : acc), esc(node.text ?? ''));
    case 'paragraph':
      return `<p>${inner()}</p>`;
    case 'heading': {
      const level = headingLevel(node.attrs?.level);
      return `<h${level}>${inner()}</h${level}>`;
    }
    case 'bulletList':
      return `<ul>${inner()}</ul>`;
    case 'orderedList':
      return `<ol>${inner()}</ol>`;
    case 'listItem':
      return `<li>${inner()}</li>`;
    case 'blockquote':
      return `<blockquote>${inner()}</blockquote>`;
    case 'codeBlock':
      return `<pre><code>${inner()}</code></pre>`;
    case 'horizontalRule':
      return '<hr/>';
    case 'hardBreak':
      return '<br/>';
    default:
      return inner();
  }
}

export function plainText(node: PMNode | null | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  const sep = ['doc', 'bulletList', 'orderedList'].includes(node.type) ? '\n' : '';
  return (node.content ?? []).map(plainText).join(sep);
}

/** Converts simple markdown-ish text into ProseMirror JSON (used by seed data). */
export function pmFromParagraphs(blocks: (string | { h: number; text: string } | { ul: string[] } | { quote: string })[]): PMNode {
  return {
    type: 'doc',
    content: blocks.map((b) => {
      if (typeof b === 'string') return { type: 'paragraph', content: [{ type: 'text', text: b }] };
      if ('h' in b) return { type: 'heading', attrs: { level: b.h }, content: [{ type: 'text', text: b.text }] };
      if ('quote' in b)
        return { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: b.quote }] }] };
      return {
        type: 'bulletList',
        content: b.ul.map((li) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: li }] }] })),
      };
    }),
  };
}

export function validateData(fields: Field[], data: Record<string, any>): string[] {
  const errors: string[] = [];
  for (const f of fields) {
    if (!f.required) continue;
    const v = data[f.apiId];
    const empty =
      v === null ||
      v === undefined ||
      v === '' ||
      (Array.isArray(v) && !v.length) ||
      (f.type === 'richtext' && !plainText(v).trim());
    if (empty) errors.push(`${f.name} is required`);
  }
  return errors;
}

export function displayTitle(type: Pick<ContentType, 'fields' | 'display_field'>, data: Record<string, any>) {
  const key = type.display_field ?? type.fields.find((f) => isTextField(f.type))?.apiId;
  const v = key ? data?.[key] : undefined;
  return typeof v === 'string' && v.trim() ? v : 'Untitled';
}
