import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { env } from './env.js';
import { one } from './db.js';
import { HttpError, ah } from './util.js';

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  color: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      project?: { id: string; name: string; slug: string; schema_version: number; role: Role };
    }
  }
}

export function signToken(userId: string) {
  return jwt.sign({ uid: userId }, env.jwtSecret, { expiresIn: '7d' });
}

export async function userFromToken(token: string | undefined): Promise<AuthUser | undefined> {
  if (!token) return undefined;
  try {
    const payload = jwt.verify(token, env.jwtSecret) as { uid: string };
    return one<AuthUser>('SELECT id, email, name, color FROM users WHERE id = $1', [payload.uid]);
  } catch {
    return undefined;
  }
}

export const requireAuth = ah(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  const user = await userFromToken(token);
  if (!user) throw new HttpError(401, 'Not authenticated');
  req.user = user;
  next();
});

export async function memberRole(projectId: string, userId: string): Promise<Role | undefined> {
  const row = await one<{ role: Role }>('SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [
    projectId,
    userId,
  ]);
  return row?.role;
}

/** Loads :projectId and checks membership. */
export const loadProject = ah(async (req: Request, _res: Response, next: NextFunction) => {
  const project = await one(
    `SELECT p.id, p.name, p.slug, p.schema_version, m.role
       FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = $2
      WHERE p.id = $1`,
    [req.params.projectId, req.user!.id],
  );
  if (!project) throw new HttpError(404, 'Project not found');
  req.project = project;
  next();
});

export function requireRole(min: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.project || RANK[req.project.role] < RANK[min]) {
      return next(new HttpError(403, `Requires ${min} role`));
    }
    next();
  };
}

export const canEdit = (role: Role) => RANK[role] >= RANK.editor;
export const canManage = (role: Role) => RANK[role] >= RANK.admin;
