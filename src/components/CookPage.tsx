import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { sheetPortal } from '../lib/sheetPortal';
import { closeSheetRoute, openCookRoute, sheetRouteGone, sheetRouteShown, type SheetRouteParams } from '../navigation/navigationRef';

/** Keep the countdown on the recipe, but render the guide in the root stack.
 * A separate native Modal would cover any AppSheet opened from the guide. */
export default function CookPage({ visible, onClose, children }: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  useLayoutEffect(() => {
    if (visible) sheetPortal.set(id, { content: children, onDismiss: onClose });
  });
  useLayoutEffect(() => {
    if (!visible) return;
    openCookRoute(id);
    return () => {
      sheetPortal.release(id);
      closeSheetRoute(id);
    };
  }, [visible, id]);
  return null;
}

export function CookScreen({ route, navigation }: NativeStackScreenProps<{ Cook: SheetRouteParams }, 'Cook'>) {
  const { id } = route.params;
  const entry = useSyncExternalStore(sheetPortal.subscribe, () => sheetPortal.get(id));
  const shown = useRef(entry?.content);
  if (entry) shown.current = entry.content;
  useEffect(() => {
    if (!sheetRouteShown(id, route.key)) navigation.goBack();
    return () => {
      sheetRouteGone(id);
      sheetPortal.dismissed(id);
    };
  }, [id, navigation, route.key]);
  return shown.current ?? null;
}
