import { Fragment, useState } from 'react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useApi, useInterval, timeAgo } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { CopyButton, Empty, Loading, Modal, PageHeader } from '../components/ui';

const VERIFY_SNIPPET = `import crypto from 'node:crypto';

// Express example — use the raw body for signature checks
app.post('/hooks/aether', express.raw({ type: 'application/json' }), (req, res) => {
  const expected = 'sha256=' + crypto
    .createHmac('sha256', process.env.AETHER_WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');
  const given = req.header('x-aether-signature') ?? '';
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))) {
    return res.status(401).end();
  }
  const { event, data } = JSON.parse(req.body);
  if (event === 'entry.published') revalidate(data.type, data.id);
  res.json({ ok: true });
});`;

export function Webhooks() {
  const { project, isAdmin } = useProject();
  const toast = useToast();
  const { data, reload } = useApi<{ webhooks: any[]; events: string[]; inboxUrl: string }>(`/projects/${project.id}/webhooks`);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [tab, setTab] = useState<'deliveries' | 'inbox' | 'verify'>('deliveries');
  useInterval(reload, 6000);
  if (!data) return <Loading />;
  const hook = data.webhooks.find((h) => h.id === selected) ?? data.webhooks[0];

  const test = async (id: string) => {
    const r = await api(`/projects/${project.id}/webhooks/${id}/test`, { method: 'POST' });
    toast(r.success ? 'Ping delivered ✓' : 'Ping failed — see delivery log', r.success ? 'success' : 'error');
    reload();
  };

  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      <PageHeader eyebrow="Webhooks" title="Event delivery" sub="Notify your sites and services when content changes. Every request is signed with HMAC-SHA256 and retried up to 3 times.">
        {isAdmin && <button className="btn btn-primary" onClick={() => setEditing({ name: '', url: '', events: ['entry.published'], active: true })}>+ Add webhook</button>}
      </PageHeader>

      <div className="grid-2" style={{ gridTemplateColumns: '380px 1fr', alignItems: 'start' }}>
        <div className="col">
          {data.webhooks.map((h) => (
            <div key={h.id} className="card" style={{ padding: 14, cursor: 'pointer', borderColor: hook?.id === h.id ? 'var(--blue)' : undefined }} onClick={() => setSelected(h.id)}>
              <div className="row-between">
                <b>{h.name}</b>
                <span className={`badge ${h.active ? 'badge-published' : 'badge-draft'} badge-dot`}>{h.active ? 'Active' : 'Paused'}</span>
              </div>
              <div className="mono small muted ellipsis" style={{ margin: '4px 0 8px' }}>{h.url}</div>
              <div className="row wrap" style={{ gap: 4 }}>{h.events.map((e: string) => <span key={e} className="chip" style={{ height: 20, fontSize: 10 }}>{e}</span>)}</div>
              <div className="small muted" style={{ marginTop: 8 }}>
                {h.delivery_count} deliveries · {h.delivery_count ? Math.round((h.success_count / h.delivery_count) * 100) : 100}% success · last {timeAgo(h.last_delivery_at)}
              </div>
            </div>
          ))}
          {!data.webhooks.length && <div className="card"><Empty title="No webhooks">Add one to trigger site rebuilds on publish.</Empty></div>}
        </div>

        {hook && (
          <div>
            <div className="card card-pad" style={{ marginBottom: 14 }}>
              <div className="row-between">
                <h2>{hook.name}</h2>
                {isAdmin && (
                  <div className="row">
                    <button className="btn btn-sm" onClick={() => test(hook.id)}>Send test ping</button>
                    <button className="btn btn-sm" onClick={() => setEditing(hook)}>Edit</button>
                    <button className="btn btn-sm btn-danger" onClick={async () => { if (!confirm('Delete webhook?')) return; await api(`/projects/${project.id}/webhooks/${hook.id}`, { method: 'DELETE' }); setSelected(null); reload(); }}>Delete</button>
                  </div>
                )}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <span className="label">Signing secret</span>
                <code className="small grow ellipsis">{isAdmin ? hook.secret : '••••••••••••'}</code>
                {isAdmin && <CopyButton text={hook.secret} onCopied={() => toast('Secret copied', 'success')} />}
                {isAdmin && <button className="btn btn-sm" onClick={async () => { await api(`/projects/${project.id}/webhooks/${hook.id}/rotate-secret`, { method: 'POST' }); toast('Secret rotated', 'success'); reload(); }}>Rotate</button>}
              </div>
            </div>
            <div className="tabs" style={{ padding: 0, marginBottom: 12 }}>
              {(['deliveries', 'inbox', 'verify'] as const).map((t) => (
                <div key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
                  {t === 'deliveries' ? 'Delivery log' : t === 'inbox' ? 'Built-in inbox' : 'Verify signatures'}
                </div>
              ))}
            </div>
            {tab === 'deliveries' && <Deliveries hookId={hook.id} />}
            {tab === 'inbox' && <Inbox url={data.inboxUrl} />}
            {tab === 'verify' && <pre className="code">{VERIFY_SNIPPET}</pre>}
          </div>
        )}
      </div>
      {editing && <HookModal hook={editing} events={data.events} inboxUrl={data.inboxUrl} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function Deliveries({ hookId }: { hookId: string }) {
  const { project, isAdmin } = useProject();
  const toast = useToast();
  const { data, reload } = useApi<{ deliveries: any[] }>(`/projects/${project.id}/webhooks/${hookId}/deliveries`);
  const [open, setOpen] = useState<string | null>(null);
  useInterval(reload, 4000);
  if (!data) return <Loading />;
  if (!data.deliveries.length) return <div className="card"><Empty title="No deliveries yet">Publish an entry or send a test ping.</Empty></div>;
  return (
    <div className="card">
      <table className="table">
        <thead><tr><th>Event</th><th>Status</th><th>Duration</th><th>When</th><th /></tr></thead>
        <tbody>
          {data.deliveries.map((d) => (
            <Fragment key={d.id}>
              <tr className="clickable" onClick={() => setOpen(open === d.id ? null : d.id)}>
                <td className="mono small">{d.event}{d.attempt > 1 && <span className="muted"> · retry {d.attempt}</span>}</td>
                <td><span className={`badge ${d.success ? 'badge-published' : 'badge-error'}`}>{d.status_code ?? 'ERR'}</span></td>
                <td className="small muted">{d.duration_ms}ms</td>
                <td className="small muted">{timeAgo(d.created_at)}</td>
                <td style={{ textAlign: 'right' }}>
                  {isAdmin && (
                    <button className="btn btn-ghost btn-sm" onClick={async (e) => { e.stopPropagation(); const r = await api(`/projects/${project.id}/webhooks/deliveries/${d.id}/redeliver`, { method: 'POST' }); toast(r.success ? 'Redelivered ✓' : 'Redelivery failed', r.success ? 'success' : 'error'); reload(); }}>
                      Redeliver
                    </button>
                  )}
                </td>
              </tr>
              {open === d.id && (
                <tr>
                  <td colSpan={5} style={{ background: '#fcfaf6' }}>
                    <div className="grid-2">
                      <div><div className="label" style={{ marginBottom: 6 }}>Payload</div><pre className="code" style={{ maxHeight: 260, fontSize: 11 }}>{JSON.stringify(d.payload, null, 2)}</pre></div>
                      <div><div className="label" style={{ marginBottom: 6 }}>Response</div><pre className="code code-light" style={{ maxHeight: 260, fontSize: 11, whiteSpace: 'pre-wrap' }}>{d.response_body || '(empty)'}</pre></div>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Inbox({ url }: { url: string }) {
  const { project } = useProject();
  const { data, reload } = useApi<{ requests: any[] }>(`/projects/${project.id}/webhooks/inbox/requests`);
  useInterval(reload, 3000);
  return (
    <div className="col">
      <div className="card" style={{ padding: 12 }}>
        <div className="small muted">A request bin built into Aether Studio. Point any webhook here to inspect exactly what your services will receive.</div>
        <code className="small">{url}</code>
      </div>
      {data?.requests.map((r) => (
        <div key={r.id} className="card" style={{ padding: 12 }}>
          <div className="row-between">
            <span className="mono small"><b>{r.headers['x-aether-event'] ?? r.body?.event}</b></span>
            <span className="small muted">{timeAgo(r.created_at)}</span>
          </div>
          <div className="mono muted ellipsis" style={{ fontSize: 10.5, margin: '4px 0' }}>x-aether-signature: {r.headers['x-aether-signature']}</div>
          <pre className="code" style={{ maxHeight: 180, fontSize: 11 }}>{JSON.stringify(r.body, null, 2)}</pre>
        </div>
      ))}
      {!data?.requests.length && <div className="muted small">No requests received yet.</div>}
    </div>
  );
}

function HookModal({ hook, events, inboxUrl, onClose, onSaved }: { hook: any; events: string[]; inboxUrl: string; onClose: () => void; onSaved: () => void }) {
  const { project } = useProject();
  const toast = useToast();
  const [form, setForm] = useState({ name: hook.name, url: hook.url, events: hook.events as string[], active: hook.active });
  const save = async () => {
    try {
      if (hook.id) await api(`/projects/${project.id}/webhooks/${hook.id}`, { method: 'PUT', body: form });
      else await api(`/projects/${project.id}/webhooks`, { body: form });
      toast('Webhook saved', 'success');
      onSaved();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <Modal title={hook.id ? 'Edit webhook' : 'Add webhook'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!form.name || !form.url || !form.events.length} onClick={save}>Save</button></>}>
      <div className="field"><label>Name</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Rebuild Vercel site" /></div>
      <div className="field">
        <label>Endpoint URL</label>
        <input className="input mono" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/api/revalidate" />
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setForm({ ...form, url: inboxUrl })}>Use built-in inbox</button>
      </div>
      <div className="field">
        <label>Events</label>
        <div className="grid-2" style={{ gap: 6 }}>
          {events.map((ev) => (
            <label key={ev} className="checkbox small">
              <input type="checkbox" checked={form.events.includes(ev)} onChange={(e) => setForm({ ...form, events: e.target.checked ? [...form.events, ev] : form.events.filter((x) => x !== ev) })} />
              <span className="mono">{ev}</span>
            </label>
          ))}
        </div>
      </div>
      <label className="checkbox"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
    </Modal>
  );
}
