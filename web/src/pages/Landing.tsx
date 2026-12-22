import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";

const ARCH = [
  {
    layer: "Presentation",
    name: "Client / Edge UI",
    tech: "React",
    decision:
      "Keyboard-first React editor with optimistic local edits: every keystroke applies to the local CRDT first, so typing never waits on the network.",
    tradeoff:
      "A rich client island for the editor, while delivery stays a plain JSON/GraphQL API any frontend can consume.",
  },
  {
    layer: "Application",
    name: "API Gateway & Auth",
    tech: "Node.js",
    decision:
      "One Node.js service exposes REST + GraphQL delivery, JWT-authenticated studio APIs and scoped API keys (delivery vs. preview).",
    tradeoff:
      "GraphQL schema is generated per project from content types and cached by schema revision, instead of hand-maintained resolvers.",
  },
  {
    layer: "Performance",
    name: "Realtime Sync",
    tech: "Yjs",
    decision:
      "Yjs documents sync over WebSockets with awareness for presence cursors; comments live inside the shared doc so they sync for free.",
    tradeoff:
      "CRDTs over operational transforms: any relay node can merge any update, so the realtime tier scales horizontally.",
  },
  {
    layer: "Persistence",
    name: "Primary Datastore",
    tech: "PostgreSQL",
    decision:
      "Debounced Yjs snapshots stored as bytea, with a JSON projection of every draft for querying, filtering and delivery.",
    tradeoff:
      "Snapshots + JSON projection trade a little write amplification for instant cold-start loads and SQL-queryable content.",
  },
];

const DOCS = [
  {
    id: "quickstart",
    title: "1. Quick Start",
    subtitle: "Sign in, pick a project, and learn the workspace",
    steps: [
      {
        title: "Sign in with a demo account",
        detail:
          'Click "Sign in" and use any one-click demo button (e.g. Rakesh Swain as Owner or Maya Chen as Editor; password: demo1234).',
      },
      {
        title: "Open or create a project",
        detail:
          'Choose the seeded "Aether Journal" project, or click "New project" and start from the Blog, Marketing, or Docs template.',
      },
      {
        title: "Navigate at keyboard speed",
        detail:
          "Press ⌘K (Ctrl+K) anywhere to open the Command Palette, or press g then d (Dashboard), c (Content), s (Schema), m (Media), or r (Releases).",
      },
    ],
    tip: "Roles control access automatically: Owners & Admins manage schema/keys, Editors write & publish, and Viewers get read-only live sessions.",
    snippet: `# Demo accounts (password: demo1234)
rakesh@aether.studio  → Owner  (full access)
maya@aether.studio    → Editor (write, comment, publish)
leo@aether.studio     → Editor (write, comment, publish)
priya@aether.studio   → Viewer (read-only live sync)`,
  },
  {
    id: "model",
    title: "2. Model Content",
    subtitle: "Define structured content types in the Schema Builder",
    steps: [
      {
        title: "Open Schema in the sidebar",
        detail:
          'Go to Schema to view existing content types (like Post, Author, Category) or click "+ New content type" to create one.',
      },
      {
        title: "Add and configure fields",
        detail:
          "Pick from 10 field types: Text, Long Text, Rich Text, Slug, Number, Boolean, Date, Select, Reference, and Media. Mark fields Required or Unique.",
      },
      {
        title: "Save to regenerate APIs & SDK",
        detail:
          "Every schema change automatically updates the GraphQL schema, REST endpoints, and bumps the TypeScript SDK version (minor for additions, major for breaking changes).",
      },
    ],
    tip: 'Set a "Display field" on each content type so entries show readable titles in lists, references, and the command palette.',
    snippet: `# Supported field types
text · longtext · richtext · slug · number
boolean · date · select · reference · media`,
  },
  {
    id: "write",
    title: "3. Write & Collaborate",
    subtitle: "Edit together in real time with presence, comments, and history",
    steps: [
      {
        title: "Open an entry in two windows",
        detail:
          "Go to Content → Posts → open any post. Open an incognito window as Maya Chen on the same post to see live cursors and presence avatars.",
      },
      {
        title: "Use rich text & slash commands",
        detail:
          "Type / inside any Rich Text field to insert headings, quotes, lists, or code blocks. Concurrent edits merge automatically via Yjs CRDTs.",
      },
      {
        title: "Comment, snapshot, and restore",
        detail:
          "Use the right side panel to post live-synced comments, press ⌘S to save a named snapshot, or open History to inspect diffs and restore any version.",
      },
    ],
    tip: "Changes autosave continuously to Postgres. Use ⌘Z inside any field for per-user collaborative undo without undoing your teammate’s edits.",
    snippet: `# Editor shortcuts
⌘K / Ctrl+K   → Command palette
⌘S / Ctrl+S   → Save version snapshot
⌘⇧↵           → Publish entry
/             → Rich text slash menu`,
  },
  {
    id: "publish",
    title: "4. Preview & Publish",
    subtitle: "Share live previews, schedule releases, and trigger webhooks",
    steps: [
      {
        title: "Create a live preview link",
        detail:
          'In the editor’s right panel, open the Previews tab and click "Create preview link". Share it—the preview updates live as you type, with no refresh.',
      },
      {
        title: "Publish or schedule a Release",
        detail:
          'Press ⌘⇧↵ to publish an entry immediately, or go to Releases to bundle multiple entries and publish them together (try "Schedule in 15s (demo)").',
      },
      {
        title: "Inspect signed Webhooks",
        detail:
          "Open Webhooks to see HMAC-SHA256 signed deliveries, retry logs, and the built-in test inbox that captures every publish event.",
      },
    ],
    tip: 'Required fields are validated before publishing. Editing a published entry marks it "Changed" while keeping the live version intact until you republish.',
    snippet: `# Webhook verification header
x-aether-signature: sha256=<hmac-hex>
# Events: entry.published, entry.unpublished,
#         release.published, schema.updated`,
  },
  {
    id: "developers",
    title: "5. API & SDK",
    subtitle:
      "Fetch content via GraphQL, REST, or the generated TypeScript SDK",
    steps: [
      {
        title: "Create or copy an API key",
        detail:
          "Open Developers → API Keys. Use a Delivery key for published content only, or a Preview key to include drafts.",
      },
      {
        title: "Query with GraphQL or REST",
        detail:
          "Test queries directly inside Developers → GraphQL Playground or REST Explorer, then copy the endpoint into your frontend app.",
      },
      {
        title: "Download the typed SDK",
        detail:
          "Open Developers → TypeScript SDK to view the semver changelog and download sdk.ts with full types for every content model.",
      },
    ],
    tip: 'Pass your API key in the Authorization header as "Bearer <key>" (or "x-api-key: <key>").',
    snippet: `// Fetch published posts via GraphQL
const res = await fetch('/api/graphql/aether-journal', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer <DELIVERY_API_KEY>',
  },
  body: JSON.stringify({
    query: '{ allPosts { id title slug _publishedAt } }'
  }),
});`,
  },
];

export function Landing() {
  const { user } = useAuth();
  const [node, setNode] = useState(0);
  const [docTab, setDocTab] = useState(0);
  const cta = user ? "/projects" : "/login";
  return (
    <div className="landing">
      <nav className="land-nav">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">A</div>Aether Studio
        </div>
        <div className="row">
          <a href="#architecture" className="btn btn-ghost">
            Architecture
          </a>
          <a href="#features" className="btn btn-ghost">
            Features
          </a>
          <a href="#docs" className="btn btn-ghost">
            Docs
          </a>
          {user ? (
            <Link to="/projects" className="btn btn-primary">
              Open Studio →
            </Link>
          ) : (
            <>
              <Link to="/login" className="btn">
                Sign in
              </Link>
              <Link to="/register" className="btn btn-primary">
                Start free
              </Link>
            </>
          )}
        </div>
      </nav>

      <section className="hero">
        <div>
          <div className="label">
            [ Headless CMS · Live collaborative editing ]
          </div>
          <h1>Aether Studio</h1>
          <div className="label" style={{ fontSize: 12, marginBottom: 16 }}>
            Headless CMS with live collaborative editing
          </div>
          <p className="lead">
            Content teams edit together in real time, and developers get a typed
            API, webhooks and instant previews out of the box.
          </p>
          <div className="row wrap" style={{ margin: "18px 0 26px" }}>
            {["React", "Node.js", "PostgreSQL", "Yjs", "GraphQL"].map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
          </div>
          <div className="row">
            <Link to={cta} className="btn btn-primary btn-lg">
              Open the Studio
            </Link>
            <a href="#how" className="btn btn-lg">
              See how it works
            </a>
          </div>
        </div>
        <div className="meta-table">
          {[
            ["Platform", "Web app, REST & GraphQL API"],
            ["Realtime", "Yjs CRDTs over WebSockets"],
            ["Developer", "Generated TypeScript SDK"],
            ["Publishing", "Previews, releases, webhooks"],
            ["Collaboration", "Presence, comments, history"],
            ["Demo login", "rakesh@aether.studio / demo1234"],
          ].map(([k, v]) => (
            <div key={k}>
              <span className="label">{k}</span>
              <span className="v">{v}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="stats-strip">
        {[
          ["12k", "monthly active editors"],
          ["35ms", "collaboration sync latency"],
          ["3x", "faster publishing workflow"],
          ["4.8★", "average customer rating"],
        ].map(([n, c]) => (
          <div key={c} className="big-stat">
            <div className="num">{n}</div>
            <div className="small muted">{c}</div>
          </div>
        ))}
      </section>

      <section className="grid-2" style={{ margin: "64px 0", gap: 24 }}>
        <div className="feature-card">
          <div className="label">[ 02 · Problem ]</div>
          <h3 style={{ fontSize: 22, margin: "12px 0 10px" }}>
            Where the system broke down
          </h3>
          <p style={{ fontFamily: "var(--serif)", fontSize: 16, margin: 0 }}>
            Content teams were overwriting each other in a legacy CMS while
            developers maintained fragile, hand-written API clients for every
            site.
          </p>
        </div>
        <div className="feature-card blue">
          <div className="label">[ 03 · Solution ]</div>
          <h3 style={{ fontSize: 22, margin: "12px 0 10px" }}>
            How Aether Studio solves it
          </h3>
          <p style={{ fontFamily: "var(--serif)", fontSize: 16, margin: 0 }}>
            Conflict-free live editing, generated TypeScript SDKs and preview
            links that let marketing publish three times faster without a
            developer in the loop.
          </p>
        </div>
      </section>

      <section id="features" style={{ marginBottom: 64 }}>
        <div className="label">[ 04 · Who it's for ]</div>
        <h2
          style={{ fontSize: 34, color: "var(--blue)", margin: "8px 0 24px" }}
        >
          Built for the whole content team
        </h2>
        <div className="grid-3">
          {[
            [
              "Content Editor",
              "Edit together without losing work",
              "Live cursors, inline comments, version history with one-click restore.",
            ],
            [
              "Frontend Developer",
              "A typed, predictable API",
              "REST + GraphQL, and a versioned TypeScript SDK regenerated on every schema change.",
            ],
            [
              "Marketing Lead",
              "Preview and schedule without tickets",
              "Shareable expiring preview links and scheduled releases that fire webhooks.",
            ],
          ].map(([who, goal, how]) => (
            <div key={who} className="card card-pad">
              <h3 style={{ color: "var(--blue)", fontSize: 21 }}>{who}</h3>
              <div className="divider" />
              <div className="label label-b">Core goal</div>
              <div style={{ margin: "4px 0 12px" }}>{goal}</div>
              <div className="label">What they get</div>
              <div className="muted" style={{ marginTop: 4 }}>
                {how}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="architecture" style={{ marginBottom: 64 }}>
        <div className="label">[ 06 · Architecture & data flow ]</div>
        <h2
          style={{ fontSize: 34, color: "var(--blue)", margin: "8px 0 24px" }}
        >
          How a request moves
        </h2>
        <div className="panel">
          <div className="row-between" style={{ marginBottom: 18 }}>
            <span className="label">
              [ Interactive system architecture · click any node ]
            </span>
            <span className="badge badge-scheduled">~35ms sync</span>
          </div>
          <div className="arch">
            {ARCH.map((a, i) => (
              <div
                key={a.name}
                className={`arch-node ${i === node ? "active" : ""}`}
                onClick={() => setNode(i)}
              >
                <div
                  className="label"
                  style={{ color: i === node ? "#fff" : "var(--orange)" }}
                >
                  {a.layer}
                </div>
                <div style={{ fontWeight: 600, margin: "4px 0" }}>{a.name}</div>
                <div className="mono small" style={{ color: "var(--blue)" }}>
                  {a.tech}
                </div>
              </div>
            ))}
          </div>
          <div className="card card-pad grid-2" style={{ marginTop: 18 }}>
            <div>
              <div className="label label-b">Engineering decision</div>
              <p style={{ margin: "8px 0 0" }}>{ARCH[node].decision}</p>
            </div>
            <div>
              <div className="label">Scaling trade-off</div>
              <p style={{ margin: "8px 0 0" }}>{ARCH[node].tradeoff}</p>
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="grid-4" style={{ marginBottom: 64 }}>
        {[
          ["Model", "Define content types with a visual schema builder."],
          ["Write", "Edit together with presence, comments and history."],
          ["Preview", "Share live previews on any frontend."],
          ["Publish", "Schedule releases and fire webhooks."],
        ].map(([t, d], i) => (
          <div key={t} className="step">
            <div className="row-between">
              <span className="label label-b">Step 0{i + 1}</span>
              {i < 3 && <span className="muted">→</span>}
            </div>
            <h3>{t}</h3>
            <div
              className="small"
              style={{ fontFamily: "var(--serif)", fontSize: 14 }}
            >
              {d}
            </div>
          </div>
        ))}
      </section>

      <section id="docs" style={{ marginBottom: 64 }}>
        <div className="label">[ 07 · Documentation & How-to Guide ]</div>
        <div
          className="row-between wrap"
          style={{ margin: "8px 0 20px", gap: 12 }}
        >
          <h2 style={{ fontSize: 34, color: "var(--blue)", margin: 0 }}>
            How to use Aether Studio
          </h2>
          <Link to={cta} className="btn btn-primary">
            Try it in the Studio →
          </Link>
        </div>
        <div className="panel">
          <div className="row wrap" style={{ gap: 8, marginBottom: 20 }}>
            {DOCS.map((d, i) => (
              <button
                key={d.id}
                type="button"
                className={`btn ${i === docTab ? "btn-primary" : ""}`}
                onClick={() => setDocTab(i)}
              >
                {d.title}
              </button>
            ))}
          </div>

          <div className="grid-2" style={{ gap: 24, alignItems: "start" }}>
            <div className="card card-pad">
              <div className="label label-b">{DOCS[docTab].title}</div>
              <h3 style={{ fontSize: 22, margin: "6px 0 16px" }}>
                {DOCS[docTab].subtitle}
              </h3>
              <div
                style={{ display: "flex", flexDirection: "column", gap: 14 }}
              >
                {DOCS[docTab].steps.map((s, idx) => (
                  <div
                    key={s.title}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "28px 1fr",
                      gap: 12,
                      paddingBottom:
                        idx < DOCS[docTab].steps.length - 1 ? 14 : 0,
                      borderBottom:
                        idx < DOCS[docTab].steps.length - 1
                          ? "1px solid var(--line)"
                          : "none",
                    }}
                  >
                    <div
                      className="mono small"
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        background: "var(--blue)",
                        color: "#fff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 600,
                      }}
                    >
                      {idx + 1}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>
                        {s.title}
                      </div>
                      <div className="small muted" style={{ lineHeight: 1.55 }}>
                        {s.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="card card-pad">
                <div className="label">Quick Reference</div>
                <pre
                  className="mono small"
                  style={{
                    margin: "10px 0 0",
                    padding: 14,
                    background: "var(--ink)",
                    color: "#f8f7f5",
                    borderRadius: 8,
                    overflowX: "auto",
                    lineHeight: 1.6,
                  }}
                >
                  {DOCS[docTab].snippet}
                </pre>
              </div>
              <div className="feature-card" style={{ padding: 18 }}>
                <div className="label label-b">Pro tip</div>
                <p
                  className="small"
                  style={{ margin: "6px 0 0", lineHeight: 1.55 }}
                >
                  {DOCS[docTab].tip}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="panel grid-2" style={{ marginBottom: 80, gap: 32 }}>
        <div>
          <div className="label">[ Trade-offs & solutions ]</div>
          {[
            [
              "CRDTs over operational transforms",
              "OT servers were complex to scale horizontally.",
              "Yjs documents synced over WebSockets with Postgres snapshots.",
            ],
            [
              "Schema-first codegen",
              "Hand-written clients drifted from the real schema.",
              "GraphQL schema → generated, versioned TypeScript SDK.",
            ],
            [
              "Keyboard-first editor",
              "Power editors lived on shortcuts in their old tools.",
              "Command palette (⌘K) and slash commands for every action.",
            ],
          ].map(([t, why, sol]) => (
            <div
              key={t}
              style={{
                padding: "16px 0",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <h3 style={{ color: "var(--blue)" }}>{t}</h3>
              <div className="small" style={{ marginTop: 6 }}>
                <b className="label">Why:</b> {why}
              </div>
              <div className="small">
                <b className="label label-b">Solution:</b> {sol}
              </div>
            </div>
          ))}
        </div>
        <div>
          <div className="label">[ Deliverables ]</div>
          {[
            "Collaborative editor",
            "Schema builder",
            "GraphQL API",
            "REST API",
            "TypeScript SDK",
            "Webhooks",
            "Preview service",
            "Scheduled releases",
            "Media library",
            "Team roles",
          ].map((d) => (
            <div
              key={d}
              style={{
                padding: "10px 0",
                borderBottom: "1px solid var(--line)",
                fontFamily: "var(--serif)",
                color: "var(--blue)",
                fontSize: 15,
              }}
            >
              {d}
            </div>
          ))}
          <p
            style={{
              fontFamily: "var(--serif)",
              fontStyle: "italic",
              color: "var(--blue)",
              fontSize: 18,
              marginTop: 24,
            }}
          >
            “Collaboration features are 20% sync engine and 80% trust. Small
            touches like presence cursors and undo history matter more than raw
            speed.”
          </p>
          <Link to={cta} className="btn btn-yellow btn-lg">
            Try the live demo →
          </Link>
        </div>
      </section>
    </div>
  );
}
