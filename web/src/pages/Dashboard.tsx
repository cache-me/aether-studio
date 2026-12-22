import { Link, useNavigate } from 'react-router-dom';
import { useProject } from '../lib/project';
import { useApi, useInterval, timeAgo } from '../lib/hooks';
import { Avatar, Loading, PageHeader, StatusBadge } from '../components/ui';

const ACTION_TEXT: Record<string, string> = {
  'entry.published': 'published',
  'entry.unpublished': 'unpublished',
  'entry.created': 'created a',
  'entry.deleted': 'deleted',
  'entry.duplicated': 'duplicated',
  'entry.restored': 'restored a version of',
  'preview.created': 'shared a preview of',
  'release.published': 'published release',
  'release.scheduled': 'scheduled release',
  'release.created': 'created release',
  'release.unscheduled': 'unscheduled release',
  'type.created': 'created content type',
  'type.updated': 'updated content type',
  'type.deleted': 'deleted content type',
  'sdk.generated': 'generated SDK',
  'project.created': 'created project',
  'member.added': 'added',
  'webhook.created': 'added webhook',
  'key.created': 'created API key',
  'key.revoked': 'revoked API key',
  'asset.uploaded': 'uploaded',
};

export function Dashboard() {
  const { project } = useProject();
  const navigate = useNavigate();
  const { data, reload } = useApi<any>(`/projects/${project.id}/dashboard`);
  useInterval(reload, 5000);
  if (!data) return <Loading />;
  const base = `/p/${project.id}`;
  const max = Math.max(1, ...data.publishSeries.map((d: any) => d.count));
  const hookRate = data.webhooks.total ? Math.round((data.webhooks.ok / data.webhooks.total) * 100) : 100;

  return (
    <div className="page">
      <PageHeader eyebrow="Dashboard" title={project.name} sub={project.description}>
        <Link to={`${base}/content`} className="btn">Browse content</Link>
        <Link to={`${base}/developers`} className="btn btn-primary">API & SDK</Link>
      </PageHeader>

      <div className="card stats-strip" style={{ marginBottom: 24, borderRadius: 12 }}>
        <div className="stat"><div className="num">{data.counts.total}</div><div className="cap">total entries</div></div>
        <div className="stat"><div className="num">{data.counts.published}</div><div className="cap">published & live</div></div>
        <div className="stat"><div className="num">{data.counts.changed + data.counts.draft}</div><div className="cap">drafts & pending changes</div></div>
        <div className="stat"><div className="num">{hookRate}%</div><div className="cap">webhook success · {data.webhooks.avg_ms ?? 0}ms avg</div></div>
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '1.4fr 1fr', marginBottom: 24 }}>
        <div className="card card-pad">
          <div className="row-between" style={{ marginBottom: 14 }}>
            <div>
              <div className="label">[ Publishing velocity ]</div>
              <h3 style={{ marginTop: 4 }}>Publishes, last 14 days</h3>
            </div>
            <span className="chip">{data.publishSeries.reduce((s: number, d: any) => s + d.count, 0)} total</span>
          </div>
          <div className="bar-chart">
            {data.publishSeries.map((d: any) => (
              <div key={d.day} className="bar" title={`${d.day}: ${d.count}`} style={{ height: `${(d.count / max) * 100}%` }} />
            ))}
          </div>
          <div className="row-between small muted" style={{ marginTop: 6 }}>
            <span>{data.publishSeries[0]?.day}</span>
            <span>today</span>
          </div>
        </div>
        <div className="card card-pad">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div>
              <div className="label">[ Live now ]</div>
              <h3 style={{ marginTop: 4 }}>Editing sessions</h3>
            </div>
            {data.live.length > 0 && <span className="live-dot" />}
          </div>
          {data.live.length === 0 && <div className="muted small">Nobody is editing right now. Open an entry in two browser windows to see live collaboration.</div>}
          {data.live.map((s: any) => {
            const e = data.recent.find((r: any) => r.id === s.entryId);
            return (
              <Link key={s.entryId} to={`${base}/entries/${s.entryId}`} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)', color: 'inherit' }}>
                <span className="ellipsis">{e ? entryTitle(e) : 'Entry'}</span>
                <span className="avatar-stack">{s.users.map((u: any, i: number) => <Avatar key={i} name={u.name} color={u.color} size={22} />)}</span>
              </Link>
            );
          })}
          <div className="divider" />
          <div className="label" style={{ marginBottom: 8 }}>Content model</div>
          {data.byType.map((t: any) => (
            <Link key={t.id} to={`${base}/content/${t.id}`} className="row-between" style={{ padding: '5px 0', color: 'inherit' }}>
              <span>{t.icon} {t.name}</span>
              <span className="mono small muted">{t.count}</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 6 }}>
            <div className="label">[ Recently edited ]</div>
          </div>
          <table className="table">
            <tbody>
              {data.recent.map((e: any) => (
                <tr key={e.id} className="clickable" onClick={() => navigate(`${base}/entries/${e.id}`)}>
                  <td>
                    <div style={{ fontWeight: 500 }} className="ellipsis">{e.icon} {entryTitle(e)}</div>
                    <div className="small muted">{e.type_name} · {e.updated_by_name ?? '—'} · {timeAgo(e.updated_at)}</div>
                  </td>
                  <td style={{ textAlign: 'right' }}><StatusBadge status={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card card-pad">
          <div className="label" style={{ marginBottom: 12 }}>[ Activity ]</div>
          <div className="col" style={{ gap: 12 }}>
            {data.activity.slice(0, 12).map((a: any) => (
              <div key={a.id} className="row" style={{ alignItems: 'flex-start' }}>
                {a.user_name ? <Avatar name={a.user_name} color={a.user_color} size={24} /> : <span className="avatar" style={{ background: '#999', width: 24, height: 24 }}>⚙</span>}
                <div className="grow small">
                  <b>{a.user_name ?? 'Scheduler'}</b> {ACTION_TEXT[a.action] ?? a.action} <span style={{ color: 'var(--blue)' }}>{a.target}</span>
                  <div className="muted" style={{ fontSize: 11 }}>{timeAgo(a.created_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function entryTitle(e: { data: any; display_field: string | null; fields: any[] }) {
  const key = e.display_field ?? e.fields?.find((f: any) => ['text', 'slug', 'longtext'].includes(f.type))?.apiId;
  const v = key ? e.data?.[key] : '';
  return typeof v === 'string' && v.trim() ? v : 'Untitled';
}
