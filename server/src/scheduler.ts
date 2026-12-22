import { q } from './db.js';
import { publishRelease } from './services/publish.js';

let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const due = await q<{ id: string; created_by: string | null }>(
      `UPDATE releases SET status = 'publishing'
        WHERE status = 'scheduled' AND scheduled_at <= now()
        RETURNING id, created_by`,
    );
    for (const r of due) {
      await publishRelease(r.id, r.created_by).catch((err) => console.error('scheduled release failed', err));
    }
    await q(`DELETE FROM previews WHERE expires_at < now() - interval '1 day'`);
  } finally {
    running = false;
  }
}

export function startScheduler() {
  setInterval(() => tick().catch((e) => console.error('scheduler', e)), 5000);
}
