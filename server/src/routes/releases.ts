import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah } from '../util.js';
import { displayTitle } from '../content.js';
import { publishRelease } from '../services/publish.js';
import { logActivity } from '../services/activity.js';

export const releasesRouter = Router({ mergeParams: true });
releasesRouter.use(requireAuth, loadProject);

async function releaseInProject(id: string, projectId: string) {
  const r = await one('SELECT * FROM releases WHERE id = $1 AND project_id = $2', [id, projectId]);
  if (!r) throw new HttpError(404, 'Release not found');
  return r;
}

async function releaseEntries(releaseId: string) {
  const rows = await q(
    `SELECT e.id, e.status, e.data, e.updated_at, t.name AS type_name, t.icon AS type_icon, t.fields, t.display_field
       FROM release_entries re JOIN entries e ON e.id = re.entry_id JOIN content_types t ON t.id = e.type_id
      WHERE re.release_id = $1 ORDER BY t.name`,
    [releaseId],
  );
  return rows.map(({ fields, data, display_field, ...r }) => ({ ...r, title: displayTitle({ fields, display_field }, data) }));
}

releasesRouter.get(
  '/',
  ah(async (req, res) => {
    const releases = await q(
      `SELECT r.*, u.name AS created_by_name, (SELECT count(*)::int FROM release_entries re WHERE re.release_id = r.id) AS entry_count
         FROM releases r LEFT JOIN users u ON u.id = r.created_by WHERE r.project_id = $1
        ORDER BY CASE r.status WHEN 'scheduled' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, coalesce(r.scheduled_at, r.created_at) DESC`,
      [req.project!.id],
    );
    res.json({ releases });
  }),
);

releasesRouter.post(
  '/',
  requireRole('editor'),
  ah(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(100), description: z.string().max(500).optional() }).parse(req.body);
    const release = await one(
      `INSERT INTO releases (project_id, name, description, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.project!.id, body.name, body.description ?? '', req.user!.id],
    );
    await logActivity(req.project!.id, req.user!.id, 'release.created', body.name);
    res.status(201).json({ release });
  }),
);

releasesRouter.get(
  '/:releaseId',
  ah(async (req, res) => {
    const release = await releaseInProject(req.params.releaseId, req.project!.id);
    res.json({ release, entries: await releaseEntries(release.id) });
  }),
);

releasesRouter.patch(
  '/:releaseId',
  requireRole('editor'),
  ah(async (req, res) => {
    const body = z
      .object({ name: z.string().min(1).max(100).optional(), description: z.string().max(500).optional() })
      .parse(req.body);
    await releaseInProject(req.params.releaseId, req.project!.id);
    const release = await one(
      'UPDATE releases SET name = COALESCE($2, name), description = COALESCE($3, description) WHERE id = $1 RETURNING *',
      [req.params.releaseId, body.name ?? null, body.description ?? null],
    );
    res.json({ release });
  }),
);

releasesRouter.delete(
  '/:releaseId',
  requireRole('editor'),
  ah(async (req, res) => {
    await releaseInProject(req.params.releaseId, req.project!.id);
    await q('DELETE FROM releases WHERE id = $1', [req.params.releaseId]);
    res.json({ ok: true });
  }),
);

releasesRouter.post(
  '/:releaseId/entries',
  requireRole('editor'),
  ah(async (req, res) => {
    const { entryIds } = z.object({ entryIds: z.array(z.string().uuid()).max(500) }).parse(req.body);
    const release = await releaseInProject(req.params.releaseId, req.project!.id);
    if (release.status === 'published') throw new HttpError(400, 'Release already published');
    for (const id of entryIds)
      await q(
        `INSERT INTO release_entries (release_id, entry_id) SELECT $1, id FROM entries WHERE id = $2 AND project_id = $3 ON CONFLICT DO NOTHING`,
        [release.id, id, req.project!.id],
      );
    res.json({ entries: await releaseEntries(release.id) });
  }),
);

releasesRouter.delete(
  '/:releaseId/entries/:entryId',
  requireRole('editor'),
  ah(async (req, res) => {
    const release = await releaseInProject(req.params.releaseId, req.project!.id);
    await q('DELETE FROM release_entries WHERE release_id = $1 AND entry_id = $2', [release.id, req.params.entryId]);
    res.json({ entries: await releaseEntries(release.id) });
  }),
);

releasesRouter.post(
  '/:releaseId/schedule',
  requireRole('editor'),
  ah(async (req, res) => {
    const { scheduledAt } = z.object({ scheduledAt: z.string().datetime({ offset: true }).nullable() }).parse(req.body);
    const release = await releaseInProject(req.params.releaseId, req.project!.id);
    if (release.status === 'published') throw new HttpError(400, 'Release already published');
    if (scheduledAt && new Date(scheduledAt).getTime() < Date.now() - 60_000) throw new HttpError(400, 'Pick a time in the future');
    const updated = await one(
      `UPDATE releases SET scheduled_at = $2, status = CASE WHEN $2::timestamptz IS NULL THEN 'draft' ELSE 'scheduled' END WHERE id = $1 RETURNING *`,
      [release.id, scheduledAt],
    );
    await logActivity(req.project!.id, req.user!.id, scheduledAt ? 'release.scheduled' : 'release.unscheduled', release.name, { scheduledAt });
    res.json({ release: updated });
  }),
);

releasesRouter.post(
  '/:releaseId/publish',
  requireRole('editor'),
  ah(async (req, res) => {
    const release = await releaseInProject(req.params.releaseId, req.project!.id);
    if (release.status === 'published') throw new HttpError(400, 'Release already published');
    const result = await publishRelease(release.id, req.user!.id);
    res.json(result);
  }),
);
