import { useEffect, type ReactNode } from 'react';

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { width: 'min(760px, 94vw)' } : undefined}>
        <div className="modal-head">
          <h2>{title}</h2>
          {subtitle && <div className="muted small" style={{ marginTop: 4 }}>{subtitle}</div>}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const label: Record<string, string> = { changed: 'Changed', published: 'Published', draft: 'Draft', scheduled: 'Scheduled', failed: 'Failed', publishing: 'Publishing' };
  return <span className={`badge badge-dot badge-${status}`}>{label[status] ?? status}</span>;
}

export function Avatar({ name, color, size = 26 }: { name: string; color: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="avatar" title={name} style={{ background: color, width: size, height: size, fontSize: size * 0.42 }}>
      {initials}
    </span>
  );
}

export function Spinner() {
  return <div className="spinner" />;
}

export function Loading() {
  return (
    <div className="center-fill">
      <Spinner />
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <div style={{ marginBottom: 16 }}>{children}</div>}
      {action}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children, sub }: { eyebrow: string; title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <div className="label">[ {eyebrow} ]</div>
        <h1 style={{ marginTop: 6 }}>{title}</h1>
        {sub && <div className="muted" style={{ marginTop: 6, maxWidth: 640 }}>{sub}</div>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', onCopied }: { text: string; label?: string; onCopied?: () => void }) {
  return (
    <button
      className="btn btn-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => undefined);
        onCopied?.();
      }}
    >
      {label}
    </button>
  );
}

export const FIELD_TYPE_META: Record<string, { label: string; icon: string; desc: string }> = {
  text: { label: 'Short text', icon: 'Aa', desc: 'Titles, names, headings' },
  longtext: { label: 'Long text', icon: '¶', desc: 'Plain paragraphs, excerpts' },
  richtext: { label: 'Rich text', icon: 'B/', desc: 'Formatted, collaborative body copy' },
  slug: { label: 'Slug', icon: '/s', desc: 'URL-safe identifier' },
  number: { label: 'Number', icon: '#', desc: 'Integers and decimals' },
  boolean: { label: 'Boolean', icon: '◐', desc: 'On / off toggle' },
  date: { label: 'Date', icon: '◷', desc: 'Calendar date' },
  select: { label: 'Select', icon: '≡', desc: 'Pick one from a list' },
  reference: { label: 'Reference', icon: '↗', desc: 'Link to other entries' },
  media: { label: 'Media', icon: '▣', desc: 'Images and files' },
};
