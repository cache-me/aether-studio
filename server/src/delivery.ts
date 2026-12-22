import type { NextFunction, Request, Response } from 'express';
import { one, q } from './db.js';
import { renderHTML, plainText, type ContentType, type Field } from './content.js';
import { HttpError, ah } from './util.js';

export interface DeliveryCtx {
  project: { id: string; slug: string; name: string };
  preview: boolean;
  canPreview: boolean;
}

declare global {
  namespace Express {
    interface Request {
      delivery?: DeliveryCtx;
    }
  }
}

/** Authenticates delivery requests with an API key (Bearer header or ?access_token=). */
export const apiKeyAuth = ah(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : (req.query.access_token as string | undefined);
  if (!token) throw new HttpError(401, 'Missing API key');
  const key = await one(
    `SELECT k.id, k.kind, p.id AS project_id, p.slug, p.name FROM api_keys k JOIN projects p ON p.id = k.project_id
      WHERE k.token = $1 AND p.slug = $2`,
    [token, req.params.project],
  );
  if (!key) throw new HttpError(401, 'Invalid API key for this project');
  q('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [key.id]).catch(() => undefined);
  const wantsPreview = req.query.preview === 'true' || req.query.preview === '1';
  if (wantsPreview && key.kind !== 'preview') throw new HttpError(403, 'Draft content requires a preview key');
  req.delivery = {
    project: { id: key.project_id, slug: key.slug, name: key.name },
    preview: key.kind === 'preview' && wantsPreview,
    canPreview: key.kind === 'preview',
  };
  next();
});

export interface EntryRow {
  id: string;
  type_id: string;
  data: Record<string, any>;
  published_data: Record<string, any> | null;
  status: string;
  created_at: string | Date;
  updated_at: string | Date;
  published_at: string | Date | null;
}

export function fieldValue(f: Field, v: any) {
  if (v === undefined) return null;
  switch (f.type) {
    case 'richtext':
      return v ? { html: renderHTML(v), text: plainText(v), json: v } : null;
    case 'media':
      if (!v) return null;
      return typeof v === 'string' ? { url: v } : v;
    case 'reference':
      if (f.multiple) return Array.isArray(v) ? v : v ? [v] : [];
      return Array.isArray(v) ? v[0] ?? null : v ?? null;
    default:
      return v;
  }
}

const iso = (d: string | Date | null) => (d instanceof Date ? d.toISOString() : d);

export function serialize(type: ContentType, row: EntryRow, preview: boolean) {
  const data = (preview ? row.data : row.published_data) ?? {};
  const out: Record<string, any> = {
    id: row.id,
    _type: type.api_id,
    _status: row.status,
    _createdAt: iso(row.created_at),
    _updatedAt: iso(row.updated_at),
    _publishedAt: iso(row.published_at),
  };
  for (const f of type.fields) out[f.apiId] = fieldValue(f, data[f.apiId]);
  return out;
}

const META_ORDER: Record<string, string> = {
  _createdAt: 'created_at',
  _updatedAt: 'updated_at',
  _publishedAt: 'published_at',
};

export async function queryEntries(
  type: ContentType,
  opts: { preview: boolean; limit?: number; offset?: number; filter?: Record<string, any>; order?: string },
) {
  const col = opts.preview ? 'data' : 'published_data';
  const where = [`type_id = $1`, opts.preview ? 'TRUE' : 'published_data IS NOT NULL'];
  const params: any[] = [type.id];
  for (const [k, v] of Object.entries(opts.filter ?? {})) {
    const f = type.fields.find((x) => x.apiId === k);
    if (!f || f.type === 'richtext') continue;
    params.push(String(v));
    where.push(`${col}->>'${f.apiId}' = $${params.length}`);
  }
  let orderSql = 'updated_at DESC';
  if (opts.order) {
    const desc = opts.order.startsWith('-');
    const key = opts.order.replace(/^-/, '');
    const dir = desc ? 'DESC' : 'ASC';
    if (META_ORDER[key]) orderSql = `${META_ORDER[key]} ${dir} NULLS LAST`;
    else {
      const f = type.fields.find((x) => x.apiId === key);
      if (f) orderSql = f.type === 'number' ? `(${col}->>'${f.apiId}')::numeric ${dir} NULLS LAST` : `${col}->>'${f.apiId}' ${dir} NULLS LAST`;
    }
  }
  const limit = Math.min(Math.max(Number(opts.limit ?? 20), 1), 100);
  const offset = Math.max(Number(opts.offset ?? 0), 0);
  const whereSql = where.join(' AND ');
  const [rows, count] = await Promise.all([
    q<EntryRow>(`SELECT * FROM entries WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ${limit} OFFSET ${offset}`, params),
    one<{ n: number }>(`SELECT count(*)::int AS n FROM entries WHERE ${whereSql}`, params),
  ]);
  return { rows, total: count?.n ?? 0, limit, offset };
}

export async function resolveReferences(
  projectId: string,
  types: ContentType[],
  type: ContentType,
  items: Record<string, any>[],
  preview: boolean,
) {
  const byId = new Map(types.map((t) => [t.id, t]));
  const refFields = type.fields.filter((f) => f.type === 'reference');
  const ids = new Set<string>();
  for (const it of items)
    for (const f of refFields) for (const id of ([] as string[]).concat(it[f.apiId] ?? [])) if (id) ids.add(id);
  if (!ids.size) return items;
  const rows = await q<EntryRow>(
    `SELECT * FROM entries WHERE id::text = ANY($1::text[]) AND project_id = $2 ${preview ? '' : 'AND published_data IS NOT NULL'}`,
    [[...ids], projectId],
  );
  const resolved = new Map(
    rows.map((r) => {
      const t = byId.get(r.type_id)!;
      return [r.id, t ? serialize(t, r, preview) : null];
    }),
  );
  return items.map((it) => {
    const copy = { ...it };
    for (const f of refFields) {
      const v = it[f.apiId];
      copy[f.apiId] = Array.isArray(v) ? v.map((id) => resolved.get(id)).filter(Boolean) : v ? resolved.get(v) ?? null : null;
    }
    return copy;
  });
}

export function parseFilter(query: Request['query']) {
  const filter: Record<string, string> = {};
  for (const [k, v] of Object.entries(query)) {
    const m = k.match(/^filter\[(\w+)\]$/);
    if (m) filter[m[1]] = String(v);
  }
  if (query.filter && typeof query.filter === 'object') Object.assign(filter, query.filter);
  return filter;
}
