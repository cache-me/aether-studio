import { one, q } from '../db.js';
import type { ContentType, Field } from '../content.js';
import { pascalCase, pluralize, camelCase } from '../util.js';
import { dispatch } from './webhooks.js';
import { logActivity } from './activity.js';

interface SchemaSnapshot {
  types: { id: string; name: string; apiId: string; fields: Pick<Field, 'apiId' | 'type' | 'required' | 'multiple' | 'refTypeId' | 'options'>[] }[];
}

export function snapshot(types: ContentType[]): SchemaSnapshot {
  return {
    types: types.map((t) => ({
      id: t.id,
      name: t.name,
      apiId: t.api_id,
      fields: t.fields.map((f) => ({
        apiId: f.apiId,
        type: f.type,
        required: f.required,
        multiple: f.multiple,
        refTypeId: f.refTypeId,
        options: f.options,
      })),
    })),
  };
}

type Bump = 'major' | 'minor' | 'patch';

/** Breaking changes (removals, type changes, newly-required fields) are major; additions are minor. */
export function diffSchemas(prev: SchemaSnapshot | null, next: SchemaSnapshot): { bump: Bump; changes: { kind: Bump; text: string }[] } {
  const changes: { kind: Bump; text: string }[] = [];
  if (!prev) return { bump: 'major', changes: [{ kind: 'major', text: 'Initial SDK release' }] };
  const prevTypes = new Map(prev.types.map((t) => [t.id, t]));
  const nextTypes = new Map(next.types.map((t) => [t.id, t]));
  for (const t of prev.types) if (!nextTypes.has(t.id)) changes.push({ kind: 'major', text: `Removed type ${t.name}` });
  for (const t of next.types) {
    const old = prevTypes.get(t.id);
    if (!old) {
      changes.push({ kind: 'minor', text: `Added type ${t.name}` });
      continue;
    }
    if (old.apiId !== t.apiId) changes.push({ kind: 'major', text: `Renamed type ${old.apiId} → ${t.apiId}` });
    const oldFields = new Map(old.fields.map((f) => [f.apiId, f]));
    const newFields = new Map(t.fields.map((f) => [f.apiId, f]));
    for (const f of old.fields) if (!newFields.has(f.apiId)) changes.push({ kind: 'major', text: `Removed ${t.name}.${f.apiId}` });
    for (const f of t.fields) {
      const o = oldFields.get(f.apiId);
      if (!o) changes.push({ kind: f.required ? 'major' : 'minor', text: `Added ${f.required ? 'required ' : ''}${t.name}.${f.apiId} (${f.type})` });
      else if (o.type !== f.type || !!o.multiple !== !!f.multiple || o.refTypeId !== f.refTypeId)
        changes.push({ kind: 'major', text: `Changed ${t.name}.${f.apiId}: ${o.type} → ${f.type}` });
      else if (!o.required && f.required) changes.push({ kind: 'major', text: `${t.name}.${f.apiId} is now required` });
      else if (o.required && !f.required) changes.push({ kind: 'minor', text: `${t.name}.${f.apiId} is now optional` });
      else if (JSON.stringify(o.options ?? []) !== JSON.stringify(f.options ?? []))
        changes.push({ kind: 'minor', text: `Updated options for ${t.name}.${f.apiId}` });
    }
  }
  if (!changes.length) changes.push({ kind: 'patch', text: 'Metadata-only update' });
  const bump: Bump = changes.some((c) => c.kind === 'major') ? 'major' : changes.some((c) => c.kind === 'minor') ? 'minor' : 'patch';
  return { bump, changes };
}

function bumpVersion(v: string | undefined, bump: Bump) {
  if (!v) return '1.0.0';
  const [ma, mi, pa] = v.split('.').map(Number);
  if (bump === 'major') return `${ma + 1}.0.0`;
  if (bump === 'minor') return `${ma}.${mi + 1}.0`;
  return `${ma}.${mi}.${pa + 1}`;
}

function tsType(f: Field, byId: Map<string, ContentType>): string {
  switch (f.type) {
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'richtext':
      return 'RichText';
    case 'media':
      return 'Asset';
    case 'select':
      return f.options?.length ? f.options.map((o) => JSON.stringify(o)).join(' | ') : 'string';
    case 'reference': {
      const ref = f.refTypeId ? byId.get(f.refTypeId) : undefined;
      const name = ref ? pascalCase(ref.api_id) : 'Entry';
      return f.multiple ? `${name}[]` : name;
    }
    default:
      return 'string';
  }
}

export function generateSdk(project: { name: string; slug: string }, types: ContentType[], version: string, schemaVersion: number) {
  const byId = new Map(types.map((t) => [t.id, t]));
  const lines: string[] = [];
  lines.push(
    `/**`,
    ` * Aether Studio SDK — ${project.name}`,
    ` * Version ${version} (schema revision ${schemaVersion})`,
    ` * Generated ${new Date().toISOString()}. Do not edit by hand — regenerate from the Studio.`,
    ` */`,
    ``,
    `export interface RichText {`,
    `  /** Rendered HTML */`,
    `  html: string;`,
    `  /** Plain-text excerpt */`,
    `  text: string;`,
    `  /** ProseMirror JSON document */`,
    `  json: unknown;`,
    `}`,
    ``,
    `export interface Asset {`,
    `  url: string;`,
    `  filename?: string;`,
    `  mime?: string;`,
    `}`,
    ``,
    `export interface EntryMeta {`,
    `  id: string;`,
    `  _type: string;`,
    `  _status: 'draft' | 'published' | 'changed';`,
    `  _createdAt: string;`,
    `  _updatedAt: string;`,
    `  _publishedAt: string | null;`,
    `}`,
    ``,
    `export type Entry = EntryMeta & Record<string, unknown>;`,
    ``,
  );
  for (const t of types) {
    lines.push(`/** ${t.name}${t.description ? ` — ${t.description}` : ''} */`);
    lines.push(`export interface ${pascalCase(t.api_id)} extends EntryMeta {`);
    lines.push(`  _type: '${t.api_id}';`);
    for (const f of t.fields) {
      if (f.helpText) lines.push(`  /** ${f.helpText} */`);
      lines.push(`  ${f.apiId}${f.required ? '' : '?'}: ${tsType(f, byId)}${f.required ? '' : ' | null'};`);
    }
    lines.push(`}`, ``);
  }
  lines.push(`export interface ContentTypeMap {`);
  for (const t of types) lines.push(`  ${t.api_id}: ${pascalCase(t.api_id)};`);
  if (!types.length) lines.push(`  [key: string]: Entry;`);
  lines.push(`}`, ``);
  lines.push(
    `export interface ListOptions<T> {`,
    `  limit?: number;`,
    `  offset?: number;`,
    `  /** Exact-match filters on scalar fields */`,
    `  filter?: Partial<Record<keyof T & string, string | number | boolean>>;`,
    `  /** Field to order by; prefix with '-' for descending, e.g. '-_publishedAt' */`,
    `  order?: string;`,
    `  /** Resolve references one level deep */`,
    `  include?: boolean;`,
    `}`,
    ``,
    `export interface ListResult<T> {`,
    `  items: T[];`,
    `  total: number;`,
    `  limit: number;`,
    `  offset: number;`,
    `}`,
    ``,
    `export interface AetherClientOptions {`,
    `  /** Delivery or preview API key */`,
    `  token: string;`,
    `  baseUrl?: string;`,
    `  project?: string;`,
    `  fetch?: typeof fetch;`,
    `}`,
    ``,
    `export class AetherError extends Error {`,
    `  constructor(public status: number, message: string) {`,
    `    super(message);`,
    `  }`,
    `}`,
    ``,
    `export const SDK_VERSION = '${version}';`,
    `export const SCHEMA_REVISION = ${schemaVersion};`,
    ``,
    `export class AetherClient {`,
    `  private baseUrl: string;`,
    `  private project: string;`,
    `  private token: string;`,
    `  private fetcher: typeof fetch;`,
    ``,
    `  constructor(opts: AetherClientOptions) {`,
    `    this.baseUrl = (opts.baseUrl ?? '${'__BASE_URL__'}').replace(/\\/$/, '');`,
    `    this.project = opts.project ?? '${project.slug}';`,
    `    this.token = opts.token;`,
    `    this.fetcher = opts.fetch ?? fetch;`,
    `  }`,
    ``,
    `  private async request<T>(path: string, init?: RequestInit): Promise<T> {`,
    `    const res = await this.fetcher(\`\${this.baseUrl}\${path}\`, {`,
    `      ...init,`,
    `      headers: { authorization: \`Bearer \${this.token}\`, 'content-type': 'application/json', 'x-aether-sdk': SDK_VERSION },`,
    `    });`,
    `    const body = await res.json().catch(() => ({}));`,
    `    if (!res.ok) throw new AetherError(res.status, body.error ?? res.statusText);`,
    `    return body as T;`,
    `  }`,
    ``,
    `  list<K extends keyof ContentTypeMap>(type: K, opts: ListOptions<ContentTypeMap[K]> = {}): Promise<ListResult<ContentTypeMap[K]>> {`,
    `    const params = new URLSearchParams();`,
    `    if (opts.limit !== undefined) params.set('limit', String(opts.limit));`,
    `    if (opts.offset !== undefined) params.set('offset', String(opts.offset));`,
    `    if (opts.order) params.set('order', opts.order);`,
    `    if (opts.include) params.set('include', '1');`,
    `    for (const [k, v] of Object.entries(opts.filter ?? {})) params.set(\`filter[\${k}]\`, String(v));`,
    `    return this.request(\`/api/v1/\${this.project}/\${String(type)}?\${params}\`);`,
    `  }`,
    ``,
    `  get<K extends keyof ContentTypeMap>(type: K, id: string, opts: { include?: boolean } = {}): Promise<ContentTypeMap[K]> {`,
    `    return this.request(\`/api/v1/\${this.project}/\${String(type)}/\${id}\${opts.include ? '?include=1' : ''}\`);`,
    `  }`,
    ``,
    `  async graphql<T = any>(query: string, variables?: Record<string, unknown>): Promise<T> {`,
    `    const res = await this.request<{ data: T; errors?: { message: string }[] }>(\`/api/graphql/\${this.project}\`, {`,
    `      method: 'POST',`,
    `      body: JSON.stringify({ query, variables }),`,
    `    });`,
    `    if (res.errors?.length) throw new AetherError(400, res.errors.map((e) => e.message).join('; '));`,
    `    return res.data;`,
    `  }`,
    ``,
  );
  for (const t of types) {
    const P = pascalCase(t.api_id);
    lines.push(
      `  /** Typed helpers for ${t.name} */`,
      `  ${camelCase(pluralize(t.api_id))} = {`,
      `    list: (opts?: ListOptions<${P}>) => this.list('${t.api_id}', opts),`,
      `    get: (id: string, opts?: { include?: boolean }) => this.get('${t.api_id}', id, opts),`,
      `  };`,
      ``,
    );
  }
  lines.push(`}`, ``, `export function createClient(opts: AetherClientOptions) {`, `  return new AetherClient(opts);`, `}`, ``);
  return lines.join('\n');
}

export async function loadTypes(projectId: string) {
  return q<ContentType>('SELECT * FROM content_types WHERE project_id = $1 ORDER BY position, created_at', [projectId]);
}

/** Bumps the project schema revision and publishes a new SDK version. */
export async function onSchemaChanged(projectId: string, userId: string | null) {
  const project = await one('UPDATE projects SET schema_version = schema_version + 1 WHERE id = $1 RETURNING *', [projectId]);
  const types = await loadTypes(projectId);
  const snap = snapshot(types);
  const prev = await one('SELECT * FROM sdk_versions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1', [projectId]);
  const { bump, changes } = diffSchemas(prev?.schema ?? null, snap);
  if (prev && bump === 'patch') return prev;
  const version = bumpVersion(prev?.version, bump);
  const code = generateSdk(project, types, version, project.schema_version);
  const row = await one(
    `INSERT INTO sdk_versions (project_id, version, schema_version, schema, code, changelog, bump)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, version, schema_version, changelog, bump, created_at`,
    [projectId, version, project.schema_version, snap, code, JSON.stringify(changes), bump],
  );
  dispatch(projectId, 'schema.updated', { schemaVersion: project.schema_version, changes });
  dispatch(projectId, 'sdk.generated', { version, bump, changes });
  await logActivity(projectId, userId, 'sdk.generated', `v${version}`, { bump });
  return row;
}
