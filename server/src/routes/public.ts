import { Router } from 'express';
import { graphql } from 'graphql';
import { one, q } from '../db.js';
import { HttpError, ah } from '../util.js';
import type { ContentType } from '../content.js';
import { apiKeyAuth, parseFilter, queryEntries, resolveReferences, serialize, type EntryRow } from '../delivery.js';
import { schemaForProject } from '../graphql.js';
import { loadTypes } from '../services/codegen.js';
import { askProjectRag } from '../services/ai.js';
import { env } from '../env.js';

export const publicRouter = Router();

async function typeByApiId(projectId: string, apiId: string) {
  const t = await one<ContentType>('SELECT * FROM content_types WHERE project_id = $1 AND api_id = $2', [projectId, apiId]);
  if (!t) throw new HttpError(404, `Unknown content type "${apiId}"`);
  return t;
}

publicRouter.post(
  '/graphql/:project',
  apiKeyAuth,
  ah(async (req, res) => {
    const { query, variables, operationName } = req.body ?? {};
    if (typeof query !== 'string') throw new HttpError(400, 'Body must include a GraphQL "query" string');
    const schema = await schemaForProject(req.delivery!.project.id);
    const result = await graphql({ schema, source: query, variableValues: variables, operationName, contextValue: { canPreview: req.delivery!.canPreview } });
    res.json(result);
  }),
);

publicRouter.get(
  '/v1/:project',
  apiKeyAuth,
  ah(async (req, res) => {
    const types = await loadTypes(req.delivery!.project.id);
    const project = await one('SELECT name, slug, schema_version FROM projects WHERE id = $1', [req.delivery!.project.id]);
    res.json({
      project,
      types: types.map((t) => ({ name: t.name, apiId: t.api_id, description: t.description, fields: t.fields })),
    });
  }),
);

publicRouter.get(
  '/v1/:project/sdk.ts',
  apiKeyAuth,
  ah(async (req, res) => {
    const row = await one('SELECT * FROM sdk_versions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1', [req.delivery!.project.id]);
    if (!row) throw new HttpError(404, 'No SDK generated yet');
    res.setHeader('content-type', 'text/typescript');
    res.setHeader('x-aether-sdk-version', row.version);
    res.send(row.code.replace('__BASE_URL__', env.publicUrl));
  }),
);

publicRouter.post(
  '/v1/:project/ask',
  apiKeyAuth,
  ah(async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 2) throw new HttpError(400, 'Body must include a "question" string');
    const result = await askProjectRag({
      projectId: req.delivery!.project.id,
      question,
      publishedOnly: !req.delivery!.preview,
    });
    res.json(result);
  }),
);

publicRouter.get(
  '/v1/:project/:type',
  apiKeyAuth,
  ah(async (req, res) => {
    const { project, preview } = req.delivery!;
    const type = await typeByApiId(project.id, req.params.type);
    const { rows, total, limit, offset } = await queryEntries(type, {
      preview,
      limit: Number(req.query.limit ?? 20),
      offset: Number(req.query.offset ?? 0),
      filter: parseFilter(req.query),
      order: req.query.order as string | undefined,
    });
    let items = rows.map((r) => serialize(type, r, preview));
    if (req.query.include) items = await resolveReferences(await loadTypes(project.id), type, items, preview);
    res.json({ items, total, limit, offset });
  }),
);

publicRouter.get(
  '/v1/:project/:type/:id',
  apiKeyAuth,
  ah(async (req, res) => {
    const { project, preview } = req.delivery!;
    const type = await typeByApiId(project.id, req.params.type);
    const row = await one<EntryRow>(
      `SELECT * FROM entries WHERE id::text = $1 AND type_id = $2 ${preview ? '' : 'AND published_data IS NOT NULL'}`,
      [req.params.id, type.id],
    );
    if (!row) throw new HttpError(404, 'Entry not found');
    let item = serialize(type, row, preview);
    if (req.query.include) [item] = await resolveReferences(await loadTypes(project.id), type, [item], preview);
    res.json(item);
  }),
);

/** Public JSON for a shareable preview link — any frontend can render it. */
publicRouter.get(
  '/preview/:token',
  ah(async (req, res) => {
    const pv = await one(
      `SELECT p.*, pr.name AS project_name, pr.slug AS project_slug FROM previews p JOIN projects pr ON pr.id = p.project_id
        WHERE p.token = $1 AND p.expires_at > now()`,
      [req.params.token],
    );
    if (!pv) throw new HttpError(404, 'This preview link has expired or does not exist');
    const row = await one<EntryRow>('SELECT * FROM entries WHERE id = $1', [pv.entry_id]);
    const types = await loadTypes(pv.project_id);
    const type = types.find((t) => t.id === row!.type_id)!;
    const [item] = await resolveReferences(types, type, [serialize(type, row!, true)], true);
    res.json({
      project: { name: pv.project_name, slug: pv.project_slug },
      type: { name: type.name, apiId: type.api_id, fields: type.fields, displayField: type.display_field },
      entry: item,
      expiresAt: pv.expires_at,
    });
  }),
);

/** Built-in request bin so webhook deliveries can be inspected without external services. */
publicRouter.post(
  '/inbox/:projectId',
  ah(async (req, res) => {
    const exists = await one('SELECT 1 FROM projects WHERE id::text = $1', [req.params.projectId]);
    if (!exists) throw new HttpError(404, 'Unknown inbox');
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith('x-') || k === 'content-type' || k === 'user-agent'));
    await q('INSERT INTO inbox_requests (project_id, headers, body) VALUES ($1,$2,$3)', [req.params.projectId, headers, req.body ?? null]);
    await q(
      `DELETE FROM inbox_requests WHERE project_id = $1 AND id NOT IN (SELECT id FROM inbox_requests WHERE project_id = $1 ORDER BY id DESC LIMIT 200)`,
      [req.params.projectId],
    );
    res.json({ received: true });
  }),
);
