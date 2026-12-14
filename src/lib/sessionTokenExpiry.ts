import { toByteArray } from 'base64-js';
import { z } from 'zod';

const DAY_MS = 24 * 60 * 60 * 1000;
const claimsSchema = z.object({ exp: z.number(), iat: z.number().optional() });

function tokenClaims(token: string) {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const parsed = claimsSchema.safeParse(JSON.parse(new TextDecoder().decode(toByteArray(base64))));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * A Mealie session JWT is renewed once half of its lifetime has passed (or within a day of its
 * expiry when it carries no issue date), instead of on every return to the foreground. A new
 * token changes every request scope and image cache key, so renewing it reloads lists and images.
 * Anything that is not a readable JWT keeps the former behaviour and is renewed.
 */
export function sessionTokenNeedsRefresh(token: string, now: number): boolean {
  const claims = tokenClaims(token);
  if (!claims) return true;
  const expiresAt = claims.exp * 1000;
  const lifetime = claims.iat !== undefined && claims.exp > claims.iat ? expiresAt - claims.iat * 1000 : 2 * DAY_MS;
  return expiresAt - now <= lifetime / 2;
}
