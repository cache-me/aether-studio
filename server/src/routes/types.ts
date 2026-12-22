import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah } from '../util.js';
import { fieldSchema, type ContentType } from '../content.js';
import { onSchemaChanged } from '../services/codegen.js';
import { logActivity } from '../services/activity.js';
import { refreshRoomFields } from '../collab.js';

export const typesRouter = Router({ mergeParams: true });
typesRouter.use(requireAuth, loadProject);

const typeBody = z.object({
  name: z.string().min(1).max(60),
  apiId: z.string().regex(/^[a-z][a-zA-Z0-9]*$/, 'API ID must be camelCase, starting with a lowercase letter'),
  description: z.string().max(200).optional().default(''),
  icon: z.string().max(8).optional().default('📄'),
  fields: z.array(fieldSchema).max(100, 'A content type can have at most 100 fields').default([]),
  displayField: z.string().nullable().optional(),
});

function checkFields(fields: z.infer<typeof fieldSchema>[]) {
  const seen = new Set<string>();
  for (const f of fields) {
    if (seen.has(f.apiId)) throw new HttpError(400, `Duplicate field API ID "${f.apiId}"`);
    if (['id', 'type', 'status'].includes(f.apiId)) throw new HttpError(400, `"${f.apiId}" is a reserved field name`);
    if (f.type === 'reference' && !f.refTypeId) throw new HttpError(400, `Reference field "${f.name}" needs a target type`);
    if (f.type === 'select' && !f.options?.length) throw new HttpError(400, `Select field "${f.name}" needs options`);
    seen.add(f.apiId);
  }
}

async function checkRefTargets(projectId: string, fields: z.infer<typeof fieldSchema>[]) {
  const ids = [...new Set(fields.filter((f) => f.type === 'reference').map((f) => f.refTypeId!))];
  if (!ids.length) return;
  const rows = await q('SELECT id FROM content_types WHERE project_id = $1 AND id::text = ANY($2::text[])', [projectId, ids]);
  if (rows.length !== ids.length) throw new HttpError(400, 'Reference fields must target a content type in this project');
}

typesRouter.get(
  '/',
  ah(async (req, res) => {
    const types = await q(
      `SELECT t.*, (SELECT count(*)::int FROM entries e WHERE e.type_id = t.id) AS entry_count
         FROM content_types t WHERE t.project_id = $1 ORDER BY t.position, t.created_at`,
      [req.project!.id],
    );
    res.json({ types });
  }),
);

typesRouter.post(
  '/',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = typeBody.parse(req.body);
    checkFields(body.fields);
    await checkRefTargets(req.project!.id, body.fields);
    if (await one('SELECT 1 FROM content_types WHERE project_id = $1 AND api_id = $2', [req.project!.id, body.apiId]))
      throw new HttpError(409, `A type with API ID "${body.apiId}" already exists`);
    const pos = await one('SELECT coalesce(max(position), -1) + 1 AS p FROM content_types WHERE project_id = $1', [req.project!.id]);
    const type = await one(
      `INSERT INTO content_types (project_id, name, api_id, description, icon, fields, display_field, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.project!.id, body.name, body.apiId, body.description, body.icon, JSON.stringify(body.fields), body.displayField ?? body.fields[0]?.apiId ?? null, pos.p],
    );
    await logActivity(req.project!.id, req.user!.id, 'type.created', body.name);
    const sdk = await onSchemaChanged(req.project!.id, req.user!.id);
    res.status(201).json({ type, sdk });
  }),
);

typesRouter.get(
  '/:typeId',
  ah(async (req, res) => {
    const type = await one('SELECT * FROM content_types WHERE id = $1 AND project_id = $2', [req.params.typeId, req.project!.id]);
    if (!type) throw new HttpError(404, 'Content type not found');
    res.json({ type });
  }),
);

typesRouter.put(
  '/:typeId',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = typeBody.parse(req.body);
    checkFields(body.fields);
    await checkRefTargets(req.project!.id, body.fields);
    const existing = await one<ContentType>('SELECT * FROM content_types WHERE id = $1 AND project_id = $2', [req.params.typeId, req.project!.id]);
    if (!existing) throw new HttpError(404, 'Content type not found');
    if (body.apiId !== existing.api_id && (await one('SELECT 1 FROM content_types WHERE project_id = $1 AND api_id = $2', [req.project!.id, body.apiId])))
      throw new HttpError(409, `A type with API ID "${body.apiId}" already exists`);
    const type = await one(
      `UPDATE content_types SET name=$2, api_id=$3, description=$4, icon=$5, fields=$6, display_field=$7, updated_at=now()
        WHERE id = $1 RETURNING *`,
      [existing.id, body.name, body.apiId, body.description, body.icon, JSON.stringify(body.fields), body.displayField ?? body.fields[0]?.apiId ?? null],
    );
    const entryIds = await q<{ id: string }>('SELECT id FROM entries WHERE type_id = $1', [existing.id]);
    refreshRoomFields(entryIds.map((e) => e.id), body.fields);
    await logActivity(req.project!.id, req.user!.id, 'type.updated', body.name);
    const sdk = await onSchemaChanged(req.project!.id, req.user!.id);
    res.json({ type, sdk });
  }),
);

typesRouter.delete(
  '/:typeId',
  requireRole('admin'),
  ah(async (req, res) => {
    const type = await one('DELETE FROM content_types WHERE id = $1 AND project_id = $2 RETURNING name', [req.params.typeId, req.project!.id]);
    if (!type) throw new HttpError(404, 'Content type not found');
    await logActivity(req.project!.id, req.user!.id, 'type.deleted', type.name);
    await onSchemaChanged(req.project!.id, req.user!.id);
    res.json({ ok: true });
  }),
);

typesRouter.post(
  '/reorder',
  requireRole('admin'),
  ah(async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(500) }).parse(req.body);
    await Promise.all(ids.map((id, i) => q('UPDATE content_types SET position = $3 WHERE id = $1 AND project_id = $2', [id, req.project!.id, i])));
    res.json({ ok: true });
  }),
);
