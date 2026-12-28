import { Redis } from '@upstash/redis';

declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * Shared Upstash Redis client (reads UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).
 * Server-side only — never import this module in client/browser code.
 */
export function hasUpstashEnv(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL || '',
  token: process.env.UPSTASH_REDIS_REST_TOKEN || '',
});
