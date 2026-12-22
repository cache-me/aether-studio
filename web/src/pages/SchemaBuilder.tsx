import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, type ContentType, type Field, type FieldType } from "../lib/api";
import { useProject } from "../lib/project";
import { useToast } from "../lib/toast";
import { Empty, FIELD_TYPE_META, Modal, PageHeader } from "../components/ui";

const camel = (s: string) => {
  const parts = s
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "";
  const out = parts
    .map((p, i) =>
      i === 0
        ? p[0].toLowerCase() + p.slice(1)
        : p[0].toUpperCase() + p.slice(1),
    )
    .join("");
  return /^[0-9]/.test(out) ? `f${out}` : out;
};
const ICONS = [
  "📄",
  "📰",
  "✍️",
  "🏷️",
  "🚀",
  "💬",
  "📣",
  "📚",
  "🛍️",
  "🎬",
  "📅",
  "🧩",
  "⭐",
  "🗂️",
];

interface Draft {
  name: string;
  apiId: string;
  description: string;
  icon: string;
  fields: Field[];
  displayField: string | null;
}

const toDraft = (t: ContentType): Draft => ({
  name: t.name,
  apiId: t.api_id,
  description: t.description,
  icon: t.icon,
  fields: t.fields,
  displayField: t.display_field,
});

export function SchemaBuilder() {
  const { typeId } = useParams();
  const { project, types, reloadTypes, reloadProject, isAdmin } = useProject();
  const navigate = useNavigate();
  const toast = useToast();
  const base = `/p/${project.id}/schema`;
  const current =
    types.find((t) => t.id === typeId) ?? (typeId ? undefined : types[0]);
  const [draft, setDraft] = useState<Draft | null>(
    current ? toDraft(current) : null,
  );
  const [creating, setCreating] = useState(false);
  const [aiModal, setAiModal] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [fieldModal, setFieldModal] = useState<{
    index: number | null;
    field?: Field;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(
    () => setDraft(current ? toDraft(current) : null),
    [current?.id, current],
  );

  const dirty =
    current &&
    draft &&
    JSON.stringify(toDraft(current)) !== JSON.stringify(draft);
  const removed =
    current && draft
      ? current.fields.filter(
          (f) => !draft.fields.some((d) => d.apiId === f.apiId),
        )
      : [];

  const save = async () => {
    if (!current || !draft) return;
    if (
      removed.length &&
      !confirm(
        `Removing ${removed.map((f) => f.name).join(", ")} is a breaking change (major SDK version). Continue?`,
      )
    )
      return;
    setSaving(true);
    try {
      const r = await api(`/projects/${project.id}/types/${current.id}`, {
        method: "PUT",
        body: draft,
      });
      await Promise.all([reloadTypes(), reloadProject()]);
      toast(
        r.sdk
          ? `Saved · SDK v${r.sdk.version} generated (${r.sdk.bump})`
          : "Saved",
        "success",
      );
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const deleteType = async () => {
    if (
      !current ||
      !confirm(
        `Delete "${current.name}" and all ${current.entry_count ?? 0} of its entries? This cannot be undone.`,
      )
    )
      return;
    await api(`/projects/${project.id}/types/${current.id}`, {
      method: "DELETE",
    });
    await reloadTypes();
    toast("Content type deleted");
    navigate(base);
  };

  const move = (i: number, d: number) => {
    if (!draft) return;
    const fields = [...draft.fields];
    const j = i + d;
    if (j < 0 || j >= fields.length) return;
    [fields[i], fields[j]] = [fields[j], fields[i]];
    setDraft({ ...draft, fields });
  };

  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <PageHeader
        eyebrow="Schema builder"
        title="Content model"
        sub="Define content types visually. Every saved change regenerates the GraphQL schema and a versioned TypeScript SDK."
      >
        {isAdmin && (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => setAiModal(true)}>
              ✦ AI Schema Architect
            </button>
            <button
              className="btn btn-primary"
              onClick={() => setCreating(true)}
            >
              + New content type
            </button>
          </div>
        )}
      </PageHeader>
      <div
        style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 24 }}
      >
        <div className="col" style={{ gap: 2 }}>
          <div className="label" style={{ padding: "0 12px 6px" }}>
            {types.length} types · schema rev {project.schema_version}
          </div>
          {types.map((t) => (
            <div
              key={t.id}
              className={`type-list-item ${current?.id === t.id ? "active" : ""}`}
              onClick={() => navigate(`${base}/${t.id}`)}
            >
              <span>{t.icon}</span>
              <div className="grow">
                <div style={{ fontWeight: 500 }}>{t.name}</div>
                <div className="mono muted" style={{ fontSize: 10.5 }}>
                  {t.api_id} · {t.fields.length} fields
                </div>
              </div>
            </div>
          ))}
        </div>

        {!current || !draft ? (
          <div className="card">
            <Empty
              title="No content types yet"
              action={
                isAdmin && (
                  <button
                    className="btn btn-primary"
                    onClick={() => setCreating(true)}
                  >
                    Create your first type
                  </button>
                )
              }
            >
              Content types describe the shape of your content — like Post,
              Author or Landing page.
            </Empty>
          </div>
        ) : (
          <div>
            <div className="card card-pad" style={{ marginBottom: 16 }}>
              <div
                className="row"
                style={{ alignItems: "flex-start", gap: 16 }}
              >
                <select
                  className="select"
                  style={{ width: 64, fontSize: 18 }}
                  value={draft.icon}
                  disabled={!isAdmin}
                  onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
                >
                  {[...new Set([draft.icon, ...ICONS])].map((i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
                <div className="grow grid-2" style={{ gap: 12 }}>
                  <div className="field" style={{ margin: 0 }}>
                    <label>Name</label>
                    <input
                      className="input"
                      value={draft.name}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setDraft({ ...draft, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="field" style={{ margin: 0 }}>
                    <label>API ID</label>
                    <input
                      className="input mono"
                      value={draft.apiId}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setDraft({ ...draft, apiId: e.target.value })
                      }
                    />
                  </div>
                  <div
                    className="field"
                    style={{ margin: 0, gridColumn: "span 2" }}
                  >
                    <label>Description</label>
                    <input
                      className="input"
                      value={draft.description}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setDraft({ ...draft, description: e.target.value })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="row-between" style={{ marginBottom: 10 }}>
              <div className="label">[ Fields · {draft.fields.length} ]</div>
              <div className="row">
                <span className="small muted">Title field</span>
                <select
                  className="select"
                  style={{ width: 180, height: 30 }}
                  value={draft.displayField ?? ""}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setDraft({ ...draft, displayField: e.target.value || null })
                  }
                >
                  {draft.fields
                    .filter((f) =>
                      ["text", "slug", "longtext"].includes(f.type),
                    )
                    .map((f) => (
                      <option key={f.apiId} value={f.apiId}>
                        {f.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {draft.fields.map((f, i) => {
              const ref = f.refTypeId
                ? types.find((t) => t.id === f.refTypeId)
                : undefined;
              return (
                <div key={f.id} className="field-row">
                  <div className="field-type-icon">
                    {FIELD_TYPE_META[f.type]?.icon}
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 600 }}>
                      {f.name}{" "}
                      {f.required && (
                        <span style={{ color: "var(--red)" }}>*</span>
                      )}
                      {draft.displayField === f.apiId && (
                        <span className="badge" style={{ marginLeft: 8 }}>
                          Title
                        </span>
                      )}
                    </div>
                    <div className="small muted">
                      <span className="mono">{f.apiId}</span> ·{" "}
                      {FIELD_TYPE_META[f.type]?.label}
                      {ref && ` → ${ref.name}${f.multiple ? " (many)" : ""}`}
                      {f.options?.length ? ` · ${f.options.join(", ")}` : ""}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="row" style={{ gap: 2 }}>
                      <button
                        className="btn btn-ghost btn-sm icon-btn"
                        onClick={() => move(i, -1)}
                        disabled={i === 0}
                      >
                        ↑
                      </button>
                      <button
                        className="btn btn-ghost btn-sm icon-btn"
                        onClick={() => move(i, 1)}
                        disabled={i === draft.fields.length - 1}
                      >
                        ↓
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => setFieldModal({ index: i, field: f })}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            fields: draft.fields.filter((_, j) => j !== i),
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {isAdmin && (
              <button
                className="btn"
                style={{
                  width: "100%",
                  borderStyle: "dashed",
                  height: 44,
                  marginTop: 4,
                }}
                onClick={() => setFieldModal({ index: null })}
              >
                + Add field
              </button>
            )}

            {isAdmin && (
              <div
                className="row-between"
                style={{ marginTop: 22, position: "sticky", bottom: 16 }}
              >
                <button className="btn btn-danger" onClick={deleteType}>
                  Delete type
                </button>
                <div
                  className="row card"
                  style={{
                    padding: 8,
                    boxShadow: dirty ? "var(--shadow)" : undefined,
                  }}
                >
                  {dirty && (
                    <span
                      className="small"
                      style={{
                        color: removed.length ? "var(--red)" : "var(--orange)",
                        padding: "0 6px",
                      }}
                    >
                      {removed.length ? "⚠ Breaking change" : "Unsaved changes"}
                    </span>
                  )}
                  <button
                    className="btn"
                    disabled={!dirty}
                    onClick={() => setDraft(toDraft(current))}
                  >
                    Discard
                  </button>
                  <button
                    className="btn btn-primary"
                    disabled={!dirty || saving}
                    onClick={save}
                  >
                    {saving ? "Saving…" : "Save & regenerate SDK"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {creating && (
        <NewTypeModal
          onClose={() => setCreating(false)}
          onCreated={async (id) => {
            await Promise.all([reloadTypes(), reloadProject()]);
            setCreating(false);
            navigate(`${base}/${id}`);
          }}
        />
      )}
      {aiModal && (
        <Modal title="✦ AI Schema Architect" onClose={() => setAiModal(false)}>
          <p className="small muted" style={{ marginTop: 0 }}>
            Describe the content type you want in plain English. Claude will
            generate the model, fields, and API IDs automatically.
          </p>
          <div className="field">
            <label>Describe your content type</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="e.g. Create a Case Study content type with title, summary, hero image, body story, launch date, and featured flag"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
            />
          </div>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <button className="btn" onClick={() => setAiModal(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={aiBusy || aiPrompt.trim().length < 4}
              onClick={async () => {
                setAiBusy(true);
                try {
                  const gen = await api<{ schema: any; provider: string }>(
                    `/projects/${project.id}/ai/schema`,
                    {
                      method: "POST",
                      body: { prompt: aiPrompt.trim() },
                    },
                  );
                  const created = await api<{ type: { id: string } }>(
                    `/projects/${project.id}/types`,
                    {
                      method: "POST",
                      body: {
                        name: gen.schema.name,
                        apiId: gen.schema.api_id,
                        icon: gen.schema.icon,
                        description: gen.schema.description,
                        displayField: gen.schema.display_field,
                        fields: gen.schema.fields,
                      },
                    },
                  );
                  await Promise.all([reloadTypes(), reloadProject()]);
                  toast(
                    `Created "${gen.schema.name}" (${gen.schema.fields.length} fields via ${gen.provider}) ✦`,
                    "success",
                  );
                  setAiPrompt("");
                  setAiModal(false);
                  navigate(`${base}/${created.type.id}`);
                } catch (e: any) {
                  toast(e.message || "Schema generation failed", "error");
                } finally {
                  setAiBusy(false);
                }
              }}
            >
              {aiBusy ? "Generating…" : "Generate & Create ✦"}
            </button>
          </div>
        </Modal>
      )}
      {fieldModal && draft && (
        <FieldModal
          initial={fieldModal.field}
          types={types}
          existing={draft.fields
            .filter((_, i) => i !== fieldModal.index)
            .map((f) => f.apiId)}
          onClose={() => setFieldModal(null)}
          onSave={(f) => {
            const fields = [...draft.fields];
            if (fieldModal.index === null) fields.push(f);
            else fields[fieldModal.index] = f;
            setDraft({
              ...draft,
              fields,
              displayField:
                draft.displayField ?? (f.type === "text" ? f.apiId : null),
            });
            setFieldModal(null);
          }}
        />
      )}
    </div>
  );
}

function NewTypeModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { project } = useProject();
  const toast = useToast();
  const [name, setName] = useState("");
  const [apiId, setApiId] = useState("");
  const [touched, setTouched] = useState(false);
  const [icon, setIcon] = useState("📄");
  const [description, setDescription] = useState("");
  const create = async () => {
    try {
      const r = await api(`/projects/${project.id}/types`, {
        body: {
          name,
          apiId,
          icon,
          description,
          fields: [
            {
              id: crypto.randomUUID(),
              name: "Title",
              apiId: "title",
              type: "text",
              required: true,
            },
          ],
          displayField: "title",
        },
      });
      toast(`Created ${name}`, "success");
      onCreated(r.type.id);
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  return (
    <Modal
      title="New content type"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!name || !apiId}
            onClick={create}
          >
            Create
          </button>
        </>
      }
    >
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ width: 80 }}>
          <label>Icon</label>
          <select
            className="select"
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
          >
            {ICONS.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </div>
        <div className="field grow">
          <label>Name</label>
          <input
            className="input"
            autoFocus
            value={name}
            placeholder="e.g. Product"
            onChange={(e) => {
              setName(e.target.value);
              if (!touched) setApiId(camel(e.target.value));
            }}
          />
        </div>
      </div>
      <div className="field">
        <label>API ID</label>
        <input
          className="input mono"
          value={apiId}
          onChange={(e) => {
            setTouched(true);
            setApiId(e.target.value);
          }}
        />
        <span className="hint">
          Used in REST URLs and GraphQL (e.g.{" "}
          <code>
            all{apiId ? apiId[0].toUpperCase() + apiId.slice(1) : "Product"}s
          </code>
          ).
        </span>
      </div>
      <div className="field">
        <label>Description</label>
        <input
          className="input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </Modal>
  );
}

function FieldModal({
  initial,
  types,
  existing,
  onClose,
  onSave,
}: {
  initial?: Field;
  types: ContentType[];
  existing: string[];
  onClose: () => void;
  onSave: (f: Field) => void;
}) {
  const [type, setType] = useState<FieldType | null>(initial?.type ?? null);
  const [f, setF] = useState<Field>(
    initial ?? {
      id: crypto.randomUUID(),
      name: "",
      apiId: "",
      type: "text",
      required: false,
      helpText: "",
    },
  );
  const [touched, setTouched] = useState(!!initial);
  const [optionsText, setOptionsText] = useState(
    (initial?.options ?? []).join(", "),
  );

  if (!type) {
    return (
      <Modal
        title="Add a field"
        subtitle="Pick a field type"
        onClose={onClose}
        wide
      >
        <div
          className="type-picker"
          style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
        >
          {Object.entries(FIELD_TYPE_META).map(([k, m]) => (
            <button
              key={k}
              className="type-option"
              onClick={() => {
                setType(k as FieldType);
                setF({ ...f, type: k as FieldType });
              }}
            >
              <span className="field-type-icon">{m.icon}</span>
              <div>
                <div style={{ fontWeight: 600 }}>{m.label}</div>
                <div className="small muted">{m.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </Modal>
    );
  }

  const conflict = existing.includes(f.apiId);
  const valid =
    f.name &&
    /^[a-zA-Z][a-zA-Z0-9]*$/.test(f.apiId) &&
    !conflict &&
    (type !== "reference" || f.refTypeId) &&
    (type !== "select" || optionsText.trim());
  return (
    <Modal
      title={
        initial
          ? `Edit ${initial.name}`
          : `New ${FIELD_TYPE_META[type].label} field`
      }
      onClose={onClose}
      footer={
        <>
          {!initial && (
            <button className="btn" onClick={() => setType(null)}>
              ← Change type
            </button>
          )}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!valid}
            onClick={() =>
              onSave({
                ...f,
                type,
                options:
                  type === "select"
                    ? optionsText
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : undefined,
                refTypeId: type === "reference" ? f.refTypeId : undefined,
                multiple: type === "reference" ? !!f.multiple : undefined,
              })
            }
          >
            {initial ? "Update field" : "Add field"}
          </button>
        </>
      }
    >
      <div className="grid-2" style={{ gap: 12 }}>
        <div className="field">
          <label>Name</label>
          <input
            className="input"
            autoFocus
            value={f.name}
            onChange={(e) =>
              setF({
                ...f,
                name: e.target.value,
                apiId: touched ? f.apiId : camel(e.target.value),
              })
            }
          />
        </div>
        <div className="field">
          <label>API ID</label>
          <input
            className="input mono"
            value={f.apiId}
            onChange={(e) => {
              setTouched(true);
              setF({ ...f, apiId: e.target.value });
            }}
          />
          {conflict && (
            <span className="hint" style={{ color: "var(--red)" }}>
              Already used by another field
            </span>
          )}
        </div>
      </div>
      {type === "reference" && (
        <div className="grid-2" style={{ gap: 12 }}>
          <div className="field">
            <label>Links to</label>
            <select
              className="select"
              value={f.refTypeId ?? ""}
              onChange={(e) =>
                setF({ ...f, refTypeId: e.target.value || undefined })
              }
            >
              <option value="">Choose a content type…</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.icon} {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Cardinality</label>
            <select
              className="select"
              value={f.multiple ? "many" : "one"}
              onChange={(e) =>
                setF({ ...f, multiple: e.target.value === "many" })
              }
            >
              <option value="one">One entry</option>
              <option value="many">Many entries</option>
            </select>
          </div>
        </div>
      )}
      {type === "select" && (
        <div className="field">
          <label>Options</label>
          <input
            className="input"
            value={optionsText}
            placeholder="draft, review, final"
            onChange={(e) => setOptionsText(e.target.value)}
          />
          <span className="hint">
            Comma-separated. Becomes a string-literal union type in the SDK.
          </span>
        </div>
      )}
      <div className="field">
        <label>Help text</label>
        <input
          className="input"
          value={f.helpText ?? ""}
          onChange={(e) => setF({ ...f, helpText: e.target.value })}
          placeholder="Shown to editors under the field"
        />
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={f.required}
          onChange={(e) => setF({ ...f, required: e.target.checked })}
        />
        Required — must be filled before publishing
      </label>
    </Modal>
  );
}
