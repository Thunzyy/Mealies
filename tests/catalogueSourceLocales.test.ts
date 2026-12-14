import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const LOCALES = ['ar', 'bn', 'de', 'en', 'es', 'fr', 'hi', 'pt', 'ru', 'ur', 'zh'];
const KEYS = ['title', 'public', 'custom', 'address', 'save', 'invalid', 'unreachable', 'emptyTitle', 'emptyMessage', 'useAnyway', 'saveFailed'] as const;

const EXACT = {
  fr: {
    title: 'Source des images', public: 'Banque publique', custom: 'Mon CMS', address: 'Adresse du CMS', save: 'Enregistrer',
    invalid: 'Adresse invalide. Utilisez une adresse https.',
    unreachable: 'Ce CMS ne répond pas ou ne publie pas de catalogue valide.',
    emptyTitle: 'Aucune image publiée',
    emptyMessage: "Ce CMS n'a encore publié aucune image. Seules les photos intégrées à l'app seront affichées.",
    useAnyway: 'Utiliser quand même', saveFailed: "Impossible d'enregistrer la source.",
  },
  en: {
    title: 'Image source', public: 'Public image bank', custom: 'My CMS', address: 'CMS address', save: 'Save',
    invalid: 'Invalid address. Use an https address.',
    unreachable: 'This CMS did not answer with a valid catalogue.',
    emptyTitle: 'No images published',
    emptyMessage: 'This CMS has not published any images yet. Only the photos built into the app will be shown.',
    useAnyway: 'Use anyway', saveFailed: 'Could not save the source.',
  },
} as const satisfies Record<'fr' | 'en', Record<(typeof KEYS)[number], string>>;

const copySchema = z.object(Object.fromEntries(KEYS.map(key => [key, z.string().trim().min(1)])));
const load = (locale: string) => JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8')).settings?.catalogueSource ?? {};

for (const locale of LOCALES) {
  test(`${locale} has the catalogue source strings`, () => {
    const copy = copySchema.parse(load(locale));
    if (locale === 'fr' || locale === 'en') assert.deepEqual(copy, EXACT[locale]);
  });
}
