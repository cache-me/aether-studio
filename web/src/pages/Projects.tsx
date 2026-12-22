import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type Project } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { Avatar, Loading, Modal } from '../components/ui';

export function Projects() {
  const { data, loading } = useApi<{ projects: Project[] }>('/projects');
  const templates = useApi<{ templates: { id: string; name: string; description: string }[] }>('/projects/templates');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState('blog');

  const create = async () => {
    try {
      const r = await api<{ project: Project }>('/projects', { body: { name, description, template: template || undefined } });
      toast('Project created', 'success');
      navigate(`/p/${r.project.id}`);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="landing" style={{ maxWidth: 1040 }}>
      <nav className="land-nav">
        <Link to="/" className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">A</div>Aether Studio
        </Link>
        {user && (
          <div className="row">
            <Avatar name={user.name} color={user.color} />
            <span style={{ fontWeight: 500 }}>{user.name}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => { logout(); navigate('/login'); }}>Sign out</button>
          </div>
        )}
      </nav>
      <div className="page-header" style={{ marginTop: 24 }}>
        <div>
          <div className="label">[ Workspace ]</div>
          <h1 style={{ color: 'var(--blue)', fontSize: 40, marginTop: 6 }}>Your projects</h1>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>+ New project</button>
      </div>
      {loading ? (
        <Loading />
      ) : (
        <div className="grid-3">
          {data?.projects.map((p) => (
            <Link key={p.id} to={`/p/${p.id}`} className="card card-pad" style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}>
              <div className="row-between">
                <span className="chip">{p.slug}</span>
                <span className="badge">{p.role}</span>
              </div>
              <h2 style={{ color: 'var(--blue)', margin: '16px 0 6px' }}>{p.name}</h2>
              <div className="muted small" style={{ minHeight: 40 }}>{p.description || 'No description'}</div>
              <div className="divider" />
              <div className="row small muted" style={{ gap: 16 }}>
                <span>{p.type_count} types</span>
                <span>{p.entry_count} entries</span>
                <span>{p.member_count} members</span>
              </div>
            </Link>
          ))}
          <button className="card card-pad" onClick={() => setCreating(true)} style={{ borderStyle: 'dashed', background: 'transparent', cursor: 'pointer', minHeight: 180 }}>
            <div style={{ fontSize: 28, color: 'var(--blue)' }}>+</div>
            <div style={{ fontWeight: 500 }}>Create a project</div>
            <div className="small muted">Start blank or from a template</div>
          </button>
        </div>
      )}
      {creating && (
        <Modal
          title="New project"
          subtitle="Each project gets its own content model, API keys and webhooks."
          onClose={() => setCreating(false)}
          footer={
            <>
              <button className="btn" onClick={() => setCreating(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={!name.trim()} onClick={create}>Create project</button>
            </>
          }
        >
          <div className="field">
            <label>Name</label>
            <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Website" />
          </div>
          <div className="field">
            <label>Description</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
          </div>
          <div className="field">
            <label>Starting point</label>
            <div className="type-picker">
              {[{ id: '', name: 'Blank project', description: 'Design your own content model from scratch.' }, ...(templates.data?.templates ?? [])].map((t) => (
                <button key={t.id} type="button" className="type-option" style={t.id === template ? { borderColor: 'var(--blue)', background: 'var(--blue-l)' } : undefined} onClick={() => setTemplate(t.id)}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{t.name}</div>
                    <div className="small muted">{t.description}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
