import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const DEMO = [
  ['rakesh@aether.studio', 'Rakesh · Owner'],
  ['maya@aether.studio', 'Maya · Editor'],
  ['leo@aether.studio', 'Leo · Admin'],
  ['priya@aether.studio', 'Priya · Viewer'],
];

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('next') ?? '';
  const next = /^\/(?![/\\])[^\\\s]*$/.test(requested) ? requested : '/projects';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const submit = async (e?: FormEvent, override?: { email: string; password: string }) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'login' || override) await login(override?.email ?? email, override?.password ?? password);
      else await register(name, email, password);
      navigate(next);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-art">
        <Link to="/" className="brand" style={{ color: '#fff', padding: 0 }}>
          <div className="brand-mark" style={{ background: '#fff', color: 'var(--blue)' }}>A</div>Aether Studio
        </Link>
        <div>
          <div className="label" style={{ color: 'rgba(255,255,255,.7)' }}>[ Headless CMS ]</div>
          <h1 style={{ marginTop: 12 }}>Edit together.<br />Ship typed content.</h1>
          <p style={{ fontFamily: 'var(--serif)', fontSize: 18, opacity: 0.9, maxWidth: 440 }}>
            Real-time collaborative editing, a generated TypeScript SDK and instant previews — in one studio.
          </p>
        </div>
        <div className="small" style={{ opacity: 0.7 }}>Tip: open the same entry in two browsers to see live cursors.</div>
      </div>
      <div className="auth-form">
        <form onSubmit={submit} style={{ width: 'min(380px, 100%)' }}>
          <div className="label">[ {mode === 'login' ? 'Welcome back' : 'Create account'} ]</div>
          <h1 style={{ color: 'var(--blue)', margin: '8px 0 24px' }}>{mode === 'login' ? 'Sign in' : 'Start free'}</h1>
          {mode === 'register' && (
            <div className="field">
              <label>Name</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
            </div>
          )}
          <div className="field">
            <label>Email</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={mode === 'login'} />
          </div>
          <div className="field">
            <label>Password</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
          </div>
          {error && <div className="badge badge-error" style={{ height: 'auto', padding: '8px 10px', marginBottom: 12, width: '100%' }}>{error}</div>}
          <button className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <div className="small muted" style={{ marginTop: 14, textAlign: 'center' }}>
            {mode === 'login' ? (
              <>No account? <Link to="/register">Create one</Link></>
            ) : (
              <>Already have an account? <Link to="/login">Sign in</Link></>
            )}
          </div>
          {mode === 'login' && (
            <div className="card card-pad" style={{ marginTop: 28, background: 'var(--canvas)' }}>
              <div className="label" style={{ marginBottom: 10 }}>[ One-click demo accounts · password demo1234 ]</div>
              <div className="grid-2" style={{ gap: 8 }}>
                {DEMO.map(([em, label]) => (
                  <button key={em} type="button" className="btn btn-sm" disabled={busy} onClick={() => submit(undefined, { email: em, password: 'demo1234' })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
