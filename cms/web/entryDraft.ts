import { catalogueNameNormalizer, entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import type { Translate } from './i18n';
import type { MessageKey } from './locales/fr';

export const kindLabels = {food:'kind.food',tool:'kind.tool'} satisfies Record<CatalogueEntry['kind'],MessageKey>;

/** Stored with each image for the public catalogue; no longer edited on screen, so it follows the image origin. */
export const defaultLicenses = {photo:'Photo diffusée avec autorisation',ai:'Image générée par IA',illustration:'Illustration du catalogue'} satisfies Record<NonNullable<CatalogueEntry['image']>['provenance'],string>;
/** Keeps a license someone wrote, replaces an empty or default one with the default of the image origin. */
export function licenseFor(provenance:keyof typeof defaultLicenses,current=''):string {
  return !current.trim() || Object.values(defaultLicenses).includes(current) ? defaultLicenses[provenance] : current;
}

export function entryIdFromName(name:string, kind:CatalogueEntry['kind']='food'):string {
  const slug=name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70);
  return /^[a-z][a-z0-9-]+$/.test(slug) ? slug : `${kind==='tool'?'ustensile':'ingredient'}-${slug||'nouveau'}`.slice(0,80);
}
export function cleanEntry(value:CatalogueEntry,t:Translate):CatalogueEntry {
  const translations=Object.fromEntries(Object.entries(value.translations).filter(([,translation])=>translation.label.trim()).map(([language,translation])=>[language,{label:translation.label.trim(),aliases:translation.aliases.map(alias=>alias.trim()).filter(Boolean)}]));
  const firstName=Object.values(translations)[0]?.label;
  if (!firstName) throw new Error(t('draft.nameRequired'));
  const image=value.image && {...value.image,license:licenseFor(value.image.provenance,value.image.license)};
  const result=entrySchema.safeParse({...value,image,id:value.id.trim()||entryIdFromName(firstName,value.kind),translations});
  if (!result.success) throw new Error(t('draft.invalid'));
  return result.data;
}
export function matchesContribution(entry:CatalogueEntry,name:string):boolean {
  const normalize=catalogueNameNormalizer(entry.kind);
  const key=normalize(name);
  return entry.status!=='archived' && Object.values(entry.translations).some(translation=>[translation.label,...translation.aliases].some(alias=>normalize(alias)===key));
}
