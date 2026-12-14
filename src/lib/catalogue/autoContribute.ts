import { useEffect, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import { useCatalogue } from '../../context/CatalogueContext';
import { contributeCatalogueBatch } from './client';
import { createAutoContributor, missingCatalogueItems } from './autoContributeCore';

// The CMS allows five proposals a minute; long lists continue at a slower pace.
const BATCH_PAUSE_MS = 15_000;

const contributor = createAutoContributor(AsyncStorage, async (origin, batch) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try { await contributeCatalogueBatch(origin, { ...batch, consent: true }, controller.signal); }
  finally { clearTimeout(timeout); }
});

/** Proposes the shown foods and utensils that have no image; names only, never Mealie IDs or recipe text. */
export function useAutoContribute(foods: readonly string[], tools: readonly string[]) {
  const { origin, entries, status } = useCatalogue();
  const { i18n } = useTranslation();
  const language = i18n.language.split('-')[0];
  const items = useMemo(() => missingCatalogueItems({ foods, tools }, entries, status), [foods, tools, entries, status]);
  const signature = JSON.stringify(items);
  useEffect(() => {
    if (!origin || !items.length) return;
    let active = true;
    let pause: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      while (active && await contributor.propose(origin, language, items) === 'sent') {
        await new Promise(resolve => { pause = setTimeout(resolve, BATCH_PAUSE_MS); });
      }
    })();
    return () => { active = false; clearTimeout(pause); };
    // The signature stands for items, whose array identity changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, language, signature]);
}
