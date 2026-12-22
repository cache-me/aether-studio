import 'dotenv/config';

export const env = {
  port: Number(process.env.PORT ?? 4100),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://aether:aether@localhost:5450/aether',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  publicUrl: process.env.PUBLIC_URL ?? 'http://localhost:5190',
  production: process.env.NODE_ENV === 'production',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
  claudeModel: process.env.CLAUDE_MODEL ?? 'claude-sonnet-4-20250514',
};

export const internalUrl = `http://localhost:${env.port}`;
