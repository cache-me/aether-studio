// Creates server/.env from the example and replaces the placeholder JWT secret with a random one.
import crypto from 'node:crypto';
import fs from 'node:fs';

const target = new URL('../server/.env', import.meta.url);
const example = new URL('../server/.env.example', import.meta.url);
const PLACEHOLDER = 'change-me-to-a-long-random-string';

const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : fs.readFileSync(example, 'utf8');
if (!current.includes(PLACEHOLDER) && fs.existsSync(target)) {
  console.log('server/.env already has a custom JWT_SECRET');
} else {
  fs.writeFileSync(target, current.replace(PLACEHOLDER, crypto.randomBytes(48).toString('base64url')), { mode: 0o600 });
  console.log('server/.env ready with a freshly generated JWT_SECRET');
}
