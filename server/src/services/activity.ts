import { q } from '../db.js';

export async function logActivity(
  projectId: string,
  userId: string | null,
  action: string,
  target = '',
  meta: Record<string, unknown> = {},
) {
  await q('INSERT INTO activity (project_id, user_id, action, target, meta) VALUES ($1, $2, $3, $4, $5)', [
    projectId,
    userId,
    action,
    target,
    meta,
  ]).catch((err) => console.error('activity log failed', err));
}
