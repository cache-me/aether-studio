import 'dotenv/config';

const production = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET ?? 'dev-secret-change-me';
const KNOWN_PLACEHOLDERS = ['dev-secret-change-me', 'change-me-to-a-long-random-string'];

if (production && (jwtSecret.length < 32 || KNOWN_PLACEHOLDERS.includes(jwtSecret))) {
  throw new Error('JWT_SECRET must be a random string of at least 32 characters in production (e.g. `openssl rand -base64 48`).');
}

const publicUrl = process.env.PUBLIC_URL ?? 'http://localhost:5190';

export const env = {
  port: Number(process.env.PORT ?? 4100),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://aether:aether@localhost:5450/aether',
  jwtSecret,
  publicUrl,
  production,
  corsOrigins: (process.env.CORS_ORIGINS ?? publicUrl).split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY ?? '',
  allowPrivateWebhooks: process.env.ALLOW_PRIVATE_WEBHOOKS === '1',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
  claudeModel: process.env.CLAUDE_MODEL ?? 'claude-sonnet-4-20250514',
};

export const internalUrl = `http://localhost:${env.port}`;
