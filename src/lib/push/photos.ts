import { Asset } from 'expo-asset';
import { Skia, type SkImage } from '@shopify/react-native-skia';
import { z } from 'zod';
import { resolveCatalogueEntry, type CatalogueEntry } from '../../../shared/catalogue-contract/contract';
import { findPhoto } from '../../../shared/catalogue-contract/photoCatalogue';
import { authenticatedAsset } from '../browserTransport';
import { photos } from '../catalogue/bundledPhotos';
import { cachedCatalogueImage } from '../catalogue/imageCache';
import { catalogueIngredientName } from '../catalogue/ingredientName';
import { recipeImageUrl } from '../mealieApi';
import { memberAvatarUrl } from '../memberProfile';
import type { Activity } from './activity';
import type { PushScope } from './client';
import { thumbnail } from './thumbnail';

type Catalogue = { entries: readonly CatalogueEntry[]; origin: string | null };
type Member = { id: string; cacheKey?: string | null };

async function catalogueImage(catalogue: Catalogue, name: string) {
  for (const kind of ['food', 'tool'] as const) {
    const lookup = kind === 'food' ? catalogueIngredientName(name) : name;
    const remote = resolveCatalogueEntry(catalogue.entries, kind, lookup);
    if (catalogue.origin && remote?.image) {
      const file = await cachedCatalogueImage(catalogue.origin + '/media/' + remote.image.hash + '.png').catch(() => undefined);
      if (file) return Skia.Data.fromURI(file);
    }
    const id = findPhoto(kind, lookup);
    if (id) {
      const asset = await Asset.fromModule(photos[id]).downloadAsync();
      if (asset.localUri) return Skia.Data.fromURI(asset.localUri);
    }
  }
}

async function protectedImage(url: string, token: string) {
  const data = await authenticatedAsset(url, token);
  const marker = data.indexOf(';base64,');
  if (marker < 0 || data.length > 4_000_000) return;
  return Skia.Data.fromBase64(data.slice(marker + 8));
}

type ImageWork = ReturnType<typeof protectedImage>;

// Bound each input independently so a missing portrait cannot suppress the main picture.
async function decode(work: ImageWork, timeout: number): Promise<SkImage | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([work, new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), timeout);
    })]);
    if (data) return Skia.Image.MakeImageFromEncoded(data) ?? undefined;
  } catch { return; }
  finally { clearTimeout(timer); }
}

export async function recipeThumbnail(url: string, token: string) {
  const subject = await decode(protectedImage(url, token), 1800);
  try { return thumbnail(subject); }
  finally { subject?.dispose(); }
}

export async function notificationPhoto(scope: PushScope, activity: Activity, user: Member | undefined, catalogue: Catalogue) {
  if (!scope.isCurrent()) return;
  const recipe = z.uuid().safeParse(activity.recipeId).data;
  const item = !recipe && (activity.kind === 'shoppingItemAdded' || activity.kind === 'shoppingItemDeleted')
    ? activity.preview?.name : undefined;
  const [subject, avatar] = await Promise.all([
    recipe ? decode(protectedImage(recipeImageUrl(scope.serverUrl, recipe, undefined, 'tiny'), scope.token), 2000)
      : item ? decode(catalogueImage(catalogue, item), 2000) : undefined,
    user ? decode(protectedImage(memberAvatarUrl(scope.serverUrl, user), scope.token), 1800) : undefined,
  ]);
  try {
    if (scope.isCurrent()) return {
      photo: thumbnail(subject, item ? 'cutout' : 'photo'),
      avatar: thumbnail(avatar, 'avatar'),
    };
  } finally { subject?.dispose(); avatar?.dispose(); }
}
