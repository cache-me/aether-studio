import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

export function slugify(s: string) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function camelCase(s: string) {
  const parts = s.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'field';
  const out = parts.map((p, i) => (i === 0 ? p[0].toLowerCase() + p.slice(1) : p[0].toUpperCase() + p.slice(1))).join('');
  return /^[0-9]/.test(out) ? `f${out}` : out;
}

export function pascalCase(s: string) {
  const c = camelCase(s);
  return c[0].toUpperCase() + c.slice(1);
}

export function pluralize(s: string) {
  if (/[^aeiou]y$/i.test(s)) return s.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(s)) return s + 'es';
  return s + 's';
}

export function randomToken(prefix: string, bytes = 24) {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`;
}

export const COLORS = ['#2D6DC4', '#E0582B', '#1F9D6B', '#9B51E0', '#D9A000', '#D6336C', '#0E9AA7', '#6C63FF'];
export const pickColor = () => COLORS[Math.floor(Math.random() * COLORS.length)];
