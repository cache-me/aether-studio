import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { api, type ContentType, type Field, type User } from '../lib/api';
import { useApi, timeAgo, fmtDate } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Avatar, CopyButton, StatusBadge } from '../components/ui';

export interface Comment {
  id: string;
  field: string | null;
  text: string;
  author: { id: string; name: string; color: string };
  createdAt: string;
  resolved: boolean;
  replies: { id: string; text: string; author: Comment['author']; createdAt: string }[];
}

export function useComments(doc: Y.Doc) {
  const map = doc.getMap<Comment>('comments');
  const [list, setList] = useState<Comment[]>([]);
  useEffect(() => {
    const update = () => setList([...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    update();
    map.observe(update);
    return () => map.unobserve(update);
  }, [map]);
  return {
    list,
    add: (c: Comment) => map.set(c.id, c),
    update: (id: string, patch: Partial<Comment>) => {
      const cur = map.get(id);
      if (cur) map.set(id, { ...cur, ...patch });
    },
    remove: (id: string) => map.delete(id),
  };
}

const uid = () => Math.random().toString(36).slice(2, 10);

function Comments({ doc, fields, user, focusField, readOnly }: { doc: Y.Doc; fields: Field[]; user: User; focusField: string | null; readOnly: boolean }) {
  const comments = useComments(doc);
  const [text, setText] = useState('');
  const [field, setField] = useState<string>(focusField ?? '');
  const [showResolved, setShowResolved] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  useEffect(() => setField(focusField ?? ''), [focusField]);
  const author = { id: user.id, name: user.name, color: user.color };
  const fieldName = (id: string | null) => fields.find((f) => f.apiId === id)?.name;
  const visible = comments.list.filter((c) => showResolved || !c.resolved);

  return (
    <div style={{ padding: 14 }} className="col">
      {!readOnly && (
        <div className="card" style={{ padding: 10 }}>
          <textarea
            className="textarea"
            style={{ minHeight: 64, border: 0, padding: 4, boxShadow: 'none' }}
            placeholder="Leave a comment… (⌘↵ to post)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) {
                comments.add({ id: uid(), field: field || null, text: text.trim(), author, createdAt: new Date().toISOString(), resolved: false, replies: [] });
                setText('');
              }
            }}
          />
          <div className="row">
            <select className="select" style={{ height: 28, fontSize: 12 }} value={field} onChange={(e) => setField(e.target.value)}>
              <option value="">Whole entry</option>
              {fields.map((f) => <option key={f.apiId} value={f.apiId}>On: {f.name}</option>)}
            </select>
            <button
              className="btn btn-primary btn-sm"
              disabled={!text.trim()}
              onClick={() => {
                comments.add({ id: uid(), field: field || null, text: text.trim(), author, createdAt: new Date().toISOString(), resolved: false, replies: [] });
                setText('');
              }}
            >
              Post
            </button>
          </div>
        </div>
      )}
      <label className="checkbox small muted">
        <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved
      </label>
      {!visible.length && <div className="muted small" style={{ textAlign: 'center', padding: 20 }}>No open comments. Comments sync live to everyone in this entry.</div>}
      {visible.map((c) => (
        <div key={c.id} className={`comment ${c.resolved ? 'resolved' : ''}`}>
          <div className="row">
            <Avatar name={c.author.name} color={c.author.color} size={22} />
            <b className="small">{c.author.name}</b>
            <span className="muted" style={{ fontSize: 11 }}>{timeAgo(c.createdAt)}</span>
          </div>
          {c.field && <div className="chip" style={{ marginTop: 8 }}>{fieldName(c.field) ?? c.field}</div>}
          <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{c.text}</div>
          {c.replies.map((r) => (
            <div key={r.id} style={{ marginTop: 10, paddingLeft: 10, borderLeft: '2px solid var(--line)' }}>
              <div className="row small"><b>{r.author.name}</b><span className="muted" style={{ fontSize: 11 }}>{timeAgo(r.createdAt)}</span></div>
              <div className="small">{r.text}</div>
            </div>
          ))}
          {!readOnly && (
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setReplyTo(replyTo === c.id ? null : c.id)}>Reply</button>
              <button className="btn btn-ghost btn-sm" onClick={() => comments.update(c.id, { resolved: !c.resolved })}>{c.resolved ? 'Reopen' : 'Resolve'}</button>
              {c.author.id === user.id && <button className="btn btn-ghost btn-sm btn-danger" onClick={() => comments.remove(c.id)}>Delete</button>}
            </div>
          )}
          {replyTo === c.id && (
            <div className="row" style={{ marginTop: 6 }}>
              <input
                className="input"
                autoFocus
                style={{ height: 30 }}
                value={reply}
                placeholder="Reply…"
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && reply.trim()) {
                    comments.update(c.id, { replies: [...c.replies, { id: uid(), text: reply.trim(), author, createdAt: new Date().toISOString() }] });
                    setReply('');
                    setReplyTo(null);
                  }
                }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function pmText(v: any): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (v.type === 'text') return v.text ?? '';
  return (v.content ?? []).map(pmText).join(v.type === 'doc' ? '\n' : '');
}

function display(f: Field, v: any): string {
  if (v === null || v === undefined || v === '') return '—';
  if (f.type === 'richtext') return pmText(v) || '—';
  if (f.type === 'media') return v.filename ?? v.url ?? '—';
  if (Array.isArray(v)) return `${v.length} linked`;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

function History({ projectId, entryId, fields, readOnly, onRestored }: { projectId: string; entryId: string; fields: Field[]; readOnly: boolean; onRestored: () => void }) {
  const { data, reload } = useApi<{ versions: any[] }>(`/projects/${projectId}/entries/${entryId}/versions`);
  const current = useApi<{ entry: any }>(`/projects/${projectId}/entries/${entryId}`);
  const [selected, setSelected] = useState<string | null>(null);
  const toast = useToast();
  const version = data?.versions.find((v) => v.id === selected);
  const diffs = useMemo(() => {
    if (!version || !current.data) return [];
    return fields
      .map((f) => ({ f, before: display(f, version.data[f.apiId]), after: display(f, current.data!.entry.data[f.apiId]) }))
      .filter((d) => d.before !== d.after);
  }, [version, current.data, fields]);

  const snapshot = async () => {
    const label = prompt('Name this snapshot', 'Checkpoint');
    if (label === null) return;
    await api(`/projects/${projectId}/entries/${entryId}/versions`, { body: { label } });
    toast('Snapshot saved', 'success');
    reload();
  };

  const restore = async () => {
    if (!version || !confirm('Restore this version? Current content is saved as a snapshot first.')) return;
    await api(`/projects/${projectId}/entries/${entryId}/versions/${version.id}/restore`, { method: 'POST' });
    toast('Version restored for everyone', 'success');
    setSelected(null);
    reload();
    current.reload();
    onRestored();
  };

  const kindLabel: Record<string, string> = { publish: '🚀', manual: '📌', auto: '↺', restore: '↺' };
  return (
    <div>
      {!readOnly && (
        <div style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
          <button className="btn btn-sm" style={{ width: '100%' }} onClick={snapshot}>📌 Save snapshot (⌘S)</button>
        </div>
      )}
      {data?.versions.map((v) => (
        <div key={v.id} className={`version-item ${selected === v.id ? 'selected' : ''}`} onClick={() => { setSelected(selected === v.id ? null : v.id); current.reload(); }}>
          <div className="row-between">
            <b className="small">{kindLabel[v.kind]} {v.label}</b>
            <span className="muted" style={{ fontSize: 11 }}>{timeAgo(v.created_at)}</span>
          </div>
          <div className="small muted">{v.created_by_name ?? 'System'} · {fmtDate(v.created_at)}</div>
          {selected === v.id && (
            <div style={{ marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
              <div className="label" style={{ marginBottom: 6 }}>Changes since this version</div>
              {!diffs.length && <div className="small muted">Identical to current content.</div>}
              {diffs.map(({ f, before, after }) => (
                <div key={f.apiId} style={{ marginBottom: 8 }}>
                  <div className="small" style={{ fontWeight: 600 }}>{f.name}</div>
                  <div className="small" style={{ background: 'var(--red-l)', padding: '3px 6px', borderRadius: 4, textDecoration: 'line-through', maxHeight: 60, overflow: 'hidden' }}>{before.slice(0, 200)}</div>
                  <div className="small" style={{ background: 'var(--green-l)', padding: '3px 6px', borderRadius: 4, marginTop: 2, maxHeight: 60, overflow: 'hidden' }}>{after.slice(0, 200)}</div>
                </div>
              ))}
              {!readOnly && diffs.length > 0 && <button className="btn btn-primary btn-sm" onClick={restore}>Restore this version</button>}
            </div>
          )}
        </div>
      ))}
      {!data?.versions.length && <div className="muted small" style={{ padding: 20, textAlign: 'center' }}>No versions yet. Publishing or saving a snapshot creates one.</div>}
    </div>
  );
}

function Previews({ projectId, entryId, readOnly }: { projectId: string; entryId: string; readOnly: boolean }) {
  const { data, reload } = useApi<{ previews: any[] }>(`/projects/${projectId}/entries/${entryId}/previews`);
  const [hours, setHours] = useState(48);
  const toast = useToast();
  const create = async () => {
    const r = await api(`/projects/${projectId}/entries/${entryId}/previews`, { body: { hours } });
    await navigator.clipboard.writeText(r.preview.url).catch(() => undefined);
    toast('Preview link created & copied', 'success');
    reload();
  };
  return (
    <div style={{ padding: 14 }} className="col">
      <div className="small muted">Share a live, read-only preview with anyone — no account needed. It updates as you type and expires automatically.</div>
      {!readOnly && (
        <div className="row">
          <select className="select" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            <option value={1}>Expires in 1 hour</option>
            <option value={24}>Expires in 24 hours</option>
            <option value={48}>Expires in 2 days</option>
            <option value={168}>Expires in 7 days</option>
            <option value={720}>Expires in 30 days</option>
          </select>
          <button className="btn btn-primary" onClick={create}>Create link</button>
        </div>
      )}
      {data?.previews.map((p) => (
        <div key={p.token} className="card" style={{ padding: 10 }}>
          <div className="mono small ellipsis">{p.url}</div>
          <div className="small muted" style={{ margin: '4px 0 8px' }}>Expires {timeAgo(p.expires_at)} · by {p.created_by_name}</div>
          <div className="row">
            <CopyButton text={p.url} onCopied={() => toast('Copied', 'success')} />
            <a className="btn btn-sm" href={p.url} target="_blank" rel="noreferrer">Open ↗</a>
            {!readOnly && (
              <button className="btn btn-sm btn-danger" onClick={async () => { await api(`/projects/${projectId}/entries/${entryId}/previews/${p.token}`, { method: 'DELETE' }); reload(); }}>
                Revoke
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Info({ entry, type, projectSlug }: { entry: any; type: ContentType; projectSlug: string }) {
  const gql = `query {\n  ${type.api_id}(id: "${entry.id}", preview: true) {\n    id\n${type.fields.slice(0, 5).map((f) => `    ${f.apiId}${f.type === 'richtext' ? ' { html }' : f.type === 'media' ? ' { url }' : f.type === 'reference' ? ' { id }' : ''}`).join('\n')}\n  }\n}`;
  const rest = `GET /api/v1/${projectSlug}/${type.api_id}/${entry.id}`;
  return (
    <div style={{ padding: 14 }} className="col">
      {[
        ['Status', <StatusBadge status={entry.status} />],
        ['Entry ID', <span className="mono small">{entry.id}</span>],
        ['Type', `${type.icon} ${type.name} (${type.api_id})`],
        ['Created', `${fmtDate(entry.created_at)} by ${entry.created_by_name ?? '—'}`],
        ['Updated', `${timeAgo(entry.updated_at)} by ${entry.updated_by_name ?? '—'}`],
        ['Published', fmtDate(entry.published_at)],
      ].map(([k, v], i) => (
        <div key={i} className="row-between" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
          <span className="label">{k}</span>
          <span className="small" style={{ textAlign: 'right' }}>{v}</span>
        </div>
      ))}
      <div className="label" style={{ marginTop: 8 }}>REST</div>
      <pre className="code" style={{ fontSize: 11 }}>{rest}</pre>
      <div className="label">GraphQL</div>
      <pre className="code" style={{ fontSize: 11 }}>{gql}</pre>
    </div>
  );
}

export function SidePanel(props: {
  tab: string;
  setTab: (t: string) => void;
  doc: Y.Doc;
  fields: Field[];
  user: User;
  focusField: string | null;
  readOnly: boolean;
  projectId: string;
  projectSlug: string;
  entry: any;
  type: ContentType;
  onRestored: () => void;
}) {
  const comments = useComments(props.doc);
  const open = comments.list.filter((c) => !c.resolved).length;
  const tabs: [string, string][] = [
    ['comments', `Comments${open ? ` (${open})` : ''}`],
    ['history', 'History'],
    ['preview', 'Preview'],
    ['info', 'Info'],
  ];
  return (
    <aside className="editor-side">
      <div className="tabs">
        {tabs.map(([id, label]) => (
          <div key={id} className={`tab ${props.tab === id ? 'active' : ''}`} onClick={() => props.setTab(id)}>{label}</div>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {props.tab === 'comments' && <Comments doc={props.doc} fields={props.fields} user={props.user} focusField={props.focusField} readOnly={props.readOnly} />}
        {props.tab === 'history' && <History projectId={props.projectId} entryId={props.entry.id} fields={props.fields} readOnly={props.readOnly} onRestored={props.onRestored} />}
        {props.tab === 'preview' && <Previews projectId={props.projectId} entryId={props.entry.id} readOnly={props.readOnly} />}
        {props.tab === 'info' && <Info entry={props.entry} type={props.type} projectSlug={props.projectSlug} />}
      </div>
    </aside>
  );
}
