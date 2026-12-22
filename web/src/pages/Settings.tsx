import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useProject } from '../lib/project';
import { useApi, timeAgo } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Avatar, PageHeader } from '../components/ui';

const COLORS = ['#2D6DC4', '#E0582B', '#1F9D6B', '#9B51E0', '#D9A000', '#D6336C', '#0E9AA7', '#6C63FF'];
const ROLE_DESC: Record<string, string> = {
  owner: 'Full control, including deleting the project',
  admin: 'Manage schema, webhooks, keys and team',
  editor: 'Create, edit, publish and schedule content',
  viewer: 'Read-only access and live viewing',
};

export function Settings() {
  const { project, isAdmin, reloadProject } = useProject();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const members = useApi<{ members: any[] }>(`/projects/${project.id}/members`);
  const activity = useApi<{ activity: any[] }>(`/projects/${project.id}/activity`);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [myName, setMyName] = useState(user?.name ?? '');

  const saveProject = async () => {
    await api(`/projects/${project.id}`, { method: 'PATCH', body: { name, description } });
    await reloadProject();
    toast('Project updated', 'success');
  };

  const invite = async () => {
    try {
      await api(`/projects/${project.id}/members`, { body: { email, role } });
      setEmail('');
      members.reload();
      toast('Member added', 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const saveProfile = async (patch: { name?: string; color?: string }) => {
    const r = await api('/auth/me', { method: 'PATCH', body: patch });
    setUser(r.user);
    toast('Profile updated', 'success');
  };

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <PageHeader eyebrow="Settings" title="Project & team" />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="label" style={{ marginBottom: 12 }}>[ Project ]</div>
            <div className="field"><label>Name</label><input className="input" value={name} disabled={!isAdmin} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label>Description</label><textarea className="textarea" value={description} disabled={!isAdmin} onChange={(e) => setDescription(e.target.value)} /></div>
            <div className="field"><label>Slug (used in API URLs)</label><input className="input mono" value={project.slug} disabled /></div>
            {isAdmin && <button className="btn btn-primary" onClick={saveProject}>Save</button>}
          </div>

          <div className="card card-pad">
            <div className="label" style={{ marginBottom: 12 }}>[ Your profile ]</div>
            <div className="field">
              <label>Display name</label>
              <div className="row"><input className="input" value={myName} onChange={(e) => setMyName(e.target.value)} /><button className="btn" onClick={() => saveProfile({ name: myName })}>Save</button></div>
            </div>
            <div className="field">
              <label>Cursor colour (shown to collaborators)</label>
              <div className="row">
                {COLORS.map((c) => (
                  <button key={c} onClick={() => saveProfile({ color: c })} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: user?.color === c ? '3px solid var(--ink)' : '2px solid #fff', cursor: 'pointer', boxShadow: '0 0 0 1px var(--line)' }} />
                ))}
              </div>
            </div>
          </div>

          {project.role === 'owner' && (
            <div className="card card-pad" style={{ borderColor: '#f0c4c4' }}>
              <div className="label" style={{ color: 'var(--red)', marginBottom: 8 }}>[ Danger zone ]</div>
              <div className="small muted" style={{ marginBottom: 10 }}>Deleting a project removes all content, versions, API keys and webhooks.</div>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  if (prompt(`Type "${project.slug}" to confirm deletion`) !== project.slug) return;
                  await api(`/projects/${project.id}`, { method: 'DELETE' });
                  toast('Project deleted');
                  navigate('/projects');
                }}
              >
                Delete project
              </button>
            </div>
          )}
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="label" style={{ marginBottom: 12 }}>[ Team · {members.data?.members.length ?? 0} ]</div>
            {members.data?.members.map((m) => (
              <div key={m.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                <Avatar name={m.name} color={m.color} size={30} />
                <div className="grow">
                  <div style={{ fontWeight: 500 }}>{m.name}{m.id === user?.id && <span className="muted"> (you)</span>}</div>
                  <div className="small muted">{m.email}</div>
                </div>
                {isAdmin && m.role !== 'owner' && m.id !== user?.id ? (
                  <>
                    <select className="select" style={{ width: 110, height: 30 }} value={m.role} onChange={async (e) => { await api(`/projects/${project.id}/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }); members.reload(); }}>
                      <option value="admin">Admin</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button className="btn btn-ghost btn-sm btn-danger" onClick={async () => { if (!confirm(`Remove ${m.name}?`)) return; await api(`/projects/${project.id}/members/${m.id}`, { method: 'DELETE' }); members.reload(); }}>✕</button>
                  </>
                ) : (
                  <span className="badge">{m.role}</span>
                )}
              </div>
            ))}
            {isAdmin && (
              <div style={{ marginTop: 14 }}>
                <div className="row">
                  <input className="input" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <select className="select" style={{ width: 120 }} value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button className="btn btn-primary" disabled={!email} onClick={invite}>Add</button>
                </div>
                <div className="small muted" style={{ marginTop: 6 }}>{ROLE_DESC[role]}</div>
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="label" style={{ marginBottom: 12 }}>[ Audit log ]</div>
            <div style={{ maxHeight: 420, overflowY: 'auto' }}>
              {activity.data?.activity.map((a) => (
                <div key={a.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                  <span className="mono muted" style={{ width: 70, fontSize: 11 }}>{timeAgo(a.created_at)}</span>
                  <b>{a.user_name ?? 'System'}</b>
                  <span className="mono muted" style={{ fontSize: 11 }}>{a.action}</span>
                  <span className="ellipsis grow" style={{ color: 'var(--blue)' }}>{a.target}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
