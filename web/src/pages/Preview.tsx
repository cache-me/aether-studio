import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, type Field } from '../lib/api';
import { timeAgo } from '../lib/hooks';
import { fragmentToHTML } from '../lib/render';
import { useCollab } from '../editor/useCollab';
import { Loading } from '../components/ui';

interface PreviewData {
  project: { name: string; slug: string };
  type: { name: string; apiId: string; fields: Field[]; displayField: string | null };
  entry: any;
  expiresAt: string;
}

export function PreviewPage() {
  const { token } = useParams();
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<PreviewData>(`/preview/${token}`).then(setData).catch((e) => setError(e.message));
  }, [token]);
  if (error)
    return (
      <div className="center-fill" style={{ flexDirection: 'column', gap: 10, minHeight: '100vh' }}>
        <div className="label">[ Preview unavailable ]</div>
        <h1 style={{ color: 'var(--blue)' }}>Link expired</h1>
        <p className="muted">{error}</p>
      </div>
    );
  if (!data) return <Loading />;
  return <LivePreview token={token!} data={data} />;
}

function LivePreview({ token, data }: { token: string; data: PreviewData }) {
  const collab = useCollab(data.entry.id, data.type.fields, null, { preview: token });
  const [, setTick] = useState(0);
  const [lastChange, setLastChange] = useState<string | null>(null);

  useEffect(() => {
    const onUpdate = () => {
      setTick((t) => t + 1);
      setLastChange(new Date().toISOString());
    };
    collab.doc.on('update', onUpdate);
    return () => collab.doc.off('update', onUpdate);
  }, [collab.doc]);

  const { fields, displayField } = data.type;
  const doc = collab.doc;
  const synced = collab.synced;
  const text = (apiId: string) => doc.getText(`text:${apiId}`).toString();
  const value = (apiId: string) => doc.getMap('values').get(apiId) as any;
  const titleKey = displayField ?? fields.find((f) => f.type === 'text')?.apiId;
  const title = synced && titleKey ? text(titleKey) : data.entry[titleKey ?? ''];
  const refs = (apiId: string) => ([] as any[]).concat(data.entry[apiId] ?? []).filter(Boolean);

  return (
    <div>
      <div className="preview-bar">
        <span className="row">
          <span className="live-dot" /> <b>Live preview</b> · {data.project.name} · {data.type.name}
        </span>
        <span style={{ opacity: 0.75 }}>
          {lastChange ? `Updated ${timeAgo(lastChange)}` : 'Watching for edits'} · link expires {timeAgo(data.expiresAt)}
        </span>
      </div>
      <article className="preview-article">
        <div className="label" style={{ marginBottom: 14 }}>[ {data.type.name} · draft preview ]</div>
        <h1>{title || 'Untitled'}</h1>
        {fields
          .filter((f) => f.apiId !== titleKey)
          .map((f) => {
            if (!synced) return null;
            if (f.type === 'richtext')
              return <div key={f.apiId} className="prose" dangerouslySetInnerHTML={{ __html: fragmentToHTML(doc.getXmlFragment(`rich:${f.apiId}`)) }} />;
            if (f.type === 'longtext') {
              const v = text(f.apiId);
              return v ? <p key={f.apiId} style={{ fontFamily: 'var(--serif)', fontSize: 21, color: 'var(--ink-2)', fontStyle: 'italic' }}>{v}</p> : null;
            }
            if (f.type === 'media') {
              const v = value(f.apiId);
              return v?.url ? <img key={f.apiId} src={v.url} alt="" style={{ width: '100%', borderRadius: 12, margin: '12px 0 24px' }} /> : null;
            }
            if (f.type === 'reference') {
              const items = refs(f.apiId);
              if (!items.length) return null;
              return (
                <div key={f.apiId} className="row wrap" style={{ margin: '6px 0 18px' }}>
                  <span className="label">{f.name}</span>
                  {items.map((r: any) => <span key={r.id} className="chip">{r.name ?? r.title ?? r.id.slice(0, 8)}</span>)}
                </div>
              );
            }
            if (f.type === 'slug' || f.type === 'text') {
              const v = text(f.apiId);
              return v ? <div key={f.apiId} className="small muted" style={{ marginBottom: 8 }}><span className="label">{f.name}</span> {f.type === 'slug' ? `/${v}` : v}</div> : null;
            }
            const v = value(f.apiId);
            if (v === null || v === undefined || v === '') return null;
            return (
              <div key={f.apiId} className="small muted" style={{ marginBottom: 8 }}>
                <span className="label">{f.name}</span> {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
              </div>
            );
          })}
        {!synced && <Loading />}
      </article>
    </div>
  );
}
