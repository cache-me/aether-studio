import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah, randomToken } from '../util.js';
import { displayTitle, type ContentType } from '../content.js';
import { flushEntry, writeEntryData } from '../collab.js';
import { publishEntry, unpublishEntry } from '../services/publish.js';
import { logActivity } from '../services/activity.js';
import { dispatch } from '../services/webhooks.js';
import { env } from '../env.js';

export const entriesRouter = Router({ mergeParams: true });
entriesRouter.use(requireAuth, loadProject);

async function entryInProject(entryId: string, projectId: string) {
  const entry = await one(
    `SELECT e.*, t.name AS type_name, t.api_id AS type_api_id, t.icon AS type_icon, t.fields, t.display_field,
            cu.name AS created_by_name, uu.name AS updated_by_name
       FROM entries e JOIN content_types t ON t.id = e.type_id
       LEFT JOIN users cu ON cu.id = e.created_by LEFT JOIN users uu ON uu.id = e.updated_by
      WHERE e.id = $1 AND e.project_id = $2`,
    [entryId, projectId],
  );
  if (!entry) throw new HttpError(404, 'Entry not found');
  return entry;
}

const withTitle = (e: any) => ({ ...e, title: displayTitle(e as ContentType, e.data) });

entriesRouter.get(
  '/',
  ah(async (req, res) => {
    const { typeId, status, search } = req.query as Record<string, string | undefined>;
    const params: any[] = [req.project!.id];
    const where = ['e.project_id = $1'];
    if (typeId) {
      params.push(typeId);
      where.push(`e.type_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      where.push(`e.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`e.data::text ILIKE $${params.length}`);
    }
    const rows = await q(
      `SELECT e.id, e.type_id, e.status, e.data, e.created_at, e.updated_at, e.published_at,
              t.name AS type_name, t.icon AS type_icon, t.fields, t.display_field, u.name AS updated_by_name, u.color AS updated_by_color
         FROM entries e JOIN content_types t ON t.id = e.type_id LEFT JOIN users u ON u.id = e.updated_by
        WHERE ${where.join(' AND ')} ORDER BY e.updated_at DESC LIMIT 500`,
      params,
    );
    res.json({ entries: rows.map(withTitle).map(({ fields, data, ...rest }) => ({ ...rest, data })) });
  }),
);

entriesRouter.post(
  '/',
  requireRole('editor'),
  ah(async (req, res) => {
    const body = z.object({ typeId: z.string().uuid(), data: z.record(z.any()).optional() }).parse(req.body);
    const type = await one('SELECT * FROM content_types WHERE id = $1 AND project_id = $2', [body.typeId, req.project!.id]);
    if (!type) throw new HttpError(404, 'Content type not found');
    const entry = await one(
      `INSERT INTO entries (project_id, type_id, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$4) RETURNING *`,
      [req.project!.id, type.id, body.data ?? {}, req.user!.id],
    );
    await logActivity(req.project!.id, req.user!.id, 'entry.created', type.name, { entryId: entry.id });
    dispatch(req.project!.id, 'entry.created', { id: entry.id, type: type.api_id });
    res.status(201).json({ entry });
  }),
);

entriesRouter.get(
  '/:entryId',
  ah(async (req, res) => {
    const entry = await entryInProject(req.params.entryId, req.project!.id);
    res.json({ entry: withTitle(entry) });
  }),
);

entriesRouter.delete(
  '/:entryId',
  requireRole('editor'),
  ah(async (req, res) => {
    const entry = await entryInProject(req.params.entryId, req.project!.id);
    await q('DELETE FROM entries WHERE id = $1', [entry.id]);
    const title = displayTitle(entry, entry.data);
    await logActivity(req.project!.id, req.user!.id, 'entry.deleted', title);
    dispatch(req.project!.id, 'entry.deleted', { id: entry.id, type: entry.type_api_id, title });
    res.json({ ok: true });
  }),
);

entriesRouter.post(
  '/:entryId/duplicate',
  requireRole('editor'),
  ah(async (req, res) => {
    await flushEntry(req.params.entryId);
    const src = await entryInProject(req.params.entryId, req.project!.id);
    const data = { ...src.data };
    if (src.display_field && typeof data[src.display_field] === 'string') data[src.display_field] += ' (copy)';
    const entry = await one(
      `INSERT INTO entries (project_id, type_id, data, created_by, updated_by) VALUES ($1,$2,$3,$4,$4) RETURNING *`,
      [req.project!.id, src.type_id, data, req.user!.id],
    );
    await logActivity(req.project!.id, req.user!.id, 'entry.duplicated', displayTitle(src, data), { entryId: entry.id });
    res.status(201).json({ entry });
  }),
);

entriesRouter.post(
  '/:entryId/publish',
  requireRole('editor'),
  ah(async (req, res) => {
    await entryInProject(req.params.entryId, req.project!.id);
    const entry = await publishEntry(req.params.entryId, req.user!.id);
    res.json({ entry });
  }),
);

entriesRouter.post(
  '/:entryId/unpublish',
  requireRole('editor'),
  ah(async (req, res) => {
    await entryInProject(req.params.entryId, req.project!.id);
    const entry = await unpublishEntry(req.params.entryId, req.user!.id);
    res.json({ entry });
  }),
);

entriesRouter.get(
  '/:entryId/versions',
  ah(async (req, res) => {
    await entryInProject(req.params.entryId, req.project!.id);
    const versions = await q(
      `SELECT v.id, v.kind, v.label, v.created_at, v.data, u.name AS created_by_name, u.color AS created_by_color
         FROM versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.entry_id = $1 ORDER BY v.created_at DESC LIMIT 100`,
      [req.params.entryId],
    );
    res.json({ versions });
  }),
);

entriesRouter.post(
  '/:entryId/versions',
  requireRole('editor'),
  ah(async (req, res) => {
    const { label } = z.object({ label: z.string().max(120).optional() }).parse(req.body ?? {});
    await flushEntry(req.params.entryId);
    const entry = await entryInProject(req.params.entryId, req.project!.id);
    const version = await one(
      `INSERT INTO versions (entry_id, data, kind, label, created_by) VALUES ($1,$2,'manual',$3,$4) RETURNING *`,
      [entry.id, entry.data, label || 'Saved snapshot', req.user!.id],
    );
    res.status(201).json({ version });
  }),
);

entriesRouter.post(
  '/:entryId/versions/:versionId/restore',
  requireRole('editor'),
  ah(async (req, res) => {
    const entry = await entryInProject(req.params.entryId, req.project!.id);
    const version = await one('SELECT * FROM versions WHERE id = $1 AND entry_id = $2', [req.params.versionId, entry.id]);
    if (!version) throw new HttpError(404, 'Version not found');
    await flushEntry(entry.id);
    await q(`INSERT INTO versions (entry_id, data, kind, label, created_by) VALUES ($1,$2,'auto','Before restore',$3)`, [
      entry.id,
      (await one('SELECT data FROM entries WHERE id = $1', [entry.id])).data,
      req.user!.id,
    ]);
    await writeEntryData(entry.id, version.data, req.user!.id);
    await logActivity(req.project!.id, req.user!.id, 'entry.restored', displayTitle(entry, version.data), { versionId: version.id });
    res.json({ ok: true });
  }),
);

entriesRouter.get(
  '/:entryId/previews',
  ah(async (req, res) => {
    await entryInProject(req.params.entryId, req.project!.id);
    const previews = await q(
      `SELECT p.token, p.expires_at, p.created_at, u.name AS created_by_name FROM previews p LEFT JOIN users u ON u.id = p.created_by
        WHERE p.entry_id = $1 AND p.expires_at > now() ORDER BY p.created_at DESC`,
      [req.params.entryId],
    );
    res.json({ previews: previews.map((p) => ({ ...p, url: `${env.publicUrl}/preview/${p.token}` })) });
  }),
);

entriesRouter.post(
  '/:entryId/previews',
  requireRole('editor'),
  ah(async (req, res) => {
    const { hours } = z.object({ hours: z.number().min(1).max(24 * 30).default(48) }).parse(req.body ?? {});
    const entry = await entryInProject(req.params.entryId, req.project!.id);
    const token = randomToken('pv', 18);
    const preview = await one(
      `INSERT INTO previews (token, entry_id, project_id, expires_at, created_by)
       VALUES ($1,$2,$3, now() + make_interval(hours => $4), $5) RETURNING *`,
      [token, entry.id, req.project!.id, hours, req.user!.id],
    );
    await logActivity(req.project!.id, req.user!.id, 'preview.created', displayTitle(entry, entry.data), { hours });
    res.status(201).json({ preview: { ...preview, url: `${env.publicUrl}/preview/${token}` } });
  }),
);

entriesRouter.delete(
  '/:entryId/previews/:token',
  requireRole('editor'),
  ah(async (req, res) => {
    await q('DELETE FROM previews WHERE token = $1 AND entry_id = $2 AND project_id = $3', [req.params.token, req.params.entryId, req.project!.id]);
    res.json({ ok: true });
  }),
);
