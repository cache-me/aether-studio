import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type ContentType } from '../lib/api';
import { useProject } from '../lib/project';
import { useApi, timeAgo, fmtDate } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { CopyButton, Loading, Modal, PageHeader } from '../components/ui';

const pascal = (s: string) => s[0].toUpperCase() + s.slice(1);
const plural = (s: string) => (/[^aeiou]y$/i.test(s) ? s.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/i.test(s) ? s + 'es' : s + 's');

function sampleQuery(t: ContentType | undefined, types: ContentType[]) {
  if (!t) return '{\n  _project {\n    name\n    schemaVersion\n  }\n}';
  const fields = t.fields
    .filter((f) => f.type !== 'media')
    .slice(0, 7)
    .map((f) => {
      if (f.type === 'richtext') return `    ${f.apiId} {\n      html\n      text\n    }`;
      if (f.type === 'reference') {
        const ref = types.find((x) => x.id === f.refTypeId);
        return `    ${f.apiId} {\n      id\n${ref?.display_field ? `      ${ref.display_field}\n` : ''}    }`;
      }
      return `    ${f.apiId}`;
    })
    .join('\n');
  return `query Latest${pascal(plural(t.api_id))} {\n  all${pascal(plural(t.api_id))}(limit: 5, orderBy: "-_publishedAt") {\n    id\n    _publishedAt\n${fields}\n  }\n  _all${pascal(plural(t.api_id))}Meta {\n    count\n  }\n}`;
}

export function Developers() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const tabs: [string, string][] = [
    ['overview', 'Quickstart'],
    ['graphql', 'GraphQL playground'],
    ['rest', 'REST explorer'],
    ['sdk', 'TypeScript SDK'],
    ['keys', 'API keys'],
  ];
  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      <PageHeader eyebrow="Developers" title="API & SDK" sub="Schema-first delivery: REST and GraphQL endpoints plus a generated, versioned TypeScript SDK that never drifts from your content model." />
      <div className="tabs" style={{ padding: 0, marginBottom: 20 }}>
        {tabs.map(([id, label]) => (
          <div key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setParams({ tab: id })}>{label}</div>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'graphql' && <Playground />}
      {tab === 'rest' && <RestExplorer />}
      {tab === 'sdk' && <Sdk />}
      {tab === 'keys' && <Keys />}
    </div>
  );
}

function useKeys() {
  const { project } = useProject();
  return useApi<{ keys: any[] }>(`/projects/${project.id}/keys`);
}

function Overview() {
  const { project, types } = useProject();
  const keys = useKeys();
  const sdk = useApi<{ versions: any[] }>(`/projects/${project.id}/sdk`);
  const toast = useToast();
  const origin = location.origin;
  const token = keys.data?.keys.find((k) => k.kind === 'delivery')?.token ?? '<DELIVERY_KEY>';
  const t = types[0];
  const latest = sdk.data?.versions[0];
  const endpoints = [
    ['GraphQL', `POST ${origin}/api/graphql/${project.slug}`],
    ['REST list', `GET  ${origin}/api/v1/${project.slug}/{type}`],
    ['REST item', `GET  ${origin}/api/v1/${project.slug}/{type}/{id}`],
    ['Schema', `GET  ${origin}/api/v1/${project.slug}`],
    ['SDK', `GET  ${origin}/api/v1/${project.slug}/sdk.ts`],
  ];
  const sdkSnippet = `import { createClient } from './aether-sdk';

const aether = createClient({ token: process.env.AETHER_TOKEN! });

// Fully typed — autocomplete for every field in your schema
const { items } = await aether.${t ? plural(t.api_id) : 'posts'}.list({
  limit: 10,
  order: '-_publishedAt',
  include: true, // resolve references
});

items[0].${t?.fields[0]?.apiId ?? 'title'}; // ✅ typed`;

  return (
    <div className="grid-2" style={{ alignItems: 'start' }}>
      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="label" style={{ marginBottom: 10 }}>[ Endpoints ]</div>
          {endpoints.map(([k, v]) => (
            <div key={k} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="small" style={{ width: 80, fontWeight: 600 }}>{k}</span>
              <code className="small grow ellipsis">{v}</code>
              <CopyButton text={v.replace(/^(GET|POST)\s+/, '')} onCopied={() => toast('Copied', 'success')} />
            </div>
          ))}
          <div className="small muted" style={{ marginTop: 10 }}>Authenticate with <code>Authorization: Bearer &lt;key&gt;</code>. Preview keys can add <code>?preview=true</code> (REST) or <code>preview: true</code> (GraphQL) to read drafts.</div>
        </div>
        <div className="card card-pad">
          <div className="label" style={{ marginBottom: 8 }}>[ curl ]</div>
          <pre className="code">{`curl ${origin}/api/v1/${project.slug}/${t?.api_id ?? 'post'}?limit=3 \\\n  -H "Authorization: Bearer ${token.slice(0, 14)}…"`}</pre>
        </div>
      </div>
      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div className="label">[ TypeScript SDK ]</div>
            {latest && <span className="badge badge-scheduled">v{latest.version} · rev {latest.schema_version}</span>}
          </div>
          <pre className="code">{sdkSnippet}</pre>
          {latest && (
            <a className="btn btn-primary" style={{ marginTop: 12 }} href={`/api/projects/${project.id}/sdk/${latest.id}?download=1`} onClick={(e) => { e.preventDefault(); downloadSdk(project.id, latest.id, `aether-sdk-${project.slug}-v${latest.version}.ts`); }}>
              ⤓ Download aether-sdk.ts
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

async function downloadSdk(projectId: string, versionId: string, filename: string) {
  const r = await api(`/projects/${projectId}/sdk/${versionId}`);
  const blob = new Blob([r.version.code], { type: 'text/typescript' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Playground() {
  const { project, types } = useProject();
  const [query, setQuery] = useState(() => sampleQuery(types.find((t) => t.api_id === 'post') ?? types[0], types));
  const [result, setResult] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const [sdl, setSdl] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    const started = performance.now();
    try {
      const r = await api(`/projects/${project.id}/graphql`, { body: { query } });
      setResult(JSON.stringify(r, null, 2));
    } catch (e: any) {
      setResult(JSON.stringify({ error: e.message }, null, 2));
    } finally {
      setMs(Math.round(performance.now() - started));
      setRunning(false);
    }
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="small muted">Examples:</span>
        {types.map((t) => <button key={t.id} className="btn btn-sm" onClick={() => setQuery(sampleQuery(t, types))}>{t.icon} {plural(t.name)}</button>)}
        <span className="grow" />
        <button className="btn btn-sm" onClick={async () => setSdl((await api(`/projects/${project.id}/graphql/schema`)).sdl)}>View schema (SDL)</button>
        <button className="btn btn-primary" onClick={run} disabled={running}>{running ? 'Running…' : '▶ Run query'}</button>
      </div>
      <div className="grid-2">
        <textarea
          className="gql-editor"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              run();
            }
          }}
          style={{ minHeight: 460 }}
        />
        <div style={{ position: 'relative' }}>
          {ms !== null && <span className="badge" style={{ position: 'absolute', right: 10, top: 10 }}>{ms}ms</span>}
          <pre className="code code-light" style={{ minHeight: 460, maxHeight: 600 }}>{result || '// Press ⌘↵ or “Run query”. The studio playground can read drafts with preview: true.'}</pre>
        </div>
      </div>
      {sdl && (
        <Modal title="GraphQL schema" subtitle={`Generated from schema revision ${project.schema_version}`} onClose={() => setSdl(null)} wide>
          <pre className="code" style={{ maxHeight: 520 }}>{sdl}</pre>
        </Modal>
      )}
    </div>
  );
}

function RestExplorer() {
  const { project, types } = useProject();
  const keys = useKeys();
  const [typeApi, setTypeApi] = useState(types[0]?.api_id ?? '');
  const [preview, setPreview] = useState(false);
  const [include, setInclude] = useState(true);
  const [limit, setLimit] = useState(5);
  const [order, setOrder] = useState('-_updatedAt');
  const [result, setResult] = useState('');
  const [status, setStatus] = useState<number | null>(null);
  const key = keys.data?.keys.find((k) => k.kind === (preview ? 'preview' : 'delivery'));
  const path = useMemo(() => {
    const qs = new URLSearchParams({ limit: String(limit), order });
    if (include) qs.set('include', '1');
    if (preview) qs.set('preview', 'true');
    return `/api/v1/${project.slug}/${typeApi}?${qs}`;
  }, [project.slug, typeApi, limit, order, include, preview]);

  const run = async () => {
    if (!key) return;
    const res = await fetch(path, { headers: { authorization: `Bearer ${key.token}` } });
    setStatus(res.status);
    setResult(JSON.stringify(await res.json(), null, 2));
  };

  return (
    <div>
      <div className="card card-pad row wrap" style={{ marginBottom: 12, gap: 12 }}>
        <select className="select" style={{ width: 180 }} value={typeApi} onChange={(e) => setTypeApi(e.target.value)}>
          {types.map((t) => <option key={t.id} value={t.api_id}>{t.icon} {t.api_id}</option>)}
        </select>
        <select className="select" style={{ width: 170 }} value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="-_updatedAt">Newest updated</option>
          <option value="-_publishedAt">Newest published</option>
          <option value="_createdAt">Oldest created</option>
        </select>
        <input className="input" type="number" style={{ width: 80 }} value={limit} min={1} max={100} onChange={(e) => setLimit(Number(e.target.value))} />
        <label className="checkbox small"><input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} /> Resolve references</label>
        <label className="checkbox small"><input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Include drafts (preview key)</label>
        <span className="grow" />
        <button className="btn btn-primary" onClick={run} disabled={!key}>Send request</button>
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="badge">GET</span>
        <code className="small grow ellipsis">{path}</code>
        {status !== null && <span className={`badge ${status < 300 ? 'badge-published' : 'badge-error'}`}>{status}</span>}
      </div>
      <pre className="code code-light" style={{ minHeight: 400, maxHeight: 620 }}>{result || '// Send a request to see the delivery API response.'}</pre>
    </div>
  );
}

function Sdk() {
  const { project, isAdmin } = useProject();
  const { data, reload } = useApi<{ versions: any[] }>(`/projects/${project.id}/sdk`);
  const [viewing, setViewing] = useState<any | null>(null);
  const toast = useToast();
  if (!data) return <Loading />;
  return (
    <div className="grid-2" style={{ gridTemplateColumns: '1fr 1.2fr', alignItems: 'start' }}>
      <div>
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="label">[ Release history · semantic versioning ]</div>
          {isAdmin && <button className="btn btn-sm" onClick={async () => { const r = await api(`/projects/${project.id}/sdk/regenerate`, { method: 'POST' }); toast(`SDK is at v${r.sdk.version}`, 'success'); reload(); }}>Regenerate</button>}
        </div>
        {data.versions.map((v, i) => (
          <div key={v.id} className="card" style={{ padding: 14, marginBottom: 8, cursor: 'pointer', borderColor: viewing?.id === v.id ? 'var(--blue)' : undefined }} onClick={async () => setViewing((await api(`/projects/${project.id}/sdk/${v.id}`)).version)}>
            <div className="row-between">
              <div className="row">
                <b className="mono">v{v.version}</b>
                {i === 0 && <span className="badge badge-published">latest</span>}
                <span className={`badge ${v.bump === 'major' ? 'badge-error' : v.bump === 'minor' ? 'badge-scheduled' : ''}`}>{v.bump}</span>
              </div>
              <span className="small muted" title={fmtDate(v.created_at)}>{timeAgo(v.created_at)}</span>
            </div>
            <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {v.changelog.slice(0, 6).map((c: any, j: number) => (
                <li key={j} style={{ color: c.kind === 'major' ? 'var(--red)' : undefined }}>{c.text}</li>
              ))}
              {v.changelog.length > 6 && <li className="muted">+{v.changelog.length - 6} more</li>}
            </ul>
          </div>
        ))}
      </div>
      <div style={{ position: 'sticky', top: 20 }}>
        {viewing ? (
          <>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <b className="mono">aether-sdk.ts · v{viewing.version}</b>
              <div className="row">
                <CopyButton text={viewing.code} onCopied={() => toast('Copied', 'success')} />
                <button className="btn btn-sm btn-primary" onClick={() => downloadSdk(project.id, viewing.id, `aether-sdk-${project.slug}-v${viewing.version}.ts`)}>Download</button>
              </div>
            </div>
            <pre className="code" style={{ maxHeight: '75vh' }}>{viewing.code}</pre>
          </>
        ) : (
          <div className="card card-pad muted">Select a version to inspect the generated code. Breaking schema changes (removed fields, type changes) produce a major version; additions produce a minor version.</div>
        )}
      </div>
    </div>
  );
}

function Keys() {
  const { project, isAdmin } = useProject();
  const { data, reload } = useKeys();
  const toast = useToast();
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('delivery');
  if (!data) return <Loading />;
  return (
    <div>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div className="small muted">Delivery keys read published content. Preview keys can also read drafts — keep them server-side.</div>
        {isAdmin && <button className="btn btn-primary" onClick={() => setCreating(true)}>+ New key</button>}
      </div>
      <div className="card">
        <table className="table">
          <thead><tr><th>Name</th><th>Type</th><th>Token</th><th>Last used</th><th /></tr></thead>
          <tbody>
            {data.keys.map((k) => (
              <tr key={k.id}>
                <td style={{ fontWeight: 500 }}>{k.name}</td>
                <td><span className={`badge ${k.kind === 'preview' ? 'badge-changed' : 'badge-published'}`}>{k.kind}</span></td>
                <td>
                  <code className="small">{revealed.has(k.id) ? k.token : `${k.token.slice(0, 10)}${'•'.repeat(18)}`}</code>
                </td>
                <td className="small muted">{timeAgo(k.last_used_at)}</td>
                <td style={{ textAlign: 'right' }}>
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn btn-sm btn-ghost" onClick={() => setRevealed((s) => { const n = new Set(s); n.has(k.id) ? n.delete(k.id) : n.add(k.id); return n; })}>{revealed.has(k.id) ? 'Hide' : 'Reveal'}</button>
                    <CopyButton text={k.token} onCopied={() => toast('Key copied', 'success')} />
                    {isAdmin && <button className="btn btn-sm btn-danger" onClick={async () => { if (!confirm(`Revoke "${k.name}"? Apps using it will stop working.`)) return; await api(`/projects/${project.id}/keys/${k.id}`, { method: 'DELETE' }); reload(); }}>Revoke</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {creating && (
        <Modal title="New API key" onClose={() => setCreating(false)} footer={<><button className="btn" onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={!name} onClick={async () => { await api(`/projects/${project.id}/keys`, { body: { name, kind } }); setCreating(false); setName(''); reload(); toast('Key created', 'success'); }}>Create</button></>}>
          <div className="field"><label>Name</label><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Next.js production" /></div>
          <div className="field">
            <label>Type</label>
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="delivery">Delivery — published content only</option>
              <option value="preview">Preview — published + drafts</option>
            </select>
          </div>
        </Modal>
      )}
    </div>
  );
}
