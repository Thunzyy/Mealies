import * as Haptics from 'expo-haptics';

/** A light tap: a carried row enters another group. */
export function lightImpact() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** A firmer tap: a row is lifted, or a drop is kept. */
export function mediumImpact() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}
