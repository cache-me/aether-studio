import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { one, q } from '../db.js';
import { loadProject, requireAuth, requireRole } from '../auth.js';
import { HttpError, ah } from '../util.js';
import { logActivity } from '../services/activity.js';

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_UPLOADS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_UPLOADS[ext]) return cb(null, true);
    cb(new HttpError(400, `File type "${ext || 'unknown'}" is not allowed. Allowed: ${Object.keys(ALLOWED_UPLOADS).join(', ')}`));
  },
});

export const assetsRouter = Router({ mergeParams: true });
assetsRouter.use(requireAuth, loadProject);

assetsRouter.get(
  '/',
  ah(async (req, res) => {
    const assets = await q(
      `SELECT a.*, u.name AS created_by_name FROM assets a LEFT JOIN users u ON u.id = a.created_by
        WHERE a.project_id = $1 ORDER BY a.created_at DESC`,
      [req.project!.id],
    );
    res.json({ assets });
  }),
);

assetsRouter.post(
  '/',
  requireRole('editor'),
  upload.single('file'),
  ah(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file uploaded');
    const asset = await one(
      `INSERT INTO assets (project_id, filename, mime, size, url, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.project!.id, path.basename(req.file.originalname).slice(0, 200), ALLOWED_UPLOADS[path.extname(req.file.filename)], req.file.size, `/uploads/${req.file.filename}`, req.user!.id],
    );
    await logActivity(req.project!.id, req.user!.id, 'asset.uploaded', req.file.originalname);
    res.status(201).json({ asset });
  }),
);

assetsRouter.delete(
  '/:assetId',
  requireRole('editor'),
  ah(async (req, res) => {
    const asset = await one('DELETE FROM assets WHERE id = $1 AND project_id = $2 RETURNING *', [req.params.assetId, req.project!.id]);
    if (asset?.url.startsWith('/uploads/')) fs.rm(path.join(UPLOAD_DIR, path.basename(asset.url)), () => undefined);
    res.json({ ok: true });
  }),
);
