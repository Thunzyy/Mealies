import { findPhoto, type PhotoKind } from '../../../shared/catalogue-contract/photoCatalogue';
import { resolveCatalogueEntry, type CatalogueEntry } from '../../../shared/catalogue-contract/contract';
import { catalogueIngredientName } from './ingredientName';

/** Whether a named food or tool already has a bundled or published illustration. */
export function catalogueCoverage(kind: PhotoKind, name: string, entries: readonly CatalogueEntry[], status: 'loading' | 'ready' | 'unavailable') {
  const trimmed = name.trim();
  if (!trimmed) return 'unnamed';
  // Foods are looked up like CataloguePhoto does, so coverage matches what the app displays.
  const lookup = kind === 'food' ? catalogueIngredientName(trimmed) : trimmed;
  if (findPhoto(kind, lookup) || resolveCatalogueEntry(entries, kind, lookup)?.image) return 'illustrated';
  return status === 'ready' ? 'missing' : status;
}

export function toolPhotoCoverage(name: string, entries: readonly CatalogueEntry[], status: 'loading' | 'ready' | 'unavailable') {
  return catalogueCoverage('tool', name, entries, status);
}

export type ToolCoverage = ReturnType<typeof catalogueCoverage>;
export interface ToolPhotoDestination { origin: string; language: string }
