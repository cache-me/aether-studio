import type { IncomingMessage } from 'node:http';
import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { one, q } from './db.js';
import { userFromToken, memberRole, canEdit } from './auth.js';
import { applyDataToDoc, docToData, type Field } from './content.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const PERSIST_DEBOUNCE_MS = 800;

interface Conn {
  readOnly: boolean;
  userId: string | null;
  clientIds: Set<number>;
}

interface Room {
  entryId: string;
  projectId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, Conn>;
  fields: Field[];
  persistTimer?: NodeJS.Timeout;
  lastEditor: string | null;
  dirty: boolean;
  closeTimer?: NodeJS.Timeout;
}

const rooms = new Map<string, Room>();
const loading = new Map<string, Promise<Room | undefined>>();

function send(ws: WebSocket, msg: Uint8Array) {
  if (ws.readyState === WebSocket.OPEN) ws.send(msg, (err) => err && ws.close());
}

async function loadFields(entryId: string) {
  return one<{ project_id: string; fields: Field[]; data: Record<string, unknown> }>(
    `SELECT e.project_id, t.fields, e.data FROM entries e JOIN content_types t ON t.id = e.type_id WHERE e.id = $1`,
    [entryId],
  );
}

/** Builds a Yjs doc for an entry from its stored snapshot, or from its JSON data the first time. */
export async function buildDoc(entryId: string): Promise<{ doc: Y.Doc; fields: Field[]; projectId: string } | undefined> {
  const meta = await loadFields(entryId);
  if (!meta) return undefined;
  const doc = new Y.Doc({ gc: true });
  const snap = await one<{ state: Buffer }>('SELECT state FROM entry_docs WHERE entry_id = $1', [entryId]);
  if (snap) Y.applyUpdate(doc, new Uint8Array(snap.state));
  else applyDataToDoc(doc, meta.fields, meta.data as Record<string, any>);
  return { doc, fields: meta.fields, projectId: meta.project_id };
}

async function persist(room: Room) {
  if (!room.dirty) return;
  room.dirty = false;
  const state = Buffer.from(Y.encodeStateAsUpdate(room.doc));
  const data = docToData(room.doc, room.fields);
  await q(
    `INSERT INTO entry_docs (entry_id, state, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (entry_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
    [room.entryId, state],
  );
  await q(
    `UPDATE entries SET data = $2, updated_at = now(), updated_by = COALESCE($3, updated_by),
       status = CASE WHEN status = 'draft' THEN 'draft'
                     WHEN published_data = $2::jsonb THEN 'published' ELSE 'changed' END
     WHERE id = $1`,
    [room.entryId, JSON.stringify(data), room.lastEditor],
  );
}

function schedulePersist(room: Room) {
  room.dirty = true;
  clearTimeout(room.persistTimer);
  room.persistTimer = setTimeout(() => persist(room).catch((e) => console.error('persist failed', e)), PERSIST_DEBOUNCE_MS);
}

async function getRoom(entryId: string): Promise<Room | undefined> {
  const existing = rooms.get(entryId);
  if (existing) return existing;
  if (loading.has(entryId)) return loading.get(entryId);
  const p = (async () => {
    const built = await buildDoc(entryId);
    if (!built) return undefined;
    const awareness = new awarenessProtocol.Awareness(built.doc);
    awareness.setLocalState(null);
    const room: Room = {
      entryId,
      projectId: built.projectId,
      doc: built.doc,
      awareness,
      conns: new Map(),
      fields: built.fields,
      lastEditor: null,
      dirty: false,
    };
    built.doc.on('update', (update: Uint8Array, origin: unknown) => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      const msg = encoding.toUint8Array(enc);
      room.conns.forEach((_c, ws) => send(ws, msg));
      if (origin instanceof WebSocket) room.lastEditor = room.conns.get(origin)?.userId ?? room.lastEditor;
      schedulePersist(room);
    });
    awareness.on('update', ({ added, updated, removed }: any, origin: unknown) => {
      const changed = [...added, ...updated, ...removed];
      if (origin instanceof WebSocket) {
        const conn = room.conns.get(origin);
        if (conn) {
          added.forEach((id: number) => conn.clientIds.add(id));
          removed.forEach((id: number) => conn.clientIds.delete(id));
        }
      }
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
      const msg = encoding.toUint8Array(enc);
      room.conns.forEach((_c, ws) => send(ws, msg));
    });
    rooms.set(entryId, room);
    return room;
  })();
  loading.set(entryId, p);
  try {
    return await p;
  } finally {
    loading.delete(entryId);
  }
}

function onMessage(room: Room, ws: WebSocket, conn: Conn, data: Uint8Array) {
  const decoder = decoding.createDecoder(data);
  const enc = encoding.createEncoder();
  const type = decoding.readVarUint(decoder);
  if (type === MSG_SYNC) {
    encoding.writeVarUint(enc, MSG_SYNC);
    const syncType = decoding.peekVarUint(decoder);
    if (conn.readOnly && syncType !== syncProtocol.messageYjsSyncStep1) return;
    syncProtocol.readSyncMessage(decoder, enc, room.doc, ws);
    if (encoding.length(enc) > 1) send(ws, encoding.toUint8Array(enc));
  } else if (type === MSG_AWARENESS) {
    awarenessProtocol.applyAwarenessUpdate(room.awareness, decoding.readVarUint8Array(decoder), ws);
  }
}

function closeConn(room: Room, ws: WebSocket) {
  const conn = room.conns.get(ws);
  if (!conn) return;
  room.conns.delete(ws);
  awarenessProtocol.removeAwarenessStates(room.awareness, [...conn.clientIds], null);
  if (room.conns.size === 0) {
    clearTimeout(room.closeTimer);
    room.closeTimer = setTimeout(async () => {
      if (room.conns.size) return;
      clearTimeout(room.persistTimer);
      await persist(room).catch((e) => console.error('persist failed', e));
      if (room.conns.size) return;
      room.doc.destroy();
      rooms.delete(room.entryId);
    }, 5000);
  }
}

async function authorize(req: IncomingMessage, entryId: string): Promise<{ readOnly: boolean; userId: string | null } | null> {
  const url = new URL(req.url ?? '', 'http://x');
  const token = url.searchParams.get('token') ?? undefined;
  const preview = url.searchParams.get('preview');
  if (preview) {
    const row = await one('SELECT entry_id FROM previews WHERE token = $1 AND expires_at > now()', [preview]);
    return row?.entry_id === entryId ? { readOnly: true, userId: null } : null;
  }
  const user = await userFromToken(token);
  if (!user) return null;
  const entry = await one('SELECT project_id FROM entries WHERE id = $1', [entryId]);
  if (!entry) return null;
  const role = await memberRole(entry.project_id, user.id);
  if (!role) return null;
  return { readOnly: !canEdit(role), userId: user.id };
}

export function attachCollab(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '', 'http://x');
    const match = url.pathname.match(/^\/collab\/([0-9a-f-]{36})$/);
    if (!match) return; // let other upgrade handlers (e.g. Vite HMR) take it
    const entryId = match[1];
    const auth = await authorize(req, entryId).catch(() => null);
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, async (ws) => {
      ws.binaryType = 'arraybuffer';
      const pending: ArrayBuffer[] = [];
      let handle = (msg: ArrayBuffer) => void pending.push(msg);
      ws.on('message', (msg: ArrayBuffer) => handle(msg));

      const room = await getRoom(entryId);
      if (!room) return ws.close(4404, 'Entry not found');
      if (ws.readyState !== WebSocket.OPEN) return;
      clearTimeout(room.closeTimer);
      const conn: Conn = { ...auth, clientIds: new Set() };
      room.conns.set(ws, conn);

      handle = (msg: ArrayBuffer) => {
        try {
          onMessage(room, ws, conn, new Uint8Array(msg));
        } catch (err) {
          console.error('collab message error', err);
        }
      };
      pending.splice(0).forEach(handle);
      let alive = true;
      ws.on('pong', () => (alive = true));
      const ping = setInterval(() => {
        if (!alive) return ws.terminate();
        alive = false;
        ws.ping();
      }, 30000);
      ws.on('close', () => {
        clearInterval(ping);
        closeConn(room, ws);
      });

      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, room.doc);
      send(ws, encoding.toUint8Array(enc));
      const states = room.awareness.getStates();
      if (states.size) {
        const aenc = encoding.createEncoder();
        encoding.writeVarUint(aenc, MSG_AWARENESS);
        encoding.writeVarUint8Array(aenc, awarenessProtocol.encodeAwarenessUpdate(room.awareness, [...states.keys()]));
        send(ws, encoding.toUint8Array(aenc));
      }
    });
  });
}

/** Ensures entries.data reflects the live doc before reading it (e.g. on publish). */
export async function flushEntry(entryId: string) {
  const room = rooms.get(entryId);
  if (!room) return;
  clearTimeout(room.persistTimer);
  room.dirty = true;
  await persist(room);
}

/** Applies JSON data to an entry's doc (live room or stored snapshot) — used by version restore. */
export async function writeEntryData(entryId: string, data: Record<string, any>, userId: string) {
  const room = rooms.get(entryId);
  if (room) {
    room.lastEditor = userId;
    applyDataToDoc(room.doc, room.fields, data);
    await flushEntry(entryId);
    return;
  }
  const built = await buildDoc(entryId);
  if (!built) return;
  applyDataToDoc(built.doc, built.fields, data);
  const fake: Room = {
    entryId,
    projectId: built.projectId,
    doc: built.doc,
    awareness: new awarenessProtocol.Awareness(built.doc),
    conns: new Map(),
    fields: built.fields,
    lastEditor: userId,
    dirty: true,
  };
  await persist(fake);
  built.doc.destroy();
}

/** Called when a content type's fields change so live rooms pick up the new field list. */
export function refreshRoomFields(typeEntryIds: string[], fields: Field[]) {
  for (const id of typeEntryIds) {
    const room = rooms.get(id);
    if (room) room.fields = fields;
  }
}

export function liveSessions(projectId: string) {
  const out: { entryId: string; users: { name: string; color: string }[] }[] = [];
  for (const room of rooms.values()) {
    if (room.projectId !== projectId || !room.conns.size) continue;
    const users = [...room.awareness.getStates().values()]
      .map((s: any) => s.user)
      .filter(Boolean)
      .map((u: any) => ({ name: u.name, color: u.color }));
    out.push({ entryId: room.entryId, users });
  }
  return out;
}

export async function flushAll() {
  await Promise.all([...rooms.values()].map((r) => persist(r).catch(() => undefined)));
}
