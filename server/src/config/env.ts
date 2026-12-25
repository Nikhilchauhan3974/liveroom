/**
 * Centralized, validated access to environment variables.
 *
 * Why: instead of sprinkling `process.env.X` everywhere, we validate once
 * at startup with Zod. If a variable is missing or malformed, the server
 * fails fast with a clear message instead of crashing later in a cryptic
 * way. This is the "fail fast" principle.
 */
import path from 'path';
import { config as dotenvConfig } from 'dotenv';
import { z } from 'zod';
// Load the repo-root .env explicitly so the path is deterministic whether
// we run with ts-node (src/...) or node (dist/...) from any working directory.
dotenvConfig({ path: path.resolve(__dirname, '..', '..', '..', '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  // Supabase PostgreSQL connection
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL').optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required').optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('❌ Invalid environment variables:');
    for (const issue of parsed.error.issues) {
      console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();