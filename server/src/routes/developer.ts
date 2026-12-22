import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah, randomToken } from '../util.js';
import { onSchemaChanged } from '../services/codegen.js';
import { logActivity } from '../services/activity.js';
import { env } from '../env.js';
import { graphql, printSchema } from 'graphql';
import { schemaForProject } from '../graphql.js';

/** API keys and generated SDK versions. */
export const developerRouter = Router({ mergeParams: true });
developerRouter.use(requireAuth, loadProject);

developerRouter.get(
  '/keys',
  ah(async (req, res) => {
    const keys = await q('SELECT * FROM api_keys WHERE project_id = $1 ORDER BY created_at', [req.project!.id]);
    res.json({ keys });
  }),
);

developerRouter.post(
  '/keys',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(80), kind: z.enum(['delivery', 'preview']) }).parse(req.body);
    const key = await one('INSERT INTO api_keys (project_id, name, token, kind) VALUES ($1,$2,$3,$4) RETURNING *', [
      req.project!.id,
      body.name,
      randomToken(body.kind === 'preview' ? 'ak_prev' : 'ak_live'),
      body.kind,
    ]);
    await logActivity(req.project!.id, req.user!.id, 'key.created', body.name);
    res.status(201).json({ key });
  }),
);

developerRouter.delete(
  '/keys/:keyId',
  requireRole('admin'),
  ah(async (req, res) => {
    const key = await one('DELETE FROM api_keys WHERE id = $1 AND project_id = $2 RETURNING name', [req.params.keyId, req.project!.id]);
    if (key) await logActivity(req.project!.id, req.user!.id, 'key.revoked', key.name);
    res.json({ ok: true });
  }),
);

developerRouter.post(
  '/graphql',
  ah(async (req, res) => {
    const { query, variables } = req.body ?? {};
    if (typeof query !== 'string') throw new HttpError(400, 'Body must include a GraphQL "query" string');
    const schema = await schemaForProject(req.project!.id);
    res.json(await graphql({ schema, source: query, variableValues: variables, contextValue: { canPreview: true } }));
  }),
);

developerRouter.get(
  '/graphql/schema',
  ah(async (req, res) => {
    res.json({ sdl: printSchema(await schemaForProject(req.project!.id)) });
  }),
);

developerRouter.get(
  '/sdk',
  ah(async (req, res) => {
    const versions = await q(
      'SELECT id, version, schema_version, changelog, bump, created_at FROM sdk_versions WHERE project_id = $1 ORDER BY created_at DESC',
      [req.project!.id],
    );
    res.json({ versions });
  }),
);

developerRouter.post(
  '/sdk/regenerate',
  requireRole('admin'),
  ah(async (req, res) => {
    const sdk = await onSchemaChanged(req.project!.id, req.user!.id);
    res.json({ sdk });
  }),
);

developerRouter.get(
  '/sdk/:versionId',
  ah(async (req, res) => {
    const row = await one('SELECT * FROM sdk_versions WHERE id = $1 AND project_id = $2', [req.params.versionId, req.project!.id]);
    if (!row) throw new HttpError(404, 'SDK version not found');
    const code = row.code.replace('__BASE_URL__', env.publicUrl);
    if (req.query.download) {
      res.setHeader('content-type', 'text/typescript');
      res.setHeader('content-disposition', `attachment; filename="aether-sdk-${req.project!.slug}-v${row.version}.ts"`);
      return res.send(code);
    }
    res.json({ version: { ...row, code } });
  }),
);
