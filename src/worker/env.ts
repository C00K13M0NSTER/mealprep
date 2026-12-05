import type { Repos } from './db/repos';

/** Bindings, vars and secrets available to the worker. */
export interface AppEnv {
  DB: D1Database;
  IMAGES: R2Bucket;
  CACHE: KVNamespace;
  ASSETS: Fetcher;
  LOGIN_LIMITER?: RateLimit;
  AI?: Ai;

  APP_NAME?: string;
  LLM_PROVIDER?: string;
  ANTHROPIC_MODEL?: string;
  WORKERS_AI_MODEL?: string;
  WORKERS_AI_VISION_MODEL?: string;

  // Secrets (wrangler secret put / .dev.vars)
  SESSION_SECRET: string;
  DATA_ENCRYPTION_KEY: string;
  TENANT_BOOTSTRAP?: string;
  ANTHROPIC_API_KEY?: string;

  // Optional phase 2: Cloudflare Access as alternative identity
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_EMAIL_TENANTS?: string;
}

export interface SessionData {
  tenantId: string;
  memberId: string | null;
  /** Expiry as epoch seconds. */
  exp: number;
}

export interface AppVariables {
  session: SessionData;
  tenantId: string;
  repos: Repos;
}

export type AppContext = { Bindings: AppEnv; Variables: AppVariables };
