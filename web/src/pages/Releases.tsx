import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type EntrySummary } from '../lib/api';
import { useProject } from '../lib/project';
import { useApi, useInterval, fmtDate, timeAgo } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Empty, Loading, Modal, PageHeader, StatusBadge } from '../components/ui';

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function Releases() {
  const { releaseId } = useParams();
  const { project, canEdit } = useProject();
  const navigate = useNavigate();
  const toast = useToast();
  const list = useApi<{ releases: any[] }>(`/projects/${project.id}/releases`);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  useInterval(list.reload, 5000);
  const base = `/p/${project.id}/releases`;

  const create = async () => {
    const r = await api(`/projects/${project.id}/releases`, { body: { name, description } });
    setCreating(false);
    setName('');
    setDescription('');
    await list.reload();
    toast('Release created', 'success');
    navigate(`${base}/${r.release.id}`);
  };

  const selected = releaseId ?? list.data?.releases[0]?.id;

  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      <PageHeader eyebrow="Releases" title="Scheduled publishing" sub="Bundle entries into a release, then publish them together — now or at a scheduled time. Webhooks fire when it goes live.">
        {canEdit && <button className="btn btn-primary" onClick={() => setCreating(true)}>+ New release</button>}
      </PageHeader>
      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 24 }}>
        <div className="col" style={{ gap: 6 }}>
          {list.loading && !list.data && <Loading />}
          {list.data?.releases.map((r) => (
            <Link key={r.id} to={`${base}/${r.id}`} className="card" style={{ padding: 14, color: 'inherit', textDecoration: 'none', borderColor: r.id === selected ? 'var(--blue)' : undefined }}>
              <div className="row-between">
                <b>{r.name}</b>
                <StatusBadge status={r.status} />
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {r.entry_count} entries · {r.status === 'scheduled' ? `goes live ${timeAgo(r.scheduled_at)}` : r.published_at ? `published ${timeAgo(r.published_at)}` : 'not scheduled'}
              </div>
            </Link>
          ))}
          {list.data && !list.data.releases.length && <div className="muted small">No releases yet.</div>}
        </div>
        {selected ? <ReleaseDetail key={selected} id={selected} onChange={list.reload} /> : <div className="card"><Empty title="Nothing scheduled">Create a release to group launches.</Empty></div>}
      </div>
      {creating && (
        <Modal title="New release" onClose={() => setCreating(false)} footer={<><button className="btn" onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={!name} onClick={create}>Create</button></>}>
          <div className="field"><label>Name</label><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Black Friday launch" /></div>
          <div className="field"><label>Description</label><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        </Modal>
      )}
    </div>
  );
}

function ReleaseDetail({ id, onChange }: { id: string; onChange: () => void }) {
  const { project, canEdit } = useProject();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, reload, setData } = useApi<{ release: any; entries: any[] }>(`/projects/${project.id}/releases/${id}`);
  const [adding, setAdding] = useState(false);
  const [when, setWhen] = useState(() => toLocalInput(new Date(Date.now() + 3600_000)));
  useInterval(reload, 5000);
  if (!data) return <Loading />;
  const { release, entries } = data;
  const editable = canEdit && release.status !== 'published' && release.status !== 'publishing';

  const act = async (fn: () => Promise<any>, msg: string) => {
    try {
      await fn();
      toast(msg, 'success');
      reload();
      onChange();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <div>
      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <div className="row-between">
          <div>
            <div className="row"><h2>{release.name}</h2><StatusBadge status={release.status} /></div>
            {release.description && <div className="muted" style={{ marginTop: 4 }}>{release.description}</div>}
          </div>
          {canEdit && release.status !== 'published' && (
            <button className="btn btn-danger btn-sm" onClick={() => act(async () => { await api(`/projects/${project.id}/releases/${id}`, { method: 'DELETE' }); navigate(`/p/${project.id}/releases`); }, 'Release deleted')}>Delete</button>
          )}
        </div>
        <div className="divider" />
        {release.status === 'published' ? (
          <div className="row"><span style={{ fontSize: 20 }}>🚀</span><span>Published {fmtDate(release.published_at)}</span></div>
        ) : release.status === 'scheduled' ? (
          <div className="row-between">
            <div className="row"><span className="live-dot" /><span>Scheduled for <b>{fmtDate(release.scheduled_at)}</b> ({timeAgo(release.scheduled_at)})</span></div>
            {editable && (
              <div className="row">
                <button className="btn btn-sm" onClick={() => act(() => api(`/projects/${project.id}/releases/${id}/schedule`, { body: { scheduledAt: null } }), 'Unscheduled')}>Unschedule</button>
                <button className="btn btn-primary btn-sm" onClick={() => act(() => api(`/projects/${project.id}/releases/${id}/publish`, { method: 'POST' }), 'Release published')}>Publish now</button>
              </div>
            )}
          </div>
        ) : (
          editable && (
            <div className="row wrap">
              <input className="input" type="datetime-local" style={{ width: 240 }} value={when} onChange={(e) => setWhen(e.target.value)} />
              <button className="btn" disabled={!entries.length} onClick={() => act(() => api(`/projects/${project.id}/releases/${id}/schedule`, { body: { scheduledAt: new Date(when).toISOString() } }), 'Release scheduled')}>◷ Schedule</button>
              <button className="btn" disabled={!entries.length} onClick={() => act(() => api(`/projects/${project.id}/releases/${id}/schedule`, { body: { scheduledAt: new Date(Date.now() + 15_000).toISOString() } }), 'Going live in 15 seconds')}>Schedule in 15s (demo)</button>
              <span className="grow" />
              <button className="btn btn-primary" disabled={!entries.length} onClick={() => act(() => api(`/projects/${project.id}/releases/${id}/publish`, { method: 'POST' }), 'Release published')}>Publish now</button>
            </div>
          )
        )}
      </div>

      <div className="row-between" style={{ marginBottom: 10 }}>
        <div className="label">[ {entries.length} entries in this release ]</div>
        {editable && <button className="btn btn-sm" onClick={() => setAdding(true)}>+ Add entries</button>}
      </div>
      <div className="card">
        {!entries.length ? (
          <Empty title="Empty release">Add entries here, or use “Add to release” from any entry's ⋯ menu.</Empty>
        ) : (
          <table className="table">
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td><Link to={`/p/${project.id}/entries/${e.id}`} style={{ fontWeight: 500 }}>{e.title}</Link></td>
                  <td className="muted">{e.type_icon} {e.type_name}</td>
                  <td><StatusBadge status={e.status} /></td>
                  <td style={{ textAlign: 'right' }}>
                    {editable && (
                      <button className="btn btn-ghost btn-sm" onClick={async () => setData({ release, entries: (await api(`/projects/${project.id}/releases/${id}/entries/${e.id}`, { method: 'DELETE' })).entries })}>Remove</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {adding && <AddEntries existing={entries.map((e) => e.id)} onClose={() => setAdding(false)} onAdd={async (ids) => { const r = await api(`/projects/${project.id}/releases/${id}/entries`, { body: { entryIds: ids } }); setData({ release, entries: r.entries }); setAdding(false); onChange(); }} />}
    </div>
  );
}

function AddEntries({ existing, onClose, onAdd }: { existing: string[]; onClose: () => void; onAdd: (ids: string[]) => void }) {
  const { project } = useProject();
  const { data } = useApi<{ entries: EntrySummary[] }>(`/projects/${project.id}/entries`);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const candidates = (data?.entries ?? []).filter((e) => !existing.includes(e.id) && e.title.toLowerCase().includes(search.toLowerCase()));
  return (
    <Modal title="Add entries to release" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!picked.size} onClick={() => onAdd([...picked])}>Add {picked.size || ''}</button></>}>
      <input className="input" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 10 }} autoFocus />
      <div style={{ maxHeight: 380, overflowY: 'auto' }}>
        {candidates.map((e) => (
          <label key={e.id} className="type-list-item">
            <input type="checkbox" checked={picked.has(e.id)} onChange={() => setPicked((s) => { const n = new Set(s); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n; })} />
            <span className="grow">{e.title}</span>
            <span className="small muted">{e.type_icon} {e.type_name}</span>
            <StatusBadge status={e.status} />
          </label>
        ))}
      </div>
    </Modal>
  );
}
