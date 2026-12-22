import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { getToken, wsBase, type Field } from '../lib/api';

/** Transaction origin for edits made by this client's form controls (tracked by the undo manager). */
export const LOCAL = Symbol('local-edit');

const teardown = new WeakMap<WebsocketProvider, ReturnType<typeof setTimeout>>();

export interface Peer {
  clientId: number;
  user: { id?: string; name: string; color: string };
  field: string | null;
}

export interface Collab {
  doc: Y.Doc;
  provider: WebsocketProvider;
  synced: boolean;
  status: 'connecting' | 'connected' | 'disconnected';
  peers: Peer[];
  undo: Y.UndoManager;
  setFocus: (field: string | null) => void;
}

export function useCollab(
  entryId: string,
  fields: Field[],
  user: { id: string; name: string; color: string } | null,
  opts: { preview?: string } = {},
): Collab {
  const { doc, provider } = useMemo(() => {
    const doc = new Y.Doc();
    const params: Record<string, string> = opts.preview ? { preview: opts.preview } : { token: getToken() ?? '' };
    const provider = new WebsocketProvider(wsBase(), entryId, doc, { params, connect: true });
    return { doc, provider };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, opts.preview]);

  const [synced, setSynced] = useState(false);
  const [status, setStatus] = useState<Collab['status']>('connecting');
  const [peers, setPeers] = useState<Peer[]>([]);

  const undo = useMemo(() => {
    const types: Y.AbstractType<any>[] = [doc.getMap('values')];
    for (const f of fields) if (f.type === 'text' || f.type === 'longtext' || f.type === 'slug') types.push(doc.getText(`text:${f.apiId}`));
    return new Y.UndoManager(types, { trackedOrigins: new Set([LOCAL]), captureTimeout: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, fields.map((f) => f.apiId).join(',')]);

  useEffect(() => {
    const onSync = (s: boolean) => s && setSynced(true);
    const onStatus = ({ status }: { status: Collab['status'] }) => setStatus(status);
    // Deferred: TipTap's cursor extension writes awareness while React is rendering.
    const onAwareness = () =>
      queueMicrotask(() => {
        const list: Peer[] = [];
        provider.awareness.getStates().forEach((state: any, clientId) => {
          if (clientId === doc.clientID || !state.user) return;
          list.push({ clientId, user: state.user, field: state.field ?? null });
        });
        setPeers(list);
      });
    provider.on('sync', onSync);
    provider.on('status', onStatus);
    provider.awareness.on('change', onAwareness);
    if (user && !opts.preview) provider.awareness.setLocalStateField('user', { id: user.id, name: user.name, color: user.color });
    return () => {
      provider.off('sync', onSync);
      provider.off('status', onStatus);
      provider.awareness.off('change', onAwareness);
    };
  }, [provider, doc, user, opts.preview]);

  useEffect(() => {
    clearTimeout(teardown.get(provider));
    provider.connect();
    return () => {
      provider.disconnect();
      // Deferred so a StrictMode remount (same provider) can cancel the teardown.
      teardown.set(
        provider,
        setTimeout(() => {
          provider.destroy();
          doc.destroy();
        }, 0),
      );
    };
  }, [provider, doc]);

  return {
    doc,
    provider,
    synced,
    status,
    peers,
    undo,
    setFocus: (field) => provider.awareness.setLocalStateField('field', field),
  };
}

/** Plain JSON view of the doc, mirroring the server's projection. */
export function readValue(doc: Y.Doc, f: Field): any {
  if (f.type === 'text' || f.type === 'longtext' || f.type === 'slug') return doc.getText(`text:${f.apiId}`).toString();
  if (f.type === 'richtext') return doc.getXmlFragment(`rich:${f.apiId}`).toString();
  return doc.getMap('values').get(f.apiId) ?? null;
}

export function useYValue<T = any>(doc: Y.Doc, key: string): [T | null, (v: T | null) => void] {
  const map = doc.getMap('values');
  const [value, setValue] = useState<T | null>((map.get(key) as T) ?? null);
  useEffect(() => {
    setValue((map.get(key) as T) ?? null);
    const obs = (e: Y.YMapEvent<unknown>) => e.keysChanged.has(key) && setValue((map.get(key) as T) ?? null);
    map.observe(obs);
    return () => map.unobserve(obs);
  }, [map, key]);
  const set = (v: T | null) =>
    doc.transact(() => {
      if (v === null || v === undefined) map.delete(key);
      else map.set(key, v);
    }, LOCAL);
  return [value, set];
}
