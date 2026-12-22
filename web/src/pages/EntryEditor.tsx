import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import * as Y from "yjs";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useProject } from "../lib/project";
import { useApi, useInterval, timeAgo } from "../lib/hooks";
import { useToast } from "../lib/toast";
import { Avatar, Loading, Modal, StatusBadge } from "../components/ui";
import { registerCommands } from "../components/CommandPalette";
import { useCollab } from "../editor/useCollab";
import { CollabText } from "../editor/CollabText";
import { FieldEditor } from "../editor/Fields";
import { SidePanel, useComments } from "../editor/SidePanel";

export function EntryEditor() {
  const { entryId } = useParams();
  const { project, types } = useProject();
  const { data, error, reload } = useApi<{ entry: any }>(
    `/projects/${project.id}/entries/${entryId}`,
  );
  if (error)
    return (
      <div className="page">
        <h2>Entry not found</h2>
        <p className="muted">{error}</p>
      </div>
    );
  if (!data) return <Loading />;
  const type = types.find((t) => t.id === data.entry.type_id);
  if (!type) return <Loading />;
  return (
    <Editor key={entryId} entry={data.entry} type={type} reloadEntry={reload} />
  );
}

function Editor({
  entry,
  type,
  reloadEntry,
}: {
  entry: any;
  type: any;
  reloadEntry: () => Promise<void>;
}) {
  const { project, types, canEdit, reloadTypes } = useProject();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const collab = useCollab(entry.id, type.fields, user);
  const comments = useComments(collab.doc);
  const [tab, setTab] = useState("comments");
  const [focusField, setFocusField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [releasePicker, setReleasePicker] = useState(false);
  const readOnly = !canEdit;
  const base = `/p/${project.id}`;

  useInterval(reloadEntry, 4000);

  const titleField =
    type.display_field &&
    type.fields.find(
      (f: any) =>
        f.apiId === type.display_field &&
        (f.type === "text" || f.type === "slug"),
    )
      ? type.display_field
      : null;
  const bodyFields = type.fields.filter((f: any) => f.apiId !== titleField);

  const publish = useCallback(async () => {
    setBusy(true);
    try {
      await api(`/projects/${project.id}/entries/${entry.id}/publish`, {
        method: "POST",
      });
      toast("Published — webhooks fired 🚀", "success");
      await reloadEntry();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }, [project.id, entry.id, reloadEntry, toast]);

  const unpublish = async () => {
    setBusy(true);
    try {
      await api(`/projects/${project.id}/entries/${entry.id}/unpublish`, {
        method: "POST",
      });
      toast("Unpublished", "success");
      await reloadEntry();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const snapshot = useCallback(async () => {
    await api(`/projects/${project.id}/entries/${entry.id}/versions`, {
      body: { label: "Saved snapshot" },
    });
    toast("Snapshot saved to history", "success");
  }, [project.id, entry.id, toast]);

  const runAi = async (action: "continue" | "summarize" | "seo") => {
    setAiBusy(action);
    try {
      const title = titleField
        ? collab.doc.getText(`text:${titleField}`).toString()
        : "";
      const richField = type.fields.find((f: any) => f.type === "richtext");
      const longField = type.fields.find(
        (f: any) =>
          f.type === "longtext" ||
          (f.type === "text" && f.apiId !== titleField),
      );
      const draftText = richField
        ? (collab.doc.getXmlFragment(`rich:${richField.apiId}`).toDOM?.()
            ?.textContent ?? "")
        : longField
          ? collab.doc.getText(`text:${longField.apiId}`).toString()
          : "";
      const res = await api<{
        result?: string;
        seo?: { excerpt: string; seoDescription: string };
        provider: string;
      }>(`/projects/${project.id}/ai/assist`, {
        method: "POST",
        body: { action, title, text: draftText },
      });

      if (action === "seo" && res.seo) {
        const excerptField = type.fields.find((f: any) =>
          /excerpt|summary|subtitle/i.test(f.apiId),
        );
        const seoField = type.fields.find((f: any) =>
          /seo|meta/i.test(f.apiId),
        );
        collab.doc.transact(() => {
          if (excerptField && res.seo!.excerpt) {
            const yt = collab.doc.getText(`text:${excerptField.apiId}`);
            yt.delete(0, yt.length);
            yt.insert(0, res.seo!.excerpt);
          }
          if (seoField && res.seo!.seoDescription) {
            const yt = collab.doc.getText(`text:${seoField.apiId}`);
            yt.delete(0, yt.length);
            yt.insert(0, res.seo!.seoDescription);
          }
        });
        toast(
          `AI filled SEO & excerpt (${res.provider}) — synced live ✦`,
          "success",
        );
      } else if (res.result) {
        collab.doc.transact(() => {
          if (richField) {
            const frag = collab.doc.getXmlFragment(`rich:${richField.apiId}`);
            const p = new Y.XmlElement("paragraph");
            p.insert(0, [new Y.XmlText(res.result!)]);
            frag.insert(frag.length, [p]);
          } else if (longField) {
            const yt = collab.doc.getText(`text:${longField.apiId}`);
            yt.insert(yt.length, (yt.length ? "\n\n" : "") + res.result!);
          }
        });
        toast(
          `AI ${action === "continue" ? "continued writing" : "added summary"} (${res.provider}) — synced live ✦`,
          "success",
        );
      }
    } catch (e: any) {
      toast(e.message || "AI assist failed", "error");
    } finally {
      setAiBusy(null);
    }
  };

  const sharePreview = useCallback(async () => {
    const r = await api(
      `/projects/${project.id}/entries/${entry.id}/previews`,
      { body: { hours: 48 } },
    );
    await navigator.clipboard.writeText(r.preview.url).catch(() => undefined);
    toast("Preview link copied (expires in 48h)", "success");
    setTab("preview");
  }, [project.id, entry.id, toast]);

  const duplicate = async () => {
    const r = await api(
      `/projects/${project.id}/entries/${entry.id}/duplicate`,
      { method: "POST" },
    );
    toast("Duplicated", "success");
    reloadTypes();
    navigate(`${base}/entries/${r.entry.id}`);
  };

  const remove = async () => {
    if (!confirm("Delete this entry permanently?")) return;
    await api(`/projects/${project.id}/entries/${entry.id}`, {
      method: "DELETE",
    });
    toast("Entry deleted");
    reloadTypes();
    navigate(`${base}/content/${type.id}`);
  };

  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        snapshot();
      } else if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        publish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snapshot, publish, readOnly]);

  useEffect(() => {
    if (readOnly) return;
    return registerCommands("entry", [
      {
        id: "pub",
        group: "This entry",
        label: "Publish this entry",
        icon: "🚀",
        hint: "⌘⇧↵",
        run: publish,
      },
      {
        id: "snap",
        group: "This entry",
        label: "Save snapshot",
        icon: "📌",
        hint: "⌘S",
        run: snapshot,
      },
      {
        id: "share",
        group: "This entry",
        label: "Create & copy preview link",
        icon: "🔗",
        run: sharePreview,
      },
      {
        id: "hist",
        group: "This entry",
        label: "Open version history",
        icon: "↺",
        run: () => setTab("history"),
      },
      {
        id: "cmt",
        group: "This entry",
        label: "Open comments",
        icon: "💬",
        run: () => setTab("comments"),
      },
      {
        id: "rel",
        group: "This entry",
        label: "Add to release…",
        icon: "◷",
        run: () => setReleasePicker(true),
      },
    ]);
  }, [publish, snapshot, sharePreview, readOnly]);

  useEffect(() => {
    const onAw = () =>
      queueMicrotask(() =>
        setFocusField(
          (collab.provider.awareness.getLocalState() as any)?.field ?? null,
        ),
      );
    collab.provider.awareness.on("change", onAw);
    return () => collab.provider.awareness.off("change", onAw);
  }, [collab.provider]);

  const commentCount = (apiId: string) =>
    comments.list.filter((c) => c.field === apiId && !c.resolved).length;
  const statusColor =
    collab.status === "connected"
      ? "var(--green)"
      : collab.status === "connecting"
        ? "var(--orange)"
        : "var(--red)";

  return (
    <div className="editor-layout">
      <div style={{ overflowY: "auto", height: "100vh" }}>
        <div className="editor-top row-between">
          <div className="row" style={{ minWidth: 0 }}>
            <Link
              to={`${base}/content/${type.id}`}
              className="btn btn-ghost btn-sm"
            >
              ← {type.icon} {type.name}
            </Link>
            <StatusBadge status={entry.status} />
            <span
              className="small muted row"
              title={`Realtime: ${collab.status}`}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  background: statusColor,
                  display: "inline-block",
                }}
              />
              {collab.status === "connected"
                ? collab.synced
                  ? "Live · saved"
                  : "Syncing…"
                : collab.status}
            </span>
            <span className="small muted">
              · edited {timeAgo(entry.updated_at)}
            </span>
          </div>
          <div className="row">
            <div className="avatar-stack" title="People in this entry">
              {user && <Avatar name={user.name} color={user.color} />}
              {collab.peers.map((p) => (
                <Avatar
                  key={p.clientId}
                  name={p.user.name}
                  color={p.user.color}
                />
              ))}
            </div>
            {!readOnly && (
              <>
                <button
                  className="btn btn-sm btn-ghost icon-btn"
                  title="Undo (plain fields)"
                  onClick={() => collab.undo.undo()}
                >
                  ↶
                </button>
                <button
                  className="btn btn-sm btn-ghost icon-btn"
                  title="Redo (plain fields)"
                  onClick={() => collab.undo.redo()}
                >
                  ↷
                </button>
                <button className="btn btn-sm" onClick={sharePreview}>
                  🔗 Share preview
                </button>
                <MoreMenu
                  onDuplicate={duplicate}
                  onDelete={remove}
                  onRelease={() => setReleasePicker(true)}
                  onUnpublish={entry.status !== "draft" ? unpublish : undefined}
                />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy || entry.status === "published"}
                  onClick={publish}
                  title="⌘⇧↵"
                >
                  {entry.status === "published"
                    ? "✓ Published"
                    : entry.status === "changed"
                      ? "Publish changes"
                      : "Publish"}
                </button>
              </>
            )}
            {readOnly && <span className="badge">View only</span>}
          </div>
        </div>
        <div className="editor-body">
          {!collab.synced ? (
            <Loading />
          ) : (
            <>
              {titleField && (
                <div
                  className="field-block"
                  onFocusCapture={() => collab.setFocus(titleField)}
                  onBlurCapture={() => collab.setFocus(null)}
                >
                  <CollabText
                    ytext={collab.doc.getText(`text:${titleField}`)}
                    undo={collab.undo}
                    readOnly={readOnly}
                    className="title-input"
                    placeholder={`Untitled ${type.name.toLowerCase()}`}
                  />
                  <div className="row" style={{ gap: 6, minHeight: 20 }}>
                    {collab.peers
                      .filter((p) => p.field === titleField)
                      .map((p) => (
                        <span
                          key={p.clientId}
                          className="peer-tag"
                          style={{ background: p.user.color }}
                        >
                          {p.user.name.split(" ")[0]} is editing the title
                        </span>
                      ))}
                  </div>
                </div>
              )}
              {!readOnly && (
                <div
                  className="row wrap"
                  style={{
                    gap: 8,
                    margin: "6px 0 18px",
                    padding: "10px 12px",
                    background: "var(--canvas)",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                  }}
                >
                  <span className="label label-b">✦ Claude AI</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!!aiBusy}
                    onClick={() => runAi("continue")}
                  >
                    {aiBusy === "continue" ? "Writing…" : "Continue writing"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!!aiBusy}
                    onClick={() => runAi("summarize")}
                  >
                    {aiBusy === "summarize" ? "Summarizing…" : "Add summary"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!!aiBusy}
                    onClick={() => runAi("seo")}
                  >
                    {aiBusy === "seo"
                      ? "Generating…"
                      : "Auto-fill SEO & Excerpt"}
                  </button>
                </div>
              )}
              {bodyFields.map((f: any) => (
                <FieldEditor
                  key={f.apiId}
                  field={f}
                  collab={collab}
                  readOnly={readOnly}
                  user={user ? { name: user.name, color: user.color } : null}
                  peers={collab.peers}
                  projectId={project.id}
                  types={types}
                  commentCount={commentCount(f.apiId)}
                  onComment={() => {
                    collab.setFocus(f.apiId);
                    setTab("comments");
                  }}
                  titleField={titleField ?? undefined}
                />
              ))}
              <div className="small muted" style={{ marginTop: 30 }}>
                <span className="kbd">⌘K</span> commands ·{" "}
                <span className="kbd">/</span> blocks in rich text ·{" "}
                <span className="kbd">⌘S</span> snapshot ·{" "}
                <span className="kbd">⌘⇧↵</span> publish
              </div>
            </>
          )}
        </div>
      </div>
      {user && (
        <SidePanel
          tab={tab}
          setTab={setTab}
          doc={collab.doc}
          fields={type.fields}
          user={user}
          focusField={focusField}
          readOnly={readOnly}
          projectId={project.id}
          projectSlug={project.slug}
          entry={entry}
          type={type}
          onRestored={reloadEntry}
        />
      )}
      {releasePicker && (
        <ReleasePicker
          entryId={entry.id}
          onClose={() => setReleasePicker(false)}
        />
      )}
    </div>
  );
}

function MoreMenu({
  onDuplicate,
  onDelete,
  onRelease,
  onUnpublish,
}: {
  onDuplicate: () => void;
  onDelete: () => void;
  onRelease: () => void;
  onUnpublish?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button className="btn btn-sm icon-btn" onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div
          className="card"
          style={{
            position: "absolute",
            right: 0,
            top: 34,
            width: 190,
            padding: 5,
            zIndex: 20,
            boxShadow: "var(--shadow)",
          }}
          onMouseLeave={() => setOpen(false)}
        >
          {[
            ["◷ Add to release", onRelease],
            ["⧉ Duplicate", onDuplicate],
            ...(onUnpublish ? [["⤓ Unpublish", onUnpublish] as const] : []),
            ["🗑 Delete", onDelete],
          ].map(([label, fn]) => (
            <div
              key={label as string}
              className="type-list-item small"
              onClick={() => {
                setOpen(false);
                (fn as () => void)();
              }}
            >
              {label as string}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ReleasePicker({
  entryId,
  onClose,
}: {
  entryId: string;
  onClose: () => void;
}) {
  const { project } = useProject();
  const { data } = useApi<{ releases: any[] }>(
    `/projects/${project.id}/releases`,
  );
  const toast = useToast();
  const open = (data?.releases ?? []).filter(
    (r) => r.status === "draft" || r.status === "scheduled",
  );
  const add = async (id: string) => {
    await api(`/projects/${project.id}/releases/${id}/entries`, {
      body: { entryIds: [entryId] },
    });
    toast("Added to release", "success");
    onClose();
  };
  return (
    <Modal
      title="Add to release"
      subtitle="Bundle this entry with others and publish them together, now or on a schedule."
      onClose={onClose}
    >
      {open.map((r) => (
        <div key={r.id} className="type-list-item" onClick={() => add(r.id)}>
          <span className="grow">{r.name}</span>
          <StatusBadge status={r.status} />
          <span className="small muted">{r.entry_count} entries</span>
        </div>
      ))}
      {!open.length && (
        <div className="muted small">
          No open releases. Create one from the Releases page.
        </div>
      )}
    </Modal>
  );
}
