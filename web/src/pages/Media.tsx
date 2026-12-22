import { useState } from 'react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useApi, timeAgo } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { CopyButton, Empty, Loading, PageHeader } from '../components/ui';

const fmtSize = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export function Media() {
  const { project, canEdit } = useProject();
  const { data, loading, reload } = useApi<{ assets: any[] }>(`/projects/${project.id}/assets`);
  const toast = useToast();
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(0);

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      setUploading((n) => n + 1);
      const form = new FormData();
      form.append('file', file);
      try {
        await api(`/projects/${project.id}/assets`, { form });
      } catch (e: any) {
        toast(`${file.name}: ${e.message}`, 'error');
      } finally {
        setUploading((n) => n - 1);
      }
    }
    toast('Upload complete', 'success');
    reload();
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Media library" title="Assets" sub="Images and files available to every media field and through the delivery API.">
        {canEdit && (
          <label className="btn btn-primary">
            {uploading ? `Uploading ${uploading}…` : 'Upload files'}
            <input type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
          </label>
        )}
      </PageHeader>
      <div
        className="card"
        style={{ padding: 16, borderStyle: dragging ? 'dashed' : 'solid', borderColor: dragging ? 'var(--blue)' : undefined, minHeight: 300 }}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (canEdit) upload(e.dataTransfer.files); }}
      >
        {loading ? (
          <Loading />
        ) : !data?.assets.length ? (
          <Empty title="No assets yet">Drag & drop files here, or use Upload. Max 10 MB per file.</Empty>
        ) : (
          <div className="grid-4">
            {data.assets.map((a) => (
              <div key={a.id} className="card" style={{ overflow: 'hidden' }}>
                {a.mime.startsWith('image') ? (
                  <img src={a.url} alt={a.filename} style={{ width: '100%', height: 140, objectFit: 'cover', display: 'block', background: 'var(--canvas)' }} />
                ) : (
                  <div style={{ height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--canvas)' }} className="mono muted">{a.mime}</div>
                )}
                <div style={{ padding: 10 }}>
                  <div className="ellipsis" style={{ fontWeight: 500 }}>{a.filename}</div>
                  <div className="small muted">{fmtSize(a.size)} · {timeAgo(a.created_at)} · {a.created_by_name}</div>
                  <div className="row" style={{ marginTop: 8 }}>
                    <CopyButton text={location.origin + a.url} label="Copy URL" onCopied={() => toast('URL copied', 'success')} />
                    {canEdit && (
                      <button className="btn btn-sm btn-danger" onClick={async () => { if (!confirm('Delete this asset?')) return; await api(`/projects/${project.id}/assets/${a.id}`, { method: 'DELETE' }); reload(); }}>
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
