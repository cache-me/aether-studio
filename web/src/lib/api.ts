const TOKEN_KEY = 'aether.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
    headers,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/auth/login')) {
      setToken(null);
      if (!location.pathname.startsWith('/login')) location.href = '/login';
    }
    throw new ApiError(res.status, data.error ?? res.statusText);
  }
  return data as T;
}

export const wsBase = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`;

export interface User {
  id: string;
  email: string;
  name: string;
  color: string;
}

export interface Field {
  id: string;
  name: string;
  apiId: string;
  type: FieldType;
  required: boolean;
  helpText?: string;
  options?: string[];
  refTypeId?: string;
  multiple?: boolean;
}

export type FieldType = 'text' | 'longtext' | 'richtext' | 'slug' | 'number' | 'boolean' | 'date' | 'select' | 'reference' | 'media';

export interface ContentType {
  id: string;
  name: string;
  api_id: string;
  description: string;
  icon: string;
  fields: Field[];
  display_field: string | null;
  entry_count?: number;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  schema_version: number;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  entry_count?: number;
  type_count?: number;
  member_count?: number;
}

export interface EntrySummary {
  id: string;
  type_id: string;
  title: string;
  status: 'draft' | 'published' | 'changed';
  type_name: string;
  type_icon: string;
  updated_at: string;
  published_at: string | null;
  updated_by_name?: string;
  updated_by_color?: string;
  data: Record<string, any>;
}
