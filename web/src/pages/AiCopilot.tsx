import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useProject } from "../lib/project";
import { useApi } from "../lib/hooks";
import { useToast } from "../lib/toast";
import { CopyButton, PageHeader } from "../components/ui";

interface Citation {
  entryId: string;
  typeId: string;
  typeName: string;
  title: string;
  status: string;
  snippet: string;
  score: number;
}

interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
  provider?: string;
  model?: string;
}

const SUGGESTIONS = [
  "What have we written about keyboard-first editing and collaboration?",
  "Summarize the main themes across our published posts.",
  "How does our content model structure authors and categories?",
  "Suggest 3 new article ideas based on our existing content.",
];

export function AiCopilot() {
  const { project } = useProject();
  const toast = useToast();
  const status = useApi<{
    configured: boolean;
    provider: string;
    model: string;
    indexedEntries: number;
    totalChunks: number;
  }>(`/projects/${project.id}/ai/status`);
  const [question, setQuestion] = useState("");
  const [publishedOnly, setPublishedOnly] = useState(false);
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);

  async function ask(qText?: string) {
    const q = (qText ?? question).trim();
    if (!q || asking) return;
    setQuestion("");
    setMessages((m) => [...m, { role: "user", text: q }]);
    setAsking(true);
    try {
      const res = await api<{
        answer: string;
        citations: Citation[];
        provider: string;
        model: string;
      }>(`/projects/${project.id}/ai/ask`, {
        method: "POST",
        body: { question: q, publishedOnly },
      });
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: res.answer,
          citations: res.citations,
          provider: res.provider,
          model: res.model,
        },
      ]);
    } catch (e: any) {
      toast(e.message || "AI request failed", "error");
    } finally {
      setAsking(false);
    }
  }

  const curlSnippet = `curl -X POST "${window.location.origin}/api/v1/${project.slug}/ask" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer <DELIVERY_API_KEY>" \\
  -d '{"question": "What is Aether Journal about?"}'`;

  return (
    <div>
      <PageHeader
        eyebrow="AI · Claude + Project RAG"
        title="AI Knowledge Copilot"
        sub="Ask questions across all entries in your project with grounded citations, or expose this RAG engine via the Public Ask API."
      >
        {status.data && (
          <div className="row" style={{ gap: 8 }}>
            <span
              className={`badge ${status.data.configured ? "badge-published" : "badge-scheduled"}`}
            >
              {status.data.configured
                ? `Claude (${status.data.model})`
                : "Local RAG Fallback"}
            </span>
            <span className="badge badge-draft">
              {status.data.indexedEntries} entries · {status.data.totalChunks}{" "}
              chunks indexed
            </span>
          </div>
        )}
      </PageHeader>

      <div
        className="grid-2"
        style={{ gridTemplateColumns: "2fr 1fr", gap: 20, alignItems: "start" }}
      >
        <div
          className="card card-pad"
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
        >
          <div className="row-between wrap" style={{ gap: 8 }}>
            <div className="label label-b">RAG Knowledge Chat</div>
            <label
              className="row small muted"
              style={{ cursor: "pointer", gap: 6 }}
            >
              <input
                type="checkbox"
                checked={publishedOnly}
                onChange={(e) => setPublishedOnly(e.target.checked)}
              />
              Published entries only
            </label>
          </div>

          {!messages.length && (
            <div className="panel" style={{ padding: 18 }}>
              <div className="label" style={{ marginBottom: 10 }}>
                Try asking about your project
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="btn"
                    style={{ justifyContent: "flex-start", textAlign: "left" }}
                    onClick={() => ask(s)}
                  >
                    ✦ {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 14,
              maxHeight: 460,
              overflowY: "auto",
            }}
          >
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={m.role === "user" ? "panel" : "card card-pad"}
                style={{
                  padding: 14,
                  borderLeft:
                    m.role === "assistant"
                      ? "3px solid var(--blue)"
                      : undefined,
                }}
              >
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span className="label label-b">
                    {m.role === "user" ? "You" : "Aether AI Copilot"}
                  </span>
                  {m.model && (
                    <span className="mono small muted">{m.model}</span>
                  )}
                </div>
                <div
                  style={{
                    whiteSpace: "pre-wrap",
                    lineHeight: 1.6,
                    fontSize: 14,
                  }}
                >
                  {m.text}
                </div>
                {m.citations && m.citations.length > 0 && (
                  <div
                    style={{
                      marginTop: 12,
                      paddingTop: 10,
                      borderTop: "1px solid var(--line)",
                    }}
                  >
                    <div className="label" style={{ marginBottom: 8 }}>
                      Grounded Sources ({m.citations.length})
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      {m.citations.map((c, ci) => (
                        <Link
                          key={`${c.entryId}-${ci}`}
                          to={`/p/${project.id}/entries/${c.entryId}`}
                          className="row-between"
                          style={{
                            padding: "6px 10px",
                            borderRadius: 6,
                            background: "var(--canvas)",
                            textDecoration: "none",
                            color: "inherit",
                            fontSize: 12.5,
                          }}
                        >
                          <span>
                            <strong>
                              [{ci + 1}] {c.title}
                            </strong>{" "}
                            <span className="muted">({c.typeName})</span>
                          </span>
                          <span className="mono small muted">
                            score {c.score} →
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {asking && (
              <div className="small muted">
                Retrieving chunks and synthesizing answer…
              </div>
            )}
          </div>

          <form
            className="row"
            style={{ gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
          >
            <input
              className="input grow"
              placeholder="Ask anything about your CMS content…"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={asking || !question.trim()}
            >
              {asking ? "Thinking…" : "Ask AI ✦"}
            </button>
          </form>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card card-pad">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="label label-b">Public RAG API</div>
              <CopyButton text={curlSnippet} />
            </div>
            <p className="small muted" style={{ margin: "0 0 10px" }}>
              Embed "Ask AI" on any frontend using your Delivery API key.
              Delivery keys search published content only; Preview keys include
              drafts.
            </p>
            <pre
              className="mono small"
              style={{
                margin: 0,
                padding: 12,
                background: "var(--ink)",
                color: "#f8f7f5",
                borderRadius: 8,
                overflowX: "auto",
                lineHeight: 1.5,
                fontSize: 11.5,
              }}
            >
              {curlSnippet}
            </pre>
          </div>

          <div className="card card-pad">
            <div className="label">Claude Model Config</div>
            <p
              className="small muted"
              style={{ margin: "8px 0 0", lineHeight: 1.55 }}
            >
              Set <code className="mono">ANTHROPIC_API_KEY</code> in{" "}
              <code className="mono">server/.env</code> to use{" "}
              <code className="mono">claude-sonnet-4-20250514</code>. Without a
              key, Aether automatically runs its built-in BM25 local RAG engine
              so demos never break.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
