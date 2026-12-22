import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { env } from './env.js';
import { migrate, pool } from './db.js';
import { HttpError } from './util.js';
import { attachCollab, flushAll } from './collab.js';
import { startScheduler } from './scheduler.js';
import { authRouter } from './routes/auth.js';
import { projectsRouter } from './routes/projects.js';
import { typesRouter } from './routes/types.js';
import { entriesRouter } from './routes/entries.js';
import { releasesRouter } from './routes/releases.js';
import { webhooksRouter } from './routes/webhooks.js';
import { developerRouter } from './routes/developer.js';
import { assetsRouter, UPLOAD_DIR } from './routes/assets.js';
import { aiRouter } from './routes/ai.js';
import { publicRouter } from './routes/public.js';
import { rateLimit, securityHeaders } from './security.js';

const app = express();
app.disable('x-powered-by');
if (env.trustProxy) app.set('trust proxy', /^\d+$/.test(env.trustProxy) ? Number(env.trustProxy) : env.trustProxy);
app.use(securityHeaders);

const openCors = cors();
const studioCors = cors({ origin: env.corsOrigins });
const PUBLIC_API = /^\/(v1|graphql|preview|inbox)\//;
app.use('/api', (req, res, next) => (PUBLIC_API.test(req.path) ? openCors : studioCors)(req, res, next));

app.post(['/api/auth/login', '/api/auth/register'], rateLimit({ windowMs: 15 * 60_000, max: 100 }));
app.use('/api/v1', rateLimit({ windowMs: 60_000, max: 600 }));
app.use('/api/graphql', rateLimit({ windowMs: 60_000, max: 600 }));
app.use('/api/inbox', rateLimit({ windowMs: 60_000, max: 120 }));
app.use('/api/projects/:projectId/ai', rateLimit({ windowMs: 60_000, max: 30, message: 'AI rate limit reached, try again in a minute' }));
app.post('/api/v1/:project/ask', rateLimit({ windowMs: 60_000, max: 20, message: 'AI rate limit reached, try again in a minute' }));
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, service: 'aether-studio', time: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/projects/:projectId/types', typesRouter);
app.use('/api/projects/:projectId/entries', entriesRouter);
app.use('/api/projects/:projectId/releases', releasesRouter);
app.use('/api/projects/:projectId/webhooks', webhooksRouter);
app.use('/api/projects/:projectId/assets', assetsRouter);
app.use('/api/projects/:projectId/ai', aiRouter);
app.use('/api/projects/:projectId', developerRouter);
app.use('/api', publicRouter);
const INLINE_UPLOAD = /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mp3|pdf)$/i;
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    maxAge: '7d',
    setHeaders(res, filePath) {
      if (!INLINE_UPLOAD.test(filePath)) res.setHeader('Content-Disposition', 'attachment');
    },
  }),
);

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.errors.map((e) => `${e.path.join('.') || 'body'}: ${e.message}`).join('; ') });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err?.code === '22P02') return res.status(404).json({ error: 'Not found' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

await migrate();
const server = http.createServer(app);
attachCollab(server);
startScheduler();
server.listen(env.port, () => console.log(`Aether Studio API listening on http://localhost:${env.port}`));

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await flushAll();
    process.exit(0);
  });
}
