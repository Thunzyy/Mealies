import { z } from 'zod';
import { clearRecipeFilterOptionsCache } from '../../hooks/useRecipeFilterOptions';
import type { UserProfile } from '../../types';
import { api, MealieHttpError, type ShoppingRequestScope } from '../mealieApi';
import { pageSchema } from '../mealieSchemas';
import { settingsDelete, settingsRead, settingsVoid, settingsWrite } from './client';
import { foodPhotoOwner, saveLocalToolPhoto, type ToolPhotoChange } from '../catalogue/localToolPhoto';
import { contributeCatalogueItem, contributeToolPhoto } from '../catalogue/client';
import { normalizeToolName } from '../../../shared/catalogue-contract/contract';
import type { ToolPhotoDestination } from '../catalogue/toolPhotoCoverage';
import { catalogDraft, catalogEdits, catalogItem, catalogPath, type CatalogDraft, type CatalogItem, type CatalogKind, type OrganizerKind } from './dataCatalog';

export async function listCatalog(kind: CatalogKind, scope: ShoppingRequestScope) {
  const page = await settingsRead(pageSchema(catalogItem), catalogPath[kind] + '?perPage=-1', scope);
  if (page.items.length !== page.total) throw new Error('Incomplete catalog');
  return page.items;
}

async function checkOrganizer(user: UserProfile, scope: ShoppingRequestScope) {
  const fresh = await api.getSelf(scope);
  if (!scope.isCurrent() || !fresh.canOrganize || fresh.id !== user.id || !fresh.groupId || fresh.groupId !== user.groupId ||
      !fresh.householdId || fresh.householdId !== user.householdId) throw new Error('Organizer changed');
  return fresh;
}

export class ToolPhotoSaveError extends Error {}
export class ToolPhotoShareError extends Error {}
export class ToolNameConflictError extends Error {}
export type ToolSubmission = 'sent' | 'submitted' | 'pending' | 'closed';

async function matchingTools(name: string, scope: ShoppingRequestScope) {
  const key = normalizeToolName(name);
  return (await listCatalog('tools', scope)).filter(tool => tool.name && normalizeToolName(tool.name) === key);
}

async function findUniqueTool(name: string, scope: ShoppingRequestScope) {
  const matches = await matchingTools(name, scope);
  if (matches.length > 1) throw new ToolNameConflictError();
  return matches[0];
}

// Two open editors can save spelling variants before either has reloaded its list.
const pendingToolCreates = new Map<string, Promise<CatalogItem>>();
function findOrCreateTool(name: string, actor: UserProfile, scope: ShoppingRequestScope): Promise<CatalogItem> {
  const key = JSON.stringify([scope.serverUrl, actor.groupId, actor.id, normalizeToolName(name)]);
  const pending = pendingToolCreates.get(key);
  if (pending) return pending;
  const operation = (async () => {
    const existing = await findUniqueTool(name, scope);
    if (existing) return existing;
    let created: CatalogItem;
    try {
      created = await settingsWrite(catalogItem, catalogPath.tools, 'POST', { name }, scope);
    } catch (error) {
      // Mealie 3.17 reports a duplicate slug as 400. Some instances return 409.
      if (!(error instanceof MealieHttpError) || ![400, 409].includes(error.status) || !scope.isCurrent()) throw error;
      const concurrent = await findUniqueTool(name, scope);
      if (!concurrent) throw error;
      created = concurrent;
    }
    clearRecipeFilterOptionsCache();
    return created;
  })().finally(() => pendingToolCreates.delete(key));
  pendingToolCreates.set(key, operation);
  return operation;
}

export async function saveCatalog(kind: CatalogKind, original: CatalogItem | undefined, draft: CatalogDraft, user: UserProfile, scope: ShoppingRequestScope,
  photo?: ToolPhotoChange, destination?: ToolPhotoDestination): Promise<ToolSubmission | undefined> {
  const actor = await checkOrganizer(user, scope);
  const path = original ? catalogPath[kind] + '/' + encodeURIComponent(original.id) : catalogPath[kind];
  const fresh = original ? await settingsRead(catalogItem, path, scope) : undefined;
  if (original && fresh?.id !== original.id) throw new Error('Item changed');
  if ((kind === 'foods' || kind === 'tools') && actor.householdSlug !== user.householdSlug) throw new Error('Household changed');
  const edits = catalogEdits(kind, draft, original && catalogDraft(original, actor.householdSlug), actor.householdSlug, fresh);
  if ((destination || photo) && original && fresh?.name !== original.name && !edits.name) throw new Error('Tool renamed concurrently');
  let id = original?.id;
  let name = draft.name.trim();
  if (kind === 'tools' && !original) {
    const tool = await findOrCreateTool(name, actor, scope);
    id = tool.id;
    name = tool.name || name;
  } else if (Object.keys(edits).length) {
    if (kind === 'tools' && edits.name) {
      const matches = await matchingTools(name, scope);
      if (matches.some(tool => tool.id !== id)) throw new ToolNameConflictError();
    }
    // A new food's photo is stored under the ID Mealie confirms for it.
    if (kind === 'foods' && !original) id = (await settingsWrite(catalogItem, path, 'POST', edits, scope)).id;
    else await settingsVoid(path, original ? 'PUT' : 'POST', { ...fresh, ...edits }, scope);
    clearRecipeFilterOptionsCache();
  }
  if ((kind !== 'tools' && kind !== 'foods') || !scope.isCurrent()) return;
  if (photo !== undefined && id) {
    try { await saveLocalToolPhoto(scope.serverUrl, actor.id, kind === 'foods' ? foodPhotoOwner(id) : id, photo); }
    catch { throw new ToolPhotoSaveError('Local tool photo could not be saved'); }
  }
  if (!destination || !scope.isCurrent()) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), photo && kind === 'tools' ? 45_000 : 15_000);
  const item = { name, language: destination.language };
  try {
    // The CMS takes photos for tools only; a missing food is requested by name and illustrated by an admin.
    if (kind === 'foods') {
      await contributeCatalogueItem(destination.origin, { ...item, kind: 'food', consent: true }, controller.signal);
      return 'sent';
    }
    if (photo) {
      await contributeToolPhoto(destination.origin, { ...item, photoUri: photo.uri }, controller.signal);
      return 'submitted';
    }
    await contributeCatalogueItem(destination.origin, { ...item, kind: 'tool', consent: true }, controller.signal);
    return 'sent';
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'already-illustrated') return;
    if (reason === 'photo-pending') return 'pending';
    if (reason === 'request-closed') return 'closed';
    throw new ToolPhotoShareError(reason);
  } finally { clearTimeout(timeout); }
}

export async function bulkCatalogItems(kind: CatalogKind, ids: string[], user: UserProfile, scope: ShoppingRequestScope,
  onConfirmed: (id: string) => void, labelId?: string) {
  await checkOrganizer(user, scope);
  if (labelId !== undefined && (kind !== 'foods' || !labelId)) throw new Error('Unsupported label assignment');
  for (const id of ids) {
    const path = catalogPath[kind] + '/' + encodeURIComponent(id);
    if (labelId === undefined) {
      await settingsDelete(path, scope);
      if (kind === 'tools' || kind === 'foods') await saveLocalToolPhoto(scope.serverUrl, user.id, kind === 'foods' ? foodPhotoOwner(id) : id, null).catch(() => {});
    }
    else {
      const fresh = await settingsRead(catalogItem, path, scope);
      if (fresh.id !== id) throw new Error('Item changed');
      await settingsVoid(path, 'PUT', { ...fresh, labelId }, scope);
    }
    clearRecipeFilterOptionsCache();
    onConfirmed(id);
  }
}

export async function mergeCatalog(kind: 'foods' | 'units', from: string, into: string, user: UserProfile, scope: ShoppingRequestScope) {
  if (!from || !into || from === into) throw new Error('Invalid merge');
  await checkOrganizer(user, scope);
  await settingsVoid(catalogPath[kind] + '/merge', 'PUT', kind === 'foods' ? { fromFood: from, toFood: into } : { fromUnit: from, toUnit: into }, scope);
  clearRecipeFilterOptionsCache();
}

export async function seedCatalog(kind: 'foods' | 'labels' | 'units', locale: string, user: UserProfile, scope: ShoppingRequestScope) {
  await checkOrganizer(user, scope);
  await settingsVoid('/api/groups/seeders/' + kind, 'POST', { locale }, scope);
  clearRecipeFilterOptionsCache();
}

export function catalogRecipes(kind: OrganizerKind | 'foods', ids: readonly string[], scope: ShoppingRequestScope) {
  const query = new URLSearchParams({ perPage: '-1', orderBy: 'name', orderDirection: 'asc' });
  if (!ids.length) throw new Error('Missing selection');
  for (const id of ids) query.append(kind, id);
  return settingsRead(pageSchema(z.object({ id: z.string(), name: z.string(), slug: z.string() })), '/api/recipes?' + query, scope).then(page => page.items);
}
