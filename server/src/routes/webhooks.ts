import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { canManage, loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah, randomToken } from '../util.js';
import { WEBHOOK_EVENTS, redeliver, testHook } from '../services/webhooks.js';
import { logActivity } from '../services/activity.js';
import { internalUrl } from '../env.js';
import { assertSafeWebhookUrl, maskSecret } from '../security.js';

export const webhooksRouter = Router({ mergeParams: true });
webhooksRouter.use(requireAuth, loadProject);

const hookBody = z.object({
  name: z.string().min(1).max(80),
  url: z.string().url().max(2048),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, 'Pick at least one event').max(WEBHOOK_EVENTS.length),
  active: z.boolean().optional().default(true),
});

webhooksRouter.get(
  '/',
  ah(async (req, res) => {
    const webhooks = await q(
      `SELECT w.*,
         (SELECT count(*)::int FROM webhook_deliveries d WHERE d.webhook_id = w.id) AS delivery_count,
         (SELECT count(*)::int FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.success) AS success_count,
         (SELECT max(created_at) FROM webhook_deliveries d WHERE d.webhook_id = w.id) AS last_delivery_at
         FROM webhooks w WHERE w.project_id = $1 ORDER BY w.created_at`,
      [req.project!.id],
    );
    const visible = canManage(req.project!.role) ? webhooks : webhooks.map((w) => ({ ...w, secret: maskSecret(w.secret) }));
    res.json({ webhooks: visible, events: WEBHOOK_EVENTS, inboxUrl: `${internalUrl}/api/inbox/${req.project!.id}` });
  }),
);

webhooksRouter.post(
  '/',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = hookBody.parse(req.body);
    await assertSafeWebhookUrl(body.url, req.project!.id);
    const hook = await one(
      'INSERT INTO webhooks (project_id, name, url, events, secret, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [req.project!.id, body.name, body.url, body.events, randomToken('whsec', 18), body.active],
    );
    await logActivity(req.project!.id, req.user!.id, 'webhook.created', body.name);
    res.status(201).json({ webhook: hook });
  }),
);

webhooksRouter.put(
  '/:hookId',
  requireRole('admin'),
  ah(async (req, res) => {
    const body = hookBody.parse(req.body);
    await assertSafeWebhookUrl(body.url, req.project!.id);
    const hook = await one(
      'UPDATE webhooks SET name=$3, url=$4, events=$5, active=$6 WHERE id = $1 AND project_id = $2 RETURNING *',
      [req.params.hookId, req.project!.id, body.name, body.url, body.events, body.active],
    );
    if (!hook) throw new HttpError(404, 'Webhook not found');
    res.json({ webhook: hook });
  }),
);

webhooksRouter.delete(
  '/:hookId',
  requireRole('admin'),
  ah(async (req, res) => {
    await q('DELETE FROM webhooks WHERE id = $1 AND project_id = $2', [req.params.hookId, req.project!.id]);
    res.json({ ok: true });
  }),
);

webhooksRouter.post(
  '/:hookId/rotate-secret',
  requireRole('admin'),
  ah(async (req, res) => {
    const hook = await one('UPDATE webhooks SET secret = $3 WHERE id = $1 AND project_id = $2 RETURNING *', [
      req.params.hookId,
      req.project!.id,
      randomToken('whsec', 18),
    ]);
    res.json({ webhook: hook });
  }),
);

webhooksRouter.post(
  '/:hookId/test',
  requireRole('admin'),
  ah(async (req, res) => {
    const hook = await one('SELECT * FROM webhooks WHERE id = $1 AND project_id = $2', [req.params.hookId, req.project!.id]);
    if (!hook) throw new HttpError(404, 'Webhook not found');
    res.json({ success: await testHook(hook) });
  }),
);

webhooksRouter.get(
  '/:hookId/deliveries',
  ah(async (req, res) => {
    const deliveries = await q(
      `SELECT d.* FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
        WHERE d.webhook_id = $1 AND w.project_id = $2 ORDER BY d.created_at DESC LIMIT 50`,
      [req.params.hookId, req.project!.id],
    );
    res.json({ deliveries });
  }),
);

webhooksRouter.post(
  '/deliveries/:deliveryId/redeliver',
  requireRole('admin'),
  ah(async (req, res) => {
    const owned = await one(
      'SELECT 1 FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = $1 AND w.project_id = $2',
      [req.params.deliveryId, req.project!.id],
    );
    if (!owned) throw new HttpError(404, 'Delivery not found');
    res.json({ success: await redeliver(req.params.deliveryId) });
  }),
);

webhooksRouter.get(
  '/inbox/requests',
  ah(async (req, res) => {
    const requests = await q('SELECT * FROM inbox_requests WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50', [req.project!.id]);
    res.json({ requests });
  }),
);
