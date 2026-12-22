# Aether Studio

A headless CMS with **live collaborative editing**. Model your content, write it together in real time, preview it before you publish, and ship it through GraphQL, REST, or a generated TypeScript SDK.

**Stack:** React 18 · Node.js (Express) · PostgreSQL 17 · Yjs (CRDT) · GraphQL · TipTap

---

## Quick start

Requirements: Node 20+, Docker.

```bash
npm run setup     # install deps, create server/.env, start Postgres (port 5450), seed demo data
npm run dev       # API on :4100 + web app on :5190
```

Open **http://localhost:5190**. The login screen has one-click demo buttons.

| Account | Email | Password | Role |
|---|---|---|---|
| Rakesh Swain | rakesh@aether.studio | demo1234 | owner |
| Maya Chen | maya@aether.studio | demo1234 | editor |
| Leo Park | leo@aether.studio | demo1234 | editor |
| Priya Nair | priya@aether.studio | demo1234 | viewer |

Other scripts:

```bash
npm run seed       # reset the database to the clean demo state (run before every demo)
npm run smoke      # 18-check end-to-end API test
npm run typecheck  # server + web
npm run build && npm start   # production: one server on :4100 that also serves the built web app
npm run db:down    # stop Postgres
```

---

## Modules and features

**Model: Schema builder**
- Content types with 10 field types: text, long text, rich text, slug, number, boolean, date, select, reference, and media.
- Required and unique flags, a choice of display field, and field reordering.
- Project templates for a blog, a marketing site, and docs.

**Write: Collaborative editor**
- Real-time co-editing over a Yjs CRDT on a custom WebSocket sync server. Concurrent edits merge with no conflicts.
- Presence avatars, named remote cursors in rich text, and per-field focus indicators.
- Rich text with a toolbar and a `/` slash command menu.
- Inline comment threads that sync live.
- Autosaved snapshots, version history with diffs, and one-click restore.
- Keyboard first: ⌘K command palette, `g`+key navigation, ⌘S to snapshot, and ⌘⇧↵ to publish.

**Preview**
- Expiring, shareable preview links that update live while the team types, with no refresh needed.

**Publish**
- Draft, Published, and Changed states, with validation that runs before publishing.
- Releases: bundle entries and publish them together now or on a schedule.
- Signed webhooks (HMAC-SHA256) with retries, a delivery log, redelivery, and a built-in test inbox.

**Deliver: Developer platform**
- A GraphQL API with a per-project schema generated from your content model, including filters, sorting, pagination, and references.
- A REST API at `/api/v1/:project/:type`.
- Delivery keys (published content only) and preview keys (drafts too).
- A TypeScript SDK regenerated on every schema change, with automatic semantic versioning (additions are minor, breaking changes are major) and a changelog.
- An in-app GraphQL playground, REST explorer, and quickstart.

**Workspace**
- Multiple projects, members with roles (owner, admin, editor, and viewer; viewers get read-only connections), a media library with uploads, an activity feed, and a live dashboard.

---

## Investor demo script (about 5 minutes)

Run `npm run seed` first so the data is clean.

1. **Landing page** (`/`): the pitch, the stats, and the design language.
2. **Sign in as Rakesh** in Chrome. The dashboard shows live sessions, content stats, the release scheduled for tomorrow, and recent activity.
3. **Open a second window** (incognito or another browser) and **sign in as Maya**.
4. Both users open **Content, then Posts, then "Designing a keyboard-first editor"**.
   - Type in the title in one window and it appears instantly in the other.
   - Type in the body at the same time in both windows. Named cursors show, and the edits merge cleanly.
   - Type `/` in the body to open the slash menu and insert a quote.
   - Add a comment in the side panel and it appears for the other user.
5. **Preview:** in the side panel's Preview tab, create a link and open it. Keep typing in the editor and the preview updates live.
6. **Publish** with ⌘⇧↵. The status changes to Published, and **Webhooks** shows the signed delivery.
7. **Releases:** create a release, add entries, and choose "Schedule in 15s (demo)". The entries publish on their own.
8. **Schema:** add a field to Post. Then open **Developers, then SDK** to show the new SDK version with an automatic semver bump and changelog. The seeded history shows 1.0.0, then 1.1.0, then 2.0.0.
9. **Developers, then GraphQL:** run the sample query to show content delivered by the API.
10. Press **⌘K** anywhere to show how fast the keyboard-first navigation is.

---

## Security

A full security assessment (VAPT) with every finding, fix and verification result is in [`SECURITY.md`](SECURITY.md). In production, set a strong `JWT_SECRET` (`npm run setup` generates one) and run behind TLS.

---

## Architecture

```
web (React + TipTap + y-websocket)  ── Vite :5190 ──┐  proxies /api, /uploads, /collab
                                                    ▼
server (Express :4100)
  ├─ /api/*            REST for the studio (JWT auth, roles)
  ├─ /collab/:entry    Yjs sync + awareness over WebSocket (rooms, debounced persistence)
  ├─ /api/graphql/:p   public GraphQL (API key)
  ├─ /api/v1/:p        public REST + generated sdk.ts
  ├─ scheduler         scheduled releases
  └─ webhooks          signed delivery + retry
PostgreSQL :5450       entries (JSON projection) + entry_docs (Yjs binary state) + versions …
```

Each entry is stored as a Yjs document (`entry_docs`). On every debounced save it is also projected to plain JSON (`entries.data`), which the APIs read. That keeps delivery fast and simple while editing stays conflict-free.
