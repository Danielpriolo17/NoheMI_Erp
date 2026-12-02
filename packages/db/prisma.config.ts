import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

/**
 * Las migraciones se ejecutan con el rol PROPIETARIO (DATABASE_MIGRATION_URL).
 * La aplicación usa DATABASE_URL (rol `nohemi_app`, sin UPDATE/DELETE sobre `audit`).
 * SHADOW_DATABASE_URL solo se requiere para `migrate dev` y `check-drift`.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: env('DATABASE_MIGRATION_URL'),
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
