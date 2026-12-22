import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { ProjectProvider, useProject } from '../lib/project';
import { useAuth } from '../lib/auth';
import { Avatar, Loading } from './ui';
import { CommandPalette } from './CommandPalette';

function Sidebar({ onPalette }: { onPalette: () => void }) {
  const { project, types } = useProject();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const base = `/p/${project.id}`;
  const item = (to: string, icon: string, label: string, end = false, count?: number) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
      <span className="nav-icon">{icon}</span>
      <span className="ellipsis">{label}</span>
      {count !== undefined && <span className="count">{count}</span>}
    </NavLink>
  );
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">A</div>
        Aether Studio
      </div>
      <div className="project-switch" onClick={() => navigate('/projects')} title="Switch project">
        <div className="grow">
          <div className="label" style={{ fontSize: 9.5 }}>Project</div>
          <div className="ellipsis" style={{ fontWeight: 600, fontSize: 13 }}>{project.name}</div>
        </div>
        <span className="muted">⇅</span>
      </div>
      <button className="btn btn-sm" style={{ justifyContent: 'space-between', margin: '4px 0 6px' }} onClick={onPalette}>
        <span className="muted">Search & commands</span>
        <span className="kbd">⌘K</span>
      </button>
      {item(base, '◎', 'Dashboard', true)}
      {item(`${base}/content`, '☰', 'All content', true)}
      {item(`${base}/ai`, '✦', 'AI Copilot')}
      <div className="nav-section label">Content</div>
      {types.map((t) => item(`${base}/content/${t.id}`, t.icon, t.name, false, t.entry_count))}
      {!types.length && <div className="small muted" style={{ padding: '2px 10px' }}>No content types yet</div>}
      <div className="nav-section label">Build</div>
      {item(`${base}/schema`, '⌗', 'Schema builder')}
      {item(`${base}/media`, '▣', 'Media library')}
      {item(`${base}/releases`, '◷', 'Releases')}
      <div className="nav-section label">Develop</div>
      {item(`${base}/developers`, '{}', 'API & SDK')}
      {item(`${base}/webhooks`, '⇢', 'Webhooks')}
      {item(`${base}/settings`, '⚙', 'Settings & team')}
      <div style={{ flex: 1 }} />
      {user && (
        <div className="row" style={{ padding: '10px 8px', borderTop: '1px solid var(--line)', marginTop: 10 }}>
          <Avatar name={user.name} color={user.color} />
          <div className="grow">
            <div className="ellipsis" style={{ fontWeight: 600, fontSize: 12.5 }}>{user.name}</div>
            <div className="ellipsis muted" style={{ fontSize: 11 }}>{project.role}</div>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </aside>
  );
}

function Shell() {
  const [palette, setPalette] = useState(false);
  const { project } = useProject();
  const navigate = useNavigate();
  const pendingG = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      const editable = (e.target as HTMLElement)?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (editable || e.metaKey || e.ctrlKey || e.altKey) return;
      const base = `/p/${project.id}`;
      if (pendingG.current) {
        pendingG.current = false;
        const map: Record<string, string> = { d: base, c: `${base}/content`, s: `${base}/schema`, r: `${base}/releases`, a: `${base}/developers`, w: `${base}/webhooks` };
        if (map[e.key]) navigate(map[e.key]);
        return;
      }
      if (e.key === 'g') {
        pendingG.current = true;
        setTimeout(() => (pendingG.current = false), 900);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project.id, navigate]);

  return (
    <div className="shell">
      <Sidebar onPalette={() => setPalette(true)} />
      <main className="main">
        <Outlet />
      </main>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

export function ProjectLayout() {
  const { projectId } = useParams();
  return (
    <ProjectProvider key={projectId} projectId={projectId!} fallback={<Loading />}>
      <Shell />
    </ProjectProvider>
  );
}
