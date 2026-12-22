import { useEffect, useState } from 'react';
import { api, type ContentType, type EntrySummary, type Field } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Modal, FIELD_TYPE_META, StatusBadge } from '../components/ui';
import { CollabText } from './CollabText';
import { RichText } from './RichText';
import { LOCAL, useYValue, type Collab, type Peer } from './useCollab';

interface FieldProps {
  field: Field;
  collab: Collab;
  readOnly: boolean;
  user: { name: string; color: string } | null;
  peers: Peer[];
  projectId: string;
  types: ContentType[];
  commentCount: number;
  onComment: () => void;
  titleField?: string;
}

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

export function FieldEditor(props: FieldProps) {
  const { field, collab, readOnly, peers, commentCount, onComment } = props;
  const focus = () => collab.setFocus(field.apiId);
  const blur = () => collab.setFocus(null);
  const here = peers.filter((p) => p.field === field.apiId);
  const meta = FIELD_TYPE_META[field.type];

  return (
    <div
      className={`field-block ${here.length ? 'focused-by-other' : ''}`}
      style={here.length ? ({ '--peer-color': here[0].user.color } as React.CSSProperties) : undefined}
      onFocusCapture={focus}
      onBlurCapture={blur}
    >
      <div className="field-label">
        <span className="name">{field.name}</span>
        {field.required && <span style={{ color: 'var(--red)' }}>*</span>}
        <span className="type">{meta?.label}</span>
        {here.map((p) => (
          <span key={p.clientId} className="peer-tag" style={{ background: p.user.color }}>
            {p.user.name.split(' ')[0]} is editing
          </span>
        ))}
        <span className="grow" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onComment} title="Comment on this field">
          💬 {commentCount > 0 ? commentCount : ''}
        </button>
      </div>
      <FieldInput {...props} onFocus={focus} onBlur={blur} />
      {field.helpText && <div className="small muted" style={{ marginTop: 5 }}>{field.helpText}</div>}
    </div>
  );
}

function FieldInput({ field, collab, readOnly, user, projectId, types, titleField, onFocus, onBlur }: FieldProps & { onFocus: () => void; onBlur: () => void }) {
  const { doc, undo } = collab;
  switch (field.type) {
    case 'text':
      return <CollabText ytext={doc.getText(`text:${field.apiId}`)} undo={undo} readOnly={readOnly} onFocus={onFocus} onBlur={onBlur} />;
    case 'longtext':
      return <CollabText ytext={doc.getText(`text:${field.apiId}`)} undo={undo} readOnly={readOnly} multiline onFocus={onFocus} onBlur={onBlur} />;
    case 'slug':
      return (
        <div className="row">
          <span className="chip" style={{ height: 36 }}>/</span>
          <div className="grow">
            <CollabText ytext={doc.getText(`text:${field.apiId}`)} undo={undo} readOnly={readOnly} placeholder="url-friendly-slug" onFocus={onFocus} onBlur={onBlur} />
          </div>
          {!readOnly && titleField && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                const t = doc.getText(`text:${field.apiId}`);
                const next = slugify(doc.getText(`text:${titleField}`).toString());
                doc.transact(() => {
                  t.delete(0, t.length);
                  t.insert(0, next);
                }, LOCAL);
              }}
            >
              Generate from title
            </button>
          )}
        </div>
      );
    case 'richtext':
      return <RichText fragment={doc.getXmlFragment(`rich:${field.apiId}`)} provider={collab.provider} user={user} readOnly={readOnly} onFocus={onFocus} onBlur={onBlur} />;
    case 'number':
      return <NumberField collab={collab} field={field} readOnly={readOnly} />;
    case 'boolean':
      return <BooleanField collab={collab} field={field} readOnly={readOnly} />;
    case 'date':
      return <DateField collab={collab} field={field} readOnly={readOnly} />;
    case 'select':
      return <SelectField collab={collab} field={field} readOnly={readOnly} />;
    case 'reference':
      return <ReferenceField collab={collab} field={field} readOnly={readOnly} projectId={projectId} types={types} />;
    case 'media':
      return <MediaField collab={collab} field={field} readOnly={readOnly} projectId={projectId} />;
    default:
      return null;
  }
}

type Simple = { collab: Collab; field: Field; readOnly: boolean };

function NumberField({ collab, field, readOnly }: Simple) {
  const [value, set] = useYValue<number>(collab.doc, field.apiId);
  const [draft, setDraft] = useState(value?.toString() ?? '');
  useEffect(() => setDraft(value?.toString() ?? ''), [value]);
  return (
    <input
      className="input"
      type="number"
      style={{ maxWidth: 220 }}
      value={draft}
      readOnly={readOnly}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = e.target.value === '' ? null : Number(e.target.value);
        if (n === null || !Number.isNaN(n)) set(n);
      }}
    />
  );
}

function BooleanField({ collab, field, readOnly }: Simple) {
  const [value, set] = useYValue<boolean>(collab.doc, field.apiId);
  return (
    <label className="checkbox">
      <input type="checkbox" checked={!!value} disabled={readOnly} onChange={(e) => set(e.target.checked)} />
      <span>{value ? 'Yes' : 'No'}</span>
    </label>
  );
}

function DateField({ collab, field, readOnly }: Simple) {
  const [value, set] = useYValue<string>(collab.doc, field.apiId);
  return <input className="input" type="date" style={{ maxWidth: 220 }} value={value ?? ''} readOnly={readOnly} onChange={(e) => set(e.target.value || null)} />;
}

function SelectField({ collab, field, readOnly }: Simple) {
  const [value, set] = useYValue<string>(collab.doc, field.apiId);
  return (
    <div className="row wrap">
      {(field.options ?? []).map((o) => (
        <button key={o} type="button" disabled={readOnly} className={`btn btn-sm ${value === o ? 'btn-primary' : ''}`} onClick={() => set(value === o ? null : o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function ReferenceField({ collab, field, readOnly, projectId, types }: Simple & { projectId: string; types: ContentType[] }) {
  const [value, set] = useYValue<string | string[]>(collab.doc, field.apiId);
  const refType = types.find((t) => t.id === field.refTypeId);
  const { data } = useApi<{ entries: EntrySummary[] }>(field.refTypeId ? `/projects/${projectId}/entries?typeId=${field.refTypeId}` : null);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const ids = ([] as string[]).concat(value ?? []);
  const byId = new Map((data?.entries ?? []).map((e) => [e.id, e]));

  const add = (id: string) => {
    if (field.multiple) set(ids.includes(id) ? ids : [...ids, id]);
    else set(id);
    if (!field.multiple) setPicking(false);
  };
  const remove = (id: string) => (field.multiple ? set(ids.filter((x) => x !== id)) : set(null));

  return (
    <div>
      <div className="col" style={{ gap: 6 }}>
        {ids.map((id) => {
          const e = byId.get(id);
          return (
            <div key={id} className="row card" style={{ padding: '8px 12px' }}>
              <span>{refType?.icon}</span>
              <span className="grow ellipsis" style={{ fontWeight: 500 }}>{e?.title ?? 'Missing entry'}</span>
              {e && <StatusBadge status={e.status} />}
              {!readOnly && <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(id)}>✕</button>}
            </div>
          );
        })}
      </div>
      {!readOnly && (field.multiple || !ids.length) && (
        <button type="button" className="btn btn-sm" style={{ marginTop: ids.length ? 8 : 0 }} onClick={() => setPicking(true)}>
          + Link {refType?.name ?? 'entry'}
        </button>
      )}
      {picking && (
        <Modal title={`Link ${refType?.name ?? 'entry'}`} onClose={() => setPicking(false)} footer={<button className="btn" onClick={() => setPicking(false)}>Done</button>}>
          <input className="input" placeholder="Search…" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 10 }} />
          <div className="col" style={{ gap: 4 }}>
            {(data?.entries ?? [])
              .filter((e) => e.title.toLowerCase().includes(search.toLowerCase()))
              .map((e) => (
                <div key={e.id} className="type-list-item" onClick={() => add(e.id)}>
                  <span className="grow">{e.title}</span>
                  <StatusBadge status={e.status} />
                  {ids.includes(e.id) && <span style={{ color: 'var(--blue)' }}>✓</span>}
                </div>
              ))}
            {!data?.entries.length && <div className="muted small">No {refType?.name ?? ''} entries exist yet.</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}

interface AssetValue {
  url: string;
  filename?: string;
  mime?: string;
}

function MediaField({ collab, field, readOnly, projectId }: Simple & { projectId: string }) {
  const [value, set] = useYValue<AssetValue>(collab.doc, field.apiId);
  const [picking, setPicking] = useState(false);
  return (
    <div>
      {value?.url ? (
        <div className="row card" style={{ padding: 10, alignItems: 'center' }}>
          {(value.mime ?? '').startsWith('image') || /\.(png|jpe?g|gif|webp|svg)$/i.test(value.url) ? (
            <img src={value.url} alt="" style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 6, background: 'var(--canvas)' }} />
          ) : (
            <span className="field-type-icon">▣</span>
          )}
          <div className="grow">
            <div className="ellipsis" style={{ fontWeight: 500 }}>{value.filename ?? value.url}</div>
            <a className="small" href={value.url} target="_blank" rel="noreferrer">Open</a>
          </div>
          {!readOnly && (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setPicking(true)}>Replace</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => set(null)}>✕</button>
            </>
          )}
        </div>
      ) : (
        !readOnly && <button type="button" className="btn btn-sm" onClick={() => setPicking(true)}>+ Choose media</button>
      )}
      {readOnly && !value?.url && <span className="muted small">No media</span>}
      {picking && <MediaPicker projectId={projectId} onClose={() => setPicking(false)} onPick={(a) => { set(a); setPicking(false); }} />}
    </div>
  );
}

export function MediaPicker({ projectId, onClose, onPick }: { projectId: string; onClose: () => void; onPick: (a: AssetValue) => void }) {
  const { data, reload } = useApi<{ assets: any[] }>(`/projects/${projectId}/assets`);
  const [url, setUrl] = useState('');
  const toast = useToast();
  const upload = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    try {
      const r = await api(`/projects/${projectId}/assets`, { form });
      await reload();
      onPick({ url: r.asset.url, filename: r.asset.filename, mime: r.asset.mime });
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <Modal title="Choose media" onClose={onClose} wide>
      <div className="row" style={{ marginBottom: 14 }}>
        <label className="btn btn-primary">
          Upload file
          <input type="file" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        <span className="muted small">or</span>
        <input className="input grow" placeholder="Paste an image URL" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn" disabled={!url} onClick={() => onPick({ url, filename: url.split('/').pop() })}>Use URL</button>
      </div>
      <div className="grid-4" style={{ gap: 10 }}>
        {data?.assets.map((a) => (
          <div key={a.id} className="card" style={{ cursor: 'pointer', overflow: 'hidden' }} onClick={() => onPick({ url: a.url, filename: a.filename, mime: a.mime })}>
            {a.mime.startsWith('image') ? (
              <img src={a.url} alt="" style={{ width: '100%', height: 90, objectFit: 'cover', display: 'block' }} />
            ) : (
              <div style={{ height: 90, display: 'flex', alignItems: 'center', justifyContent: 'center' }} className="muted">{a.mime}</div>
            )}
            <div className="small ellipsis" style={{ padding: 6 }}>{a.filename}</div>
          </div>
        ))}
      </div>
      {!data?.assets.length && <div className="muted small">No uploads yet.</div>}
    </Modal>
  );
}
