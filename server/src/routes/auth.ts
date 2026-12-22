import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { one } from '../db.js';
import { requireAuth, signToken } from '../auth.js';
import { HttpError, ah, pickColor } from '../util.js';
import { failureLimiter, rateLimit } from '../security.js';

export const authRouter = Router();

const email = z.string().email().max(254).toLowerCase();
const credentials = z.object({ email, password: z.string().min(1).max(128) });
const registration = z.object({
  email,
  password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
  name: z.string().trim().min(1).max(80),
});

const loginFailures = failureLimiter({ windowMs: 15 * 60_000, max: 10 });
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', 10);

authRouter.post(
  '/register',
  rateLimit({ windowMs: 60 * 60_000, max: 20, message: 'Too many sign-ups from this address, try again later' }),
  ah(async (req, res) => {
    const body = registration.parse(req.body);
    const exists = await one('SELECT 1 FROM users WHERE email = $1', [body.email]);
    if (exists) throw new HttpError(409, 'An account with that email already exists');
    const hash = await bcrypt.hash(body.password, 10);
    const user = await one(
      'INSERT INTO users (email, name, password_hash, color) VALUES ($1,$2,$3,$4) RETURNING id, email, name, color',
      [body.email, body.name, hash, pickColor()],
    );
    res.json({ token: signToken(user.id), user });
  }),
);

authRouter.post(
  '/login',
  ah(async (req, res) => {
    const body = credentials.parse(req.body);
    const key = `${req.ip}|${body.email}`;
    loginFailures.check(key);
    const user = await one('SELECT * FROM users WHERE email = $1', [body.email]);
    const valid = await bcrypt.compare(body.password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !valid) {
      loginFailures.fail(key);
      throw new HttpError(401, 'Invalid email or password');
    }
    loginFailures.reset(key);
    res.json({ token: signToken(user.id), user: { id: user.id, email: user.email, name: user.name, color: user.color } });
  }),
);

authRouter.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

authRouter.patch(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).parse(req.body);
    const user = await one(
      'UPDATE users SET name = COALESCE($2, name), color = COALESCE($3, color) WHERE id = $1 RETURNING id, email, name, color',
      [req.user!.id, body.name ?? null, body.color ?? null],
    );
    res.json({ user });
  }),
);
