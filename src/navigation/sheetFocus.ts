import { useCallback, useRef, type EffectCallback } from 'react';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { sheetOpenOver } from './navigationRef';

/**
 * A screen's own sheet is a route above it, so opening one blurs the screen and closing it
 * focuses it again. These treat that screen as still focused: its drafts survive, its writes still
 * report, and closing the sheet does not reload the page.
 */
export function useFocusedBesideSheets(): () => boolean {
  const navigation = useNavigation();
  const { key } = useRoute();
  return useCallback(() => navigation.isFocused() || sheetOpenOver(key), [navigation, key]);
}

type Cleanup = ReturnType<EffectCallback> & (() => void) | undefined;

/** useFocusEffect, except that the screen's own sheet neither cleans it up nor runs it again. */
export function useFocusEffectBesideSheets(effect: EffectCallback): void {
  const { key } = useRoute();
  const kept = useRef<{ effect: EffectCallback; cleanup: Cleanup } | null>(null);
  useFocusEffect(useCallback(() => {
    const resumed = kept.current;
    kept.current = null;
    let cleanup: Cleanup;
    if (resumed && resumed.effect === effect) cleanup = resumed.cleanup;
    else {
      resumed?.cleanup?.();
      cleanup = effect() || undefined;
    }
    return () => {
      if (sheetOpenOver(key)) { kept.current = { effect, cleanup }; return; }
      cleanup?.();
    };
  }, [effect, key]));
}
