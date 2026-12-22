/** End-to-end smoke test against a running server: `npm run smoke` (after `npm run seed`). */
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const BASE = process.env.SMOKE_URL ?? 'http://localhost:4100';
let failures = 0;

function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

async function api(path: string, init: RequestInit & { token?: string } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
  });
  const body: any = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Minimal y-websocket client: connects, syncs, applies a local edit. */
function collabEdit(entryId: string, token: string, mutate: (doc: Y.Doc) => void): Promise<Y.Doc> {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const ws = new WebSocket(`${BASE.replace('http', 'ws')}/collab/${entryId}?token=${token}`);
    ws.binaryType = 'arraybuffer';
    let synced = false;
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 0);
      syncProtocol.writeUpdate(enc, update);
      ws.send(encoding.toUint8Array(enc));
    });
    ws.on('open', () => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 0);
      syncProtocol.writeSyncStep1(enc, doc);
      ws.send(encoding.toUint8Array(enc));
    });
    ws.on('message', (data: ArrayBuffer) => {
      const dec = decoding.createDecoder(new Uint8Array(data));
      if (decoding.readVarUint(dec) !== 0) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 0);
      const type = syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
      if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
      if (type === syncProtocol.messageYjsSyncStep2 && !synced) {
        synced = true;
        mutate(doc);
        setTimeout(() => {
          ws.close();
          resolve(doc);
        }, 300);
      }
    });
    ws.on('error', reject);
  });
}

async function main() {
  check('health', (await api('/api/health')).body.ok === true);

  const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'rakesh@aether.studio', password: 'demo1234' }) });
  check('login', login.status === 200);
  const token = login.body.token as string;

  const { body: pl } = await api('/api/projects', { token });
  const project = pl.projects.find((p: any) => p.slug === 'aether-journal');
  check('project list', !!project, `${pl.projects.length} projects`);
  const pid = project.id;

  const { body: kb } = await api(`/api/projects/${pid}/keys`, { token });
  const delivery = kb.keys.find((k: any) => k.kind === 'delivery').token;
  const preview = kb.keys.find((k: any) => k.kind === 'preview').token;

  const rest = await api('/api/v1/aether-journal/post?include=1&order=-_publishedAt', { token: delivery });
  check('REST delivery list', rest.status === 200 && rest.body.total >= 3, `${rest.body.total} published posts`);
  check('REST resolves references', typeof rest.body.items?.[0]?.author?.name === 'string');
  check('REST renders rich text', String(rest.body.items?.[0]?.body?.html ?? '').startsWith('<'));

  const drafts = await api('/api/v1/aether-journal/post?preview=true', { token: preview });
  check('preview key sees drafts', drafts.body.total > rest.body.total, `${drafts.body.total} incl. drafts`);
  check('delivery key cannot preview', (await api('/api/v1/aether-journal/post?preview=true', { token: delivery })).status === 403);
  check('bad key rejected', (await api('/api/v1/aether-journal/post', { token: 'nope' })).status === 401);

  const gql = await api('/api/graphql/aether-journal', {
    method: 'POST',
    token: delivery,
    body: JSON.stringify({ query: '{ _project { name } allPosts(limit: 2, orderBy: "-readingTime") { title readingTime author { name } categories { title } } _allPostsMeta { count } }' }),
  });
  check('GraphQL query', !gql.body.errors && gql.body.data?.allPosts?.length === 2, JSON.stringify(gql.body.errors ?? gql.body.data?._allPostsMeta));

  const { body: tb } = await api(`/api/projects/${pid}/types`, { token });
  const postType = tb.types.find((t: any) => t.api_id === 'post');
  const created = await api(`/api/projects/${pid}/entries`, { method: 'POST', token, body: JSON.stringify({ typeId: postType.id }) });
  check('create entry', created.status === 201);
  const entryId = created.body.entry.id;

  await collabEdit(entryId, token, (doc) => {
    doc.transact(() => {
      doc.getText('text:title').insert(0, 'Smoke test post');
      doc.getText('text:slug').insert(0, 'smoke-test');
      doc.getText('text:excerpt').insert(0, 'A post written over the collab socket.');
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText('Hello from the collab socket')]);
      doc.getXmlFragment('rich:body').insert(0, [p]);
      doc.getMap('values').set('readingTime', 3);
    });
  });
  await sleep(1200);
  const after = await api(`/api/projects/${pid}/entries/${entryId}`, { token });
  check('collab edit persisted to Postgres', after.body.entry.data.title === 'Smoke test post', after.body.entry.data.title);

  const pub = await api(`/api/projects/${pid}/entries/${entryId}/publish`, { method: 'POST', token });
  check('publish', pub.status === 200 && pub.body.entry?.status === 'published', pub.body.error ?? '');
  const one = await api(`/api/v1/aether-journal/post/${entryId}`, { token: delivery });
  check('published entry visible via delivery API', one.body.body?.text === 'Hello from the collab socket');

  const pv = await api(`/api/projects/${pid}/entries/${entryId}/previews`, { method: 'POST', token, body: JSON.stringify({ hours: 1 }) });
  const pvJson = await api(`/api/preview/${pv.body.preview.token}`);
  check('preview link JSON', pvJson.body.entry?.title === 'Smoke test post');

  const versions = await api(`/api/projects/${pid}/entries/${entryId}/versions`, { token });
  check('version history', versions.body.versions.length >= 1);

  await sleep(1500);
  const inbox = await api(`/api/projects/${pid}/webhooks/inbox/requests`, { token });
  check('webhook delivered to inbox', inbox.body.requests.some((r: any) => r.body?.event === 'entry.published'));

  const typeUpdate = await api(`/api/projects/${pid}/types/${postType.id}`, {
    method: 'PUT',
    token,
    body: JSON.stringify({
      name: postType.name,
      apiId: postType.api_id,
      description: postType.description,
      icon: postType.icon,
      displayField: postType.display_field,
      fields: [...postType.fields, { id: 'smoke', name: 'Subtitle', apiId: 'subtitle', type: 'text', required: false }],
    }),
  });
  check('schema change → SDK minor bump', typeUpdate.body.sdk?.bump === 'minor', `v${typeUpdate.body.sdk?.version}`);
  await api(`/api/projects/${pid}/types/${postType.id}`, {
    method: 'PUT',
    token,
    body: JSON.stringify({ name: postType.name, apiId: postType.api_id, description: postType.description, icon: postType.icon, displayField: postType.display_field, fields: postType.fields }),
  });

  await api(`/api/projects/${pid}/entries/${entryId}`, { method: 'DELETE', token });
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
