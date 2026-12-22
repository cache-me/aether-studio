import crypto from 'node:crypto';
import { one, q } from '../db.js';
import { assertSafeWebhookUrl } from '../security.js';

export const WEBHOOK_EVENTS = [
  'entry.created',
  'entry.published',
  'entry.unpublished',
  'entry.deleted',
  'release.published',
  'schema.updated',
  'sdk.generated',
] as const;

interface Hook {
  id: string;
  project_id: string;
  url: string;
  secret: string;
  events: string[];
}

export function sign(secret: string, body: string) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
}

async function deliver(hook: Hook, event: string, payload: unknown, attempt = 1): Promise<boolean> {
  const body = JSON.stringify({ event, deliveredAt: new Date().toISOString(), data: payload });
  const started = Date.now();
  let status: number | null = null;
  let text = '';
  try {
    await assertSafeWebhookUrl(hook.url, hook.project_id);
    const res = await fetch(hook.url, {
      redirect: 'manual',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'AetherStudio-Webhooks/1.0',
        'x-aether-event': event,
        'x-aether-signature': sign(hook.secret, body),
        'x-aether-delivery-attempt': String(attempt),
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    status = res.status;
    text = (await res.text()).slice(0, 2000);
  } catch (err: any) {
    text = err?.status === 400 ? `Blocked: ${err.message}` : `Request failed: ${err?.message ?? err}`;
  }
  const success = status !== null && status >= 200 && status < 300;
  await q(
    `INSERT INTO webhook_deliveries (webhook_id, event, payload, status_code, response_body, duration_ms, success, attempt)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [hook.id, event, JSON.parse(body), status, text, Date.now() - started, success, attempt],
  );
  return success;
}

async function deliverWithRetry(hook: Hook, event: string, payload: unknown) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (await deliver(hook, event, payload, attempt)) return;
    await new Promise((r) => setTimeout(r, attempt * 1500));
  }
}

/** Fire-and-forget fan-out to all active hooks subscribed to `event`. */
export function dispatch(projectId: string, event: string, payload: unknown) {
  if (process.env.AETHER_SEEDING) return;
  q<Hook>('SELECT * FROM webhooks WHERE project_id = $1 AND active AND $2 = ANY(events)', [projectId, event])
    .then((hooks) => Promise.all(hooks.map((h) => deliverWithRetry(h, event, payload))))
    .catch((err) => console.error('webhook dispatch failed', err));
}

export async function redeliver(deliveryId: string) {
  const d = await one(
    `SELECT d.event, d.payload, w.* FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = $1`,
    [deliveryId],
  );
  if (!d) return false;
  return deliver(d, d.event, d.payload.data, 1);
}

export async function testHook(hook: Hook) {
  return deliver(hook, 'ping', { message: 'Hello from Aether Studio 👋', webhookId: hook.id });
}
