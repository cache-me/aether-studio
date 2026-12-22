# Security assessment (VAPT) — Aether Studio

**Date:** 22 December 2026 · **Scope:** API server (`server/`), web app (`web/`), real-time collaboration socket, public delivery APIs, AI endpoints · **Method:** manual code review of every route and service, plus an automated attack suite run against the live app before and after the fixes.

## Result

| Stage | Automated attack checks | Smoke test | Two-user browser test |
|---|---|---|---|
| Before fixes | 4 / 15 passed | 14 / 18 | passed |
| After fixes | **15 / 15 passed** | **18 / 18** | **passed under the new Content-Security-Policy, no console errors** |

## Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Critical | **Server-side request forgery through webhooks.** An admin could point a webhook at `127.0.0.1:5450` (Postgres), `169.254.169.254` (cloud metadata) or internal services, then read the response in the delivery log. | Webhook URLs are resolved and rejected if any address is loopback, private, link-local, CGNAT, multicast or metadata. They are checked on save and again before every delivery, and redirects are not followed. The built-in inbox is the only internal target allowed. |
| 2 | Critical | **Privilege escalation.** An admin could "add" the owner's email with role `viewer` and demote the project owner. | Owner rows can no longer be changed through the members API (`403`), and the database upsert also refuses to modify an owner. |
| 3 | High | **Stored XSS through uploads.** Any file type was accepted and `.html` was served from the app's own origin, so a script could steal session tokens. | File types are restricted to an allow-list, with the MIME type taken from the extension. Uploads are served with a sandboxing CSP, `nosniff`, and `Content-Disposition: attachment` for non-media files. |
| 4 | High | **Stored XSS through rich text.** `javascript:` link URLs and an unescaped heading `level` attribute reached the HTML output of the delivery API and the live preview page. | Links keep only `http(s)`, `mailto`, `tel`, relative and anchor URLs. Heading levels are clamped to 1–6. Escaping covers single quotes too. Both the server and browser renderers are fixed. |
| 5 | High | **No brute-force protection** on login. | Failed logins are limited to 10 per 15 minutes per IP and email. There are IP limits on login and sign-up, and a constant-time compare against a dummy hash blocks user enumeration by timing. |
| 6 | High | **Weak default JWT secret** silently used in production. | The server refuses to start in production without a secret of at least 32 characters. `npm run setup` now generates a random one (`scripts/init-env.mjs`). |
| 7 | Medium | **Signing secrets visible to viewers.** Viewers received full webhook secrets and API keys. | Webhook secrets are masked for non-admins and API keys for viewers. |
| 8 | Medium | **Missing security headers.** | `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`, plus HSTS in production. |
| 9 | Medium | **Unbounded GraphQL queries.** | Query depth is capped at 15 and query size at 20 KB, on both the studio and public endpoints. |
| 10 | Medium | **Cross-project reference resolution.** A reference to another project's entry crashed the GraphQL resolver. | Reference lookups in GraphQL, REST and previews are scoped to the project. Reference fields must target a type in the same project. |
| 11 | Medium | **Resource abuse.** The public API, AI endpoints and the webhook inbox had no rate limits, and the WebSocket accepted 100 MB messages. | Per-route rate limits were added and WebSocket messages are capped at 8 MB. Request arrays have size limits. |
| 12 | Low | **Open redirect** through the login `?next=` parameter (React Router advisory GHSA-wrjc-x8rr-h8h6). | `next` must be a same-app relative path. |
| 13 | Low | **Permissive CORS.** The studio API allowed every origin. | The studio API only allows `PUBLIC_URL` (or `CORS_ORIGINS`). Public delivery endpoints stay open. |
| 14 | Low | **Cross-project preview revoke.** A preview link could be revoked without checking its project. | The revoke query is now scoped to the project. |
| 15 | Bug | **AI Copilot, editor assist and the public Ask API returned 500** (wrong column name), and the AI Schema Architect produced schemas the API rejected. | The column is fixed, and AI schemas are normalised to valid field IDs, camelCase API IDs and select options. |

Checks that passed without changes: SQL injection in search, filters and ordering (parameterised, API IDs regex-restricted), unsigned `alg=none` JWTs, tenant isolation for projects and entries, viewer write access on the WebSocket, and role checks on AI endpoints.

## Recommended before a public launch

These are architectural changes that are not needed for the demo but should be planned:

1. **Upgrade dependencies with breaking changes.** `npm audit` reports high-severity advisories in `react-router` 6 (fixed in 7.18.8) and `zod` 3 (fixed in 4.6.6). Both are mitigated here: the redirect parameter is validated, and request bodies and arrays are size-limited. The upgrades still need a migration pass.
2. **Move the session token from `localStorage` to an `httpOnly`, `SameSite` cookie with CSRF protection**, and add token revocation (logout everywhere, password change).
3. **Store API keys hashed** (show them once on creation) instead of in plain text.
4. **Use Redis-backed rate limits** when running more than one server instance. The current limiter is in-memory per process.
5. **Send webhook traffic through an egress proxy** to close the remaining DNS-rebinding window between the URL check and the request.
6. **Add account hardening:** email verification, password reset, optional MFA, and audit-log export.
7. **Run behind TLS** with `TRUST_PROXY` set correctly, and add a dependency scan (`npm audit`) to CI.
