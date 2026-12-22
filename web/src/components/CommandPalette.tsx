import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type EntrySummary } from '../lib/api';
import { useProject } from '../lib/project';
import { useToast } from '../lib/toast';

export interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: string;
  run: () => void | Promise<void>;
}

/** Extra context-specific commands (e.g. "Publish this entry") registered by the current page. */
const extraCommands = new Map<string, Command[]>();
const listeners = new Set<() => void>();
export function registerCommands(key: string, cmds: Command[]) {
  extraCommands.set(key, cmds);
  listeners.forEach((l) => l());
  return () => {
    extraCommands.delete(key);
    listeners.forEach((l) => l());
  };
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { project, types, canEdit } = useProject();
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [entries, setEntries] = useState<EntrySummary[]>([]);
  const [, force] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const base = `/p/${project.id}`;

  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setTimeout(() => inputRef.current?.focus(), 10);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      api<{ entries: EntrySummary[] }>(`/projects/${project.id}/entries${query ? `?search=${encodeURIComponent(query)}` : ''}`)
        .then((r) => setEntries(r.entries.slice(0, 8)))
        .catch(() => undefined);
    }, 120);
    return () => clearTimeout(t);
  }, [query, open, project.id]);

  const commands = useMemo<Command[]>(() => {
    const go = (path: string) => () => navigate(path);
    const list: Command[] = [...[...extraCommands.values()].flat()];
    if (canEdit)
      for (const t of types)
        list.push({
          id: `new-${t.id}`,
          group: 'Create',
          label: `New ${t.name}`,
          icon: t.icon,
          run: async () => {
            const r = await api(`/projects/${project.id}/entries`, { body: { typeId: t.id } });
            navigate(`${base}/entries/${r.entry.id}`);
          },
        });
    list.push(
      { id: 'nav-dash', group: 'Navigate', label: 'Dashboard', icon: '◎', hint: 'G D', run: go(base) },
      { id: 'nav-content', group: 'Navigate', label: 'All content', icon: '☰', hint: 'G C', run: go(`${base}/content`) },
      ...types.map((t) => ({ id: `nav-t-${t.id}`, group: 'Navigate', label: `${t.name} entries`, icon: t.icon, run: go(`${base}/content/${t.id}`) })),
      { id: 'nav-schema', group: 'Navigate', label: 'Schema builder', icon: '⌗', hint: 'G S', run: go(`${base}/schema`) },
      { id: 'nav-media', group: 'Navigate', label: 'Media library', icon: '▣', run: go(`${base}/media`) },
      { id: 'nav-rel', group: 'Navigate', label: 'Releases', icon: '◷', hint: 'G R', run: go(`${base}/releases`) },
      { id: 'nav-hooks', group: 'Navigate', label: 'Webhooks', icon: '⇢', run: go(`${base}/webhooks`) },
      { id: 'nav-dev', group: 'Navigate', label: 'API & SDK', icon: '{}', hint: 'G A', run: go(`${base}/developers`) },
      { id: 'nav-gql', group: 'Navigate', label: 'GraphQL playground', icon: '◇', run: go(`${base}/developers?tab=graphql`) },
      { id: 'nav-settings', group: 'Navigate', label: 'Settings & team', icon: '⚙', run: go(`${base}/settings`) },
      { id: 'nav-projects', group: 'Navigate', label: 'Switch project', icon: '⇄', run: go('/projects') },
      {
        id: 'copy-gql',
        group: 'Developer',
        label: 'Copy GraphQL endpoint',
        icon: '⧉',
        run: async () => {
          await navigator.clipboard.writeText(`${location.origin}/api/graphql/${project.slug}`);
          toast('GraphQL endpoint copied', 'success');
        },
      },
    );
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [types, project.id, canEdit, extraCommands.size, open]);

  const results = useMemo(() => {
    const ql = query.toLowerCase();
    const cmds = commands.filter((c) => !ql || c.label.toLowerCase().includes(ql) || c.group.toLowerCase().includes(ql));
    const ent: Command[] = entries.map((e) => ({
      id: `e-${e.id}`,
      group: 'Entries',
      label: e.title,
      icon: e.type_icon,
      hint: e.type_name,
      run: () => navigate(`${base}/entries/${e.id}`),
    }));
    const ctx = cmds.filter((c) => c.group === 'This entry');
    const rest = cmds.filter((c) => c.group !== 'This entry');
    return [...ctx, ...(ql ? ent : []), ...rest, ...(ql ? [] : ent)].slice(0, 40);
  }, [commands, entries, query, base, navigate]);

  useEffect(() => setActive(0), [query]);

  if (!open) return null;

  const run = async (c: Command) => {
    onClose();
    try {
      await c.run();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  let lastGroup = '';
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette">
        <input
          ref={inputRef}
          placeholder="Search entries or type a command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && results[active]) run(results[active]);
          }}
        />
        <div className="palette-list">
          {!results.length && <div className="empty small">No matches</div>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <div key={c.id}>
                {header && <div className="palette-group label">{header}</div>}
                <div
                  className={`palette-item ${i === active ? 'active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => run(c)}
                  ref={(el) => i === active && el?.scrollIntoView({ block: 'nearest' })}
                >
                  <span style={{ width: 20, textAlign: 'center' }}>{c.icon}</span>
                  <span className="ellipsis">{c.label}</span>
                  {c.hint && <span className="hint">{c.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="row small muted" style={{ padding: '8px 14px', borderTop: '1px solid var(--line)', gap: 14 }}>
          <span><span className="kbd">↑↓</span> navigate</span>
          <span><span className="kbd">↵</span> run</span>
          <span><span className="kbd">esc</span> close</span>
        </div>
      </div>
    </div>
  );
}
