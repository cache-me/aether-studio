import { createContext, useContext, type ReactNode } from 'react';
import type { ContentType, Project } from './api';
import { useApi } from './hooks';

interface ProjectCtx {
  project: Project;
  types: ContentType[];
  reloadTypes: () => Promise<void>;
  reloadProject: () => Promise<void>;
  canEdit: boolean;
  isAdmin: boolean;
}

const Ctx = createContext<ProjectCtx>(null!);

export function ProjectProvider({ projectId, children, fallback }: { projectId: string; children: ReactNode; fallback: ReactNode }) {
  const p = useApi<{ project: Project }>(`/projects/${projectId}`);
  const t = useApi<{ types: ContentType[] }>(`/projects/${projectId}/types`);
  if (p.error) return <div className="center-fill muted">{p.error}</div>;
  if (!p.data || !t.data) return <>{fallback}</>;
  const role = p.data.project.role;
  return (
    <Ctx.Provider
      value={{
        project: p.data.project,
        types: t.data.types,
        reloadTypes: t.reload,
        reloadProject: p.reload,
        canEdit: role !== 'viewer',
        isAdmin: role === 'owner' || role === 'admin',
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useProject = () => useContext(Ctx);
