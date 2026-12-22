import { Router } from 'express';
import { z } from 'zod';
import { one, q, tx } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah, randomToken, slugify } from '../util.js';
import { liveSessions } from '../collab.js';
import { logActivity } from '../services/activity.js';
import { onSchemaChanged } from '../services/codegen.js';
import { internalUrl } from '../env.js';
import { TEMPLATES } from '../templates.js';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

projectsRouter.get(
  '/',
  ah(async (req, res) => {
    const projects = await q(
      `SELECT p.*, m.role,
         (SELECT count(*)::int FROM entries e WHERE e.project_id = p.id) AS entry_count,
         (SELECT count(*)::int FROM content_types t WHERE t.project_id = p.id) AS type_count,
         (SELECT count(*)::int FROM project_members pm WHERE pm.project_id = p.id) AS member_count
       FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = $1
       ORDER BY p.created_at`,
      [req.user!.id],
    );
    res.json({ projects });
  }),
);

projectsRouter.get('/templates', (_req, res) =>
  res.json({ templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, description: t.description })) }),
);

export async function createProject(
  userId: string,
  input: { name: string; description?: string; template?: string },
): Promise<{ id: string; slug: string }> {
  let slug = slugify(input.name) || 'project';
  if (await one('SELECT 1 FROM projects WHERE slug = $1', [slug])) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const project = await tx(async (c) => {
    const p = (
      await c.query('INSERT INTO projects (name, slug, description, owner_id) VALUES ($1,$2,$3,$4) RETURNING *', [
        input.name,
        slug,
        input.description ?? '',
        userId,
      ])
    ).rows[0];
    await c.query(`INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')`, [p.id, userId]);
    await c.query(`INSERT INTO api_keys (project_id, name, token, kind) VALUES ($1, 'Production delivery', $2, 'delivery')`, [
      p.id,
      randomToken('ak_live'),
    ]);
    await c.query(`INSERT INTO api_keys (project_id, name, token, kind) VALUES ($1, 'Preview (drafts)', $2, 'preview')`, [
      p.id,
      randomToken('ak_prev'),
    ]);
    await c.query(
      `INSERT INTO webhooks (project_id, name, url, events, secret) VALUES ($1, 'Built-in inbox', $2, $3, $4)`,
      [p.id, `${internalUrl}/api/inbox/${p.id}`, ['entry.published', 'entry.unpublished', 'release.published', 'sdk.generated'], randomToken('whsec', 18)],
    );
    const template = input.template ? TEMPLATES[input.template] : undefined;
    if (template) {
      const ids = new Map<string, string>();
      for (const [i, t] of template.types.entries()) {
        const row = (
          await c.query(
            `INSERT INTO content_types (project_id, name, api_id, description, icon, fields, display_field, position)
             VALUES ($1,$2,$3,$4,$5,'[]',$6,$7) RETURNING id`,
            [p.id, t.name, t.apiId, t.description, t.icon, t.displayField, i],
          )
        ).rows[0];
        ids.set(t.apiId, row.id);
      }
      for (const t of template.types) {
        const fields = t.fields.map((f) => ({ ...f, refTypeId: f.refType ? ids.get(f.refType) : undefined, refType: undefined }));
        await c.query('UPDATE content_types SET fields = $2 WHERE id = $1', [ids.get(t.apiId), JSON.stringify(fields)]);
      }
    }
    return p;
  });
  await logActivity(project.id, userId, 'project.created', project.name);
  await onSchemaChanged(project.id, userId);
  return project;
}

projectsRouter.post(
  '/',
  ah(async (req, res) => {
    const body = z
      .object({ name: z.string().min(1).max(80), description: z.string().max(300).optional(), template: z.string().optional() })
      .parse(req.body);
    const project = await createProject(req.user!.id, body);
    res.status(201).json({ project });
  }),
);

projectsRouter.get(
  '/:projectId',
  loadProject,
  ah(async (req, res) => {
    const project = await one('SELECT * FROM projects WHERE id = $1', [req.project!.id]);
    res.json({ project: { ...project, role: req.project!.role } });
  }),
);

projectsRouter.patch(
  '/:projectId',
  loadProject,
  requireRole('admin'),
  ah(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(80).optional(), description: z.string().max(300).optional() }).parse(req.body);
    const project = await one(
      'UPDATE projects SET name = COALESCE($2, name), description = COALESCE($3, description) WHERE id = $1 RETURNING *',
      [req.project!.id, body.name ?? null, body.description ?? null],
    );
    res.json({ project });
  }),
);

projectsRouter.delete(
  '/:projectId',
  loadProject,
  requireRole('owner'),
  ah(async (req, res) => {
    await q('DELETE FROM projects WHERE id = $1', [req.project!.id]);
    res.json({ ok: true });
  }),
);

projectsRouter.get(
  '/:projectId/dashboard',
  loadProject,
  ah(async (req, res) => {
    const pid = req.project!.id;
    const [counts, byType, activity, publishSeries, hooks, recent, members] = await Promise.all([
      one(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'published')::int AS published,
                count(*) FILTER (WHERE status = 'changed')::int AS changed,
                count(*) FILTER (WHERE status = 'draft')::int AS draft
           FROM entries WHERE project_id = $1`,
        [pid],
      ),
      q(
        `SELECT t.id, t.name, t.icon, t.api_id, count(e.id)::int AS count
           FROM content_types t LEFT JOIN entries e ON e.type_id = t.id
          WHERE t.project_id = $1 GROUP BY t.id ORDER BY t.position, t.created_at`,
        [pid],
      ),
      q(
        `SELECT a.*, u.name AS user_name, u.color AS user_color FROM activity a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.project_id = $1 ORDER BY a.created_at DESC LIMIT 25`,
        [pid],
      ),
      q(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day,
                (SELECT count(*)::int FROM activity a WHERE a.project_id = $1 AND a.action = 'entry.published'
                   AND a.created_at >= d AND a.created_at < d + interval '1 day') AS count
           FROM generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d`,
        [pid],
      ),
      one(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE success)::int AS ok, avg(duration_ms)::int AS avg_ms
           FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
          WHERE w.project_id = $1 AND d.created_at > now() - interval '30 days'`,
        [pid],
      ),
      q(
        `SELECT e.id, e.status, e.updated_at, e.data, t.name AS type_name, t.icon, t.display_field, t.fields, u.name AS updated_by_name
           FROM entries e JOIN content_types t ON t.id = e.type_id LEFT JOIN users u ON u.id = e.updated_by
          WHERE e.project_id = $1 ORDER BY e.updated_at DESC LIMIT 8`,
        [pid],
      ),
      one('SELECT count(*)::int AS n FROM project_members WHERE project_id = $1', [pid]),
    ]);
    res.json({
      counts,
      byType,
      activity,
      publishSeries,
      webhooks: hooks,
      recent,
      members: members?.n ?? 0,
      live: liveSessions(pid),
    });
  }),
);

projectsRouter.get(
  '/:projectId/live',
  loadProject,
  (req, res) => res.json({ live: liveSessions(req.project!.id) }),
);

projectsRouter.get(
  '/:projectId/activity',
  loadProject,
  ah(async (req, res) => {
    const activity = await q(
      `SELECT a.*, u.name AS user_name, u.color AS user_color FROM activity a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.project_id = $1 ORDER BY a.created_at DESC LIMIT 200`,
      [req.project!.id],
    );
    res.json({ activity });
  }),
);

projectsRouter.get(
  '/:projectId/members',
  loadProject,
  ah(async (req, res) => {
    const members = await q(
      `SELECT u.id, u.email, u.name, u.color, m.role, m.created_at FROM project_members m JOIN users u ON u.id = m.user_id
        WHERE m.project_id = $1 ORDER BY m.created_at`,
      [req.project!.id],
    );
    res.json({ members });
  }),
);

const roleSchema = z.enum(['admin', 'editor', 'viewer']);

projectsRouter.post(
  '/:projectId/members',
  loadProject,
  requireRole('admin'),
  ah(async (req, res) => {
    const body = z.object({ email: z.string().email().toLowerCase(), role: roleSchema }).parse(req.body);
    const user = await one('SELECT id, name FROM users WHERE email = $1', [body.email]);
    if (!user) throw new HttpError(404, 'No Aether Studio account with that email — ask them to sign up first');
    const existing = await one('SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [req.project!.id, user.id]);
    if (existing?.role === 'owner') throw new HttpError(403, "The project owner's role cannot be changed");
    await q(
      `INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,$3)
       ON CONFLICT (project_id, user_id) DO UPDATE SET role = EXCLUDED.role WHERE project_members.role <> 'owner'`,
      [req.project!.id, user.id, body.role],
    );
    await logActivity(req.project!.id, req.user!.id, 'member.added', user.name, { role: body.role });
    res.status(201).json({ ok: true });
  }),
);

projectsRouter.patch(
  '/:projectId/members/:userId',
  loadProject,
  requireRole('admin'),
  ah(async (req, res) => {
    const { role } = z.object({ role: roleSchema }).parse(req.body);
    await q(`UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2 AND role <> 'owner'`, [
      req.project!.id,
      req.params.userId,
      role,
    ]);
    res.json({ ok: true });
  }),
);

projectsRouter.delete(
  '/:projectId/members/:userId',
  loadProject,
  requireRole('admin'),
  ah(async (req, res) => {
    await q(`DELETE FROM project_members WHERE project_id = $1 AND user_id = $2 AND role <> 'owner'`, [
      req.project!.id,
      req.params.userId,
    ]);
    res.json({ ok: true });
  }),
);
