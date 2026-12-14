// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/modal-header.tsx,
// licensed under the GNU AGPL-3.0. Changes: the press guard and the secondary layout lifted out of the
// component into plain functions, Lucide icon names instead of SF Symbols, `loading` and a spoken label on the confirm.
import type { AppIconName } from '../components/AppIcon';

/** What a header item runs: a promise holds the item until it settles. */
export type HeaderPress = () => void | Promise<void>;

/** The header's confirm item: a sheet's Apply, an editor's Save. Without `onPress` it is disabled. */
export interface HeaderConfirm {
  label: string;
  /** A promise holds the item until it settles, so a second tap cannot start the action twice. */
  onPress?: HeaderPress;
  disabled?: boolean;
  /** A plain item in the danger colour, such as Delete, in place of the accent capsule. */
  destructive?: boolean;
  /** A spinner beside the label while the owner writes; the item is disabled meanwhile. */
  loading?: boolean;
  /** Spoken instead of the label, such as the full action behind a short one. */
  accessibilityLabel?: string;
}

/** A secondary action in the header: an icon button, or a menu entry where there are several. */
export interface HeaderAction {
  label: string;
  icon: AppIconName;
  onPress: HeaderPress;
  disabled?: boolean;
  /** In the danger colour, as a button or a menu entry. */
  destructive?: boolean;
}

/** A confirm that cannot be pressed: no handler, disabled, or still writing. */
export const confirmOff = (confirm: HeaderConfirm) => !confirm.onPress || Boolean(confirm.disabled) || Boolean(confirm.loading);

/** The header's secondary actions as shown: none, one icon button, or several folded into one menu. */
export function secondaryLayout(secondary: readonly HeaderAction[]):
  { kind: 'none' } | { kind: 'button'; action: HeaderAction } | { kind: 'menu'; actions: readonly HeaderAction[] } {
  if (secondary.length === 0) return { kind: 'none' };
  if (secondary.length === 1) return { kind: 'button', action: secondary[0] };
  return { kind: 'menu', actions: secondary };
}

/**
 * Runs header items one at a time: a press while the last one's action is still pending, or on a
 * disabled item, does nothing. Returns whether the press started the action.
 */
export function createHeaderRunner() {
  let pending = false;
  return (action?: { onPress?: HeaderPress; disabled?: boolean; loading?: boolean }) => {
    if (pending || !action?.onPress || action.disabled || action.loading) return false;
    const result = action.onPress();
    if (result instanceof Promise) {
      pending = true;
      const release = () => { pending = false; };
      result.then(release, release);
    }
    return true;
  };
}
