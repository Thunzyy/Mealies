import type { z } from 'zod';
import { request, requestVoid, type ShoppingRequestScope } from '../mealieApi';

// Verify the caller still owns the form both before dispatch (in the shared
// transport) and before delivering a result after an account or screen change.
async function scoped<T>(response: Promise<T>, scope: ShoppingRequestScope) {
  const value = await response;
  if (!scope.isCurrent()) throw new Error('Session changed');
  return value;
}

export function settingsRead<T>(schema: z.ZodType<T>, path: string, scope: ShoppingRequestScope) {
  return scoped(request(schema, path, {}, scope), scope);
}

export function settingsWrite<T, Body>(schema: z.ZodType<T>, path: string, method: string, body: Body, scope: ShoppingRequestScope) {
  return scoped(request(schema, path, { method, body: JSON.stringify(body) }, scope), scope);
}

export function settingsVoid<Body>(path: string, method: string, body: Body, scope: ShoppingRequestScope) {
  return scoped(requestVoid(path, { method, body: JSON.stringify(body) }, scope), scope);
}

export function settingsDelete(path: string, scope: ShoppingRequestScope) {
  return settingsVoid(path, 'DELETE', undefined, scope);
}
