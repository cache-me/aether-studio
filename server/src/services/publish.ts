import { one, q } from '../db.js';
import { flushEntry } from '../collab.js';
import { displayTitle, validateData, type ContentType } from '../content.js';
import { HttpError } from '../util.js';
import { dispatch } from './webhooks.js';
import { logActivity } from './activity.js';

async function loadEntry(entryId: string) {
  const row = await one(
    `SELECT e.*, t.api_id AS type_api_id, t.name AS type_name, t.fields, t.display_field
       FROM entries e JOIN content_types t ON t.id = e.type_id WHERE e.id = $1`,
    [entryId],
  );
  if (!row) throw new HttpError(404, 'Entry not found');
  return row;
}

export async function publishEntry(entryId: string, userId: string | null, opts: { releaseId?: string } = {}) {
  await flushEntry(entryId);
  const entry = await loadEntry(entryId);
  const errors = validateData(entry.fields, entry.data);
  if (errors.length) throw new HttpError(422, `Cannot publish: ${errors.join(', ')}`);
  const updated = await one(
    `UPDATE entries SET published_data = data, status = 'published', published_at = now() WHERE id = $1 RETURNING *`,
    [entryId],
  );
  const title = displayTitle(entry as ContentType, entry.data);
  await q(`INSERT INTO versions (entry_id, data, kind, label, created_by) VALUES ($1, $2, 'publish', $3, $4)`, [
    entryId,
    entry.data,
    opts.releaseId ? 'Published via release' : 'Published',
    userId,
  ]);
  await logActivity(entry.project_id, userId, 'entry.published', title, { entryId, type: entry.type_api_id });
  dispatch(entry.project_id, 'entry.published', {
    id: entryId,
    type: entry.type_api_id,
    title,
    publishedAt: updated.published_at,
    fields: entry.data,
  });
  return updated;
}

export async function unpublishEntry(entryId: string, userId: string) {
  const entry = await loadEntry(entryId);
  const updated = await one(
    `UPDATE entries SET published_data = NULL, status = 'draft', published_at = NULL WHERE id = $1 RETURNING *`,
    [entryId],
  );
  const title = displayTitle(entry as ContentType, entry.data);
  await logActivity(entry.project_id, userId, 'entry.unpublished', title, { entryId });
  dispatch(entry.project_id, 'entry.unpublished', { id: entryId, type: entry.type_api_id, title });
  return updated;
}

export async function publishRelease(releaseId: string, userId: string | null) {
  const release = await one('SELECT * FROM releases WHERE id = $1', [releaseId]);
  if (!release) throw new HttpError(404, 'Release not found');
  const entries = await q<{ entry_id: string }>('SELECT entry_id FROM release_entries WHERE release_id = $1', [releaseId]);
  const results: { entryId: string; ok: boolean; error?: string }[] = [];
  for (const { entry_id } of entries) {
    try {
      await publishEntry(entry_id, userId, { releaseId });
      results.push({ entryId: entry_id, ok: true });
    } catch (err: any) {
      results.push({ entryId: entry_id, ok: false, error: err.message });
    }
  }
  const failed = results.filter((r) => !r.ok);
  const status = failed.length && failed.length === results.length ? 'failed' : 'published';
  const updated = await one(`UPDATE releases SET status = $2, published_at = now() WHERE id = $1 RETURNING *`, [releaseId, status]);
  await logActivity(release.project_id, userId, 'release.published', release.name, { results });
  dispatch(release.project_id, 'release.published', { id: releaseId, name: release.name, results });
  return { release: updated, results };
}
