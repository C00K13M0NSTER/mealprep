import type { Repos } from './db/repos';

/** Bindings, vars and secrets available to the worker. */
export interface AppEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  LOGIN_LIMITER?: RateLimit;
  AI?: Ai;

  APP_NAME?: string;
  LLM_PROVIDER?: string;
  ANTHROPIC_MODEL?: string;
  WORKERS_AI_MODEL?: string;
  WORKERS_AI_VISION_MODEL?: string;
  WORKERS_AI_IMAGE_MODEL?: string;

  /** Name and slug of the household that APP_PIN belongs to. */
  HOUSEHOLD_NAME?: string;
  HOUSEHOLD_SLUG?: string;

  // Secrets (Cloudflare → Worker → Settings → Variables and Secrets, locally .dev.vars)
  /** The household's PIN – the only value a new setup has to provide. */
  APP_PIN?: string;
  /** Optional. Without it the worker signs sessions with a generated key; always set once a request passed the setup check. */
  SESSION_SECRET: string;
  /** Only needed to connect Bring!: encrypts the Bring! credentials. */
  DATA_ENCRYPTION_KEY?: string;
  /** Optional: further households as JSON. */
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
