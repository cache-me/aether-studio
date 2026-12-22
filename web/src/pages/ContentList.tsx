import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type EntrySummary } from '../lib/api';
import { useProject } from '../lib/project';
import { useApi, useInterval, timeAgo } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Avatar, Empty, Loading, PageHeader, StatusBadge } from '../components/ui';

export function ContentList() {
  const { typeId } = useParams();
  const { project, types, canEdit, reloadTypes } = useProject();
  const navigate = useNavigate();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const type = types.find((t) => t.id === typeId);
  const qs = new URLSearchParams();
  if (typeId) qs.set('typeId', typeId);
  if (status) qs.set('status', status);
  if (search) qs.set('search', search);
  const { data, loading, reload } = useApi<{ entries: EntrySummary[] }>(`/projects/${project.id}/entries?${qs}`);
  const live = useApi<{ live: { entryId: string; users: { name: string; color: string }[] }[] }>(`/projects/${project.id}/live`);
  useInterval(() => { reload(); live.reload(); }, 6000);
  const base = `/p/${project.id}`;

  const create = async (tid: string) => {
    try {
      const r = await api(`/projects/${project.id}/entries`, { body: { typeId: tid } });
      reloadTypes();
      navigate(`${base}/entries/${r.entry.id}`);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const bulk = async (action: 'publish' | 'unpublish' | 'delete') => {
    if (action === 'delete' && !confirm(`Delete ${selected.size} entries?`)) return;
    let ok = 0;
    const errors: string[] = [];
    for (const id of selected) {
      try {
        if (action === 'delete') await api(`/projects/${project.id}/entries/${id}`, { method: 'DELETE' });
        else await api(`/projects/${project.id}/entries/${id}/${action}`, { method: 'POST' });
        ok++;
      } catch (e: any) {
        errors.push(e.message);
      }
    }
    toast(`${ok} entr${ok === 1 ? 'y' : 'ies'} ${action === 'delete' ? 'deleted' : action + 'ed'}${errors.length ? ` · ${errors.length} failed: ${errors[0]}` : ''}`, errors.length ? 'error' : 'success');
    setSelected(new Set());
    reload();
    reloadTypes();
  };

  const entries = data?.entries ?? [];
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const liveFor = (id: string) => live.data?.live.find((l) => l.entryId === id)?.users ?? [];

  return (
    <div className="page">
      <PageHeader eyebrow={type ? 'Content type' : 'Content'} title={type ? `${type.icon} ${type.name}` : 'All content'} sub={type?.description}>
        {type && <Link to={`${base}/schema/${type.id}`} className="btn">Edit schema</Link>}
        {canEdit && type && <button className="btn btn-primary" onClick={() => create(type.id)}>+ New {type.name}</button>}
        {canEdit && !type && types.length > 0 && (
          <select className="select" style={{ width: 200 }} value="" onChange={(e) => e.target.value && create(e.target.value)}>
            <option value="">+ New entry…</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.icon} {t.name}</option>)}
          </select>
        )}
      </PageHeader>

      <div className="row" style={{ marginBottom: 14 }}>
        <input className="input" style={{ maxWidth: 320 }} placeholder="Search content…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="select" style={{ width: 170 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="changed">Changed</option>
          <option value="published">Published</option>
        </select>
        <div className="grow" />
        {selected.size > 0 && canEdit && (
          <>
            <span className="small muted">{selected.size} selected</span>
            <button className="btn btn-sm" onClick={() => bulk('publish')}>Publish</button>
            <button className="btn btn-sm" onClick={() => bulk('unpublish')}>Unpublish</button>
            <button className="btn btn-sm btn-danger" onClick={() => bulk('delete')}>Delete</button>
          </>
        )}
      </div>

      <div className="card">
        {loading && !data ? (
          <Loading />
        ) : !entries.length ? (
          <Empty title={types.length ? 'No entries yet' : 'No content types yet'} action={types.length ? (type && canEdit ? <button className="btn btn-primary" onClick={() => create(type.id)}>Create the first {type.name}</button> : null) : <Link className="btn btn-primary" to={`${base}/schema`}>Open schema builder</Link>}>
            {types.length ? 'Entries you create will show up here.' : 'Define a content model first.'}
          </Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>
                  <input type="checkbox" checked={selected.size === entries.length} onChange={(e) => setSelected(e.target.checked ? new Set(entries.map((x) => x.id)) : new Set())} />
                </th>
                <th>Title</th>
                {!type && <th>Type</th>}
                <th>Status</th>
                <th>Updated</th>
                <th style={{ width: 90 }}>Live</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="clickable" onClick={() => navigate(`${base}/entries/${e.id}`)}>
                  <td onClick={(ev) => ev.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} />
                  </td>
                  <td style={{ fontWeight: 500 }}>{e.title}</td>
                  {!type && <td className="muted">{e.type_icon} {e.type_name}</td>}
                  <td><StatusBadge status={e.status} /></td>
                  <td className="small">
                    <div className="row">
                      {e.updated_by_name && <Avatar name={e.updated_by_name} color={e.updated_by_color ?? '#999'} size={20} />}
                      <span className="muted">{timeAgo(e.updated_at)}</span>
                    </div>
                  </td>
                  <td>
                    <span className="avatar-stack">{liveFor(e.id).map((u, i) => <Avatar key={i} name={u.name} color={u.color} size={20} />)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
