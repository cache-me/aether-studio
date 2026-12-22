import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Loading } from './components/ui';
import { ProjectLayout } from './components/Layout';
import { Landing } from './pages/Landing';
import { AuthPage } from './pages/Auth';
import { Projects } from './pages/Projects';
import { Dashboard } from './pages/Dashboard';
import { ContentList } from './pages/ContentList';
import { EntryEditor } from './pages/EntryEditor';
import { SchemaBuilder } from './pages/SchemaBuilder';
import { Media } from './pages/Media';
import { Releases } from './pages/Releases';
import { Webhooks } from './pages/Webhooks';
import { Developers } from './pages/Developers';
import { Settings } from './pages/Settings';
import { PreviewPage } from './pages/Preview';
import { AiCopilot } from './pages/AiCopilot';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/preview/:token" element={<PreviewPage />} />
      <Route path="/projects" element={<RequireAuth><Projects /></RequireAuth>} />
      <Route path="/p/:projectId" element={<RequireAuth><ProjectLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="content" element={<ContentList />} />
        <Route path="content/:typeId" element={<ContentList />} />
        <Route path="entries/:entryId" element={<EntryEditor />} />
        <Route path="schema" element={<SchemaBuilder />} />
        <Route path="schema/:typeId" element={<SchemaBuilder />} />
        <Route path="media" element={<Media />} />
        <Route path="releases" element={<Releases />} />
        <Route path="releases/:releaseId" element={<Releases />} />
        <Route path="webhooks" element={<Webhooks />} />
        <Route path="developers" element={<Developers />} />
        <Route path="ai" element={<AiCopilot />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
