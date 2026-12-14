import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { Animated, BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type KeyboardEvent, type ScrollViewInstance } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ModalHeader, type HeaderAction, type HeaderConfirm } from './norish/ModalHeader';
import { AlertHostDepth, AppAlertSurface, useAppAlertSnapshot } from './AppAlertProvider';
import { alertController } from '../lib/appAlert';
import { sheetPortal } from '../lib/sheetPortal';
import { useBackSlide } from '../hooks/useBackSlide';
import { InSheet } from './sheetContext';
import { sheetRoom, SHEET_CARD_MARGIN } from '../lib/sheetRoom';
import { closeSheetRoute, openSheetRoute, sheetRouteGone, sheetRouteShown, type SheetRouteParams } from '../navigation/navigationRef';
import { sheetFloats } from '../navigation/sheetOptions';
import { type ThemeColors, useThemedStyles, corners, layout } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  /** A muted line under the title. */
  subtitle?: string;
  /** Close, a drag down, and Android Back. */
  onClose: () => void;
  /** A second step inside the sheet: the left item goes back to the first one. */
  onBack?: () => void;
  /** Header items on the right, such as Reset, before the confirm. */
  actions?: ReactNode;
  /** The header's confirm, such as Apply: an accent capsule holding while its promise is pending. */
  confirm?: HeaderConfirm;
  /** Other header actions: one an icon button, several folded into one menu. */
  secondary?: readonly HeaderAction[];
  busy?: boolean;
  /** Kept above the scrolling body, such as a search field and its segments. */
  top?: ReactNode;
  /** The body scrolled near its end, or is shorter than the room it has: show the next page. */
  onEndReached?: () => void;
  /** A list: the sheet opens part way and drags up to the top, instead of fitting its content. */
  expand?: boolean;
  scrollRef?: Ref<ScrollViewInstance>;
  children: ReactNode;
}

const END_DISTANCE = 400;
const topInset = initialWindowMetrics?.insets.top ?? 0;
const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;
/** Android draws its own floating card above the navigation bar, as iOS 26 floats its glass sheet. */
const androidCard = Platform.OS === 'android';
/** Before iOS 26 the sheet is attached to the screen's bottom, over the home indicator. */
const attachedIos = Platform.OS === 'ios' && !sheetFloats;
/** What lies under a fitted sheet: Android's card margins, or the gap under iOS 26's floating sheet. */
const underSheet = androidCard ? SHEET_CARD_MARGIN * 2 + bottomInset : sheetFloats ? bottomInset : 0;

/**
 * A native sheet as tall as its content, floating over the whole app (UIKit form sheet / Android
 * bottom sheet). Its content is rendered by the `Sheet` route, so state stays here with the owner.
 */
export default function AppSheet({ visible, title, subtitle, onClose, onBack, actions, confirm, secondary, busy, top, onEndReached, scrollRef, expand = false, children }: Props) {
  const id = useId();
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  // Every render while open hands the sheet the owner's latest content.
  useLayoutEffect(() => {
    if (!visible) return;
    sheetPortal.set(id, {
      content: <SheetLayout title={title} subtitle={subtitle} onClose={onClose} onBack={onBack} actions={actions} confirm={confirm}
        secondary={secondary} busy={busy} top={top} onEndReached={onEndReached} scrollRef={scrollRef} expand={expand}>{children}</SheetLayout>,
      onDismiss: () => latestClose.current(),
      busy,
    });
  });
  // Opened in the same commit as the owner's state, so the sheet starts at once.
  useLayoutEffect(() => {
    if (!visible) return;
    openSheetRoute({ id, expand });
    return () => {
      sheetPortal.release(id);
      closeSheetRoute(id);
    };
    // The detents are chosen when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, id]);
  return null;
}

/** The route that shows an AppSheet's content; it tells the owner when the user drags it away. */
export function SheetScreen({ route, navigation }: NativeStackScreenProps<{ Sheet: SheetRouteParams }, 'Sheet'>) {
  const { id } = route.params;
  const entry = useSyncExternalStore(sheetPortal.subscribe, () => sheetPortal.get(id));
  // Keeps the last content on screen while the sheet slides away.
  const shown = useRef(entry?.content);
  if (entry) shown.current = entry.content;
  // While the owner writes, the sheet stays: no drag down, and Android Back does nothing.
  const busy = Boolean(entry?.busy);
  useEffect(() => { navigation.setOptions({ gestureEnabled: !busy }); }, [navigation, busy]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => Boolean(sheetPortal.get(id)?.busy));
    return () => subscription.remove();
  }, [id]);
  useEffect(() => {
    if (!sheetRouteShown(id, route.key)) navigation.goBack();
    return () => {
      sheetRouteGone(id);
      sheetPortal.dismissed(id);
    };
  }, [id, route.key, navigation]);
  return <SheetSurface expand={route.params.expand}>{shown.current}</SheetSurface>;
}

/** The most room the sheet's content can take: above the keyboard, under the status bar. */
function useSheetRoom(): number {
  const { height } = useWindowDimensions();
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  useEffect(() => {
    const show = (event: KeyboardEvent) => setKeyboardTop(event.endCoordinates.screenY);
    const hide = () => setKeyboardTop(null);
    const subscriptions = Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillChangeFrame', show), Keyboard.addListener('keyboardWillHide', hide)]
      : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)];
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, []);
  return sheetRoom(height, topInset, keyboardTop) - (keyboardTop === null ? underSheet : androidCard ? SHEET_CARD_MARGIN * 2 : 0);
}

/** A sheet is its own native window on iOS: confirmations raised inside it must render here. */
export function SheetSurface({ expand = false, children }: { expand?: boolean; children: ReactNode }) {
  const styles = useThemedStyles(createStyles);
  const host = useId();
  const depth = useContext(AlertHostDepth) + 1;
  const snapshot = useAppAlertSnapshot();
  const request = snapshot.host === host ? snapshot.alert : null;
  const room = useSheetRoom();
  useLayoutEffect(() => alertController.registerHost(host, depth), [host, depth]);
  useEffect(() => () => Keyboard.dismiss(), []);
  return <AlertHostDepth.Provider value={depth}>
    {/* The sheet takes its content's height: nothing here may stretch. A confirmation needs room,
        so the sheet grows while one is shown. */}
    <GestureHandlerRootView style={expand ? styles.fill : request ? { minHeight: Math.min(room, 480) } : styles.fit}>
      <View style={[androidCard && styles.androidCard, expand && styles.fill]}
        accessibilityElementsHidden={Boolean(request)} importantForAccessibility={request ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {request && <AppAlertSurface key={request.id} request={request} />}
    </GestureHandlerRootView>
  </AlertHostDepth.Provider>;
}

/** Close (or Back, inside a second step) on the left, the title in the middle, the sheet's own actions
 * and its confirm on the right; while the owner is `busy` the left item waits. */
export function SheetHeader({ title, subtitle, onClose, onBack, actions, confirm, secondary, busy }:
  Pick<Props, 'title' | 'subtitle' | 'onClose' | 'onBack' | 'actions' | 'confirm' | 'secondary' | 'busy'>) {
  return <ModalHeader title={title} subtitle={subtitle} back={Boolean(onBack)} closable={!busy}
    onClose={() => { Keyboard.dismiss(); (onBack ?? onClose)(); }} actions={actions} confirm={confirm} secondary={secondary} />;
}

/**
 * The header, what stays above the body, then the body: as tall as its content until the sheet
 * runs out of room, then it scrolls. The empty first view keeps react-native-screens from finding
 * the body along the first-child chain and stretching it to the whole sheet, which left an empty
 * band under short content (as Norish does with the same react-native-screens).
 */
export function SheetLayout({ title, subtitle, onClose, onBack, actions, confirm, secondary, busy, top, onEndReached, scrollRef, expand = false, children }: Omit<Props, 'visible'>) {
  const styles = useThemedStyles(createStyles);
  const room = useSheetRoom();
  const { drag, leaving, slideBack } = useBackSlide(onBack ?? onClose, busy, Boolean(onBack));
  const viewport = useRef(0);
  const endReached = useRef(onEndReached);
  endReached.current = onEndReached;
  // An attached sheet, or a list dragged to the top, meets the screen's bottom edge.
  const bottom = 16 + (attachedIos || (expand && Platform.OS === 'ios') ? bottomInset : 0);
  // A list fills the height the user drags it to; any other sheet is as tall as its content.
  return <InSheet.Provider value><Animated.View collapsable={false} pointerEvents={leaving ? 'none' : 'auto'}
    style={[expand ? styles.fill : { maxHeight: room }, { transform: [{ translateX: drag }] }]}>
    <View collapsable={false} />
    <SheetHeader title={title} subtitle={subtitle} onClose={onClose} onBack={onBack ? () => slideBack() : undefined} actions={actions} confirm={confirm}
      secondary={secondary} busy={busy} />
    {top ? <View style={styles.top}>{top}</View> : null}
    <ScrollView style={expand ? styles.fill : styles.body} ref={scrollRef} contentContainerStyle={[styles.bodyContent, { paddingBottom: bottom }]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never" scrollEventThrottle={onEndReached ? 100 : undefined}
      onLayout={({ nativeEvent }) => { viewport.current = nativeEvent.layout.height; }}
      onScroll={onEndReached ? ({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
        if (layoutMeasurement.height + contentOffset.y >= contentSize.height - END_DISTANCE) endReached.current?.();
      } : undefined}
      onContentSizeChange={onEndReached ? (_width, height) => {
        if (height < viewport.current + END_DISTANCE) endReached.current?.();
      } : undefined}>
      {children}
    </ScrollView>
  </Animated.View></InSheet.Provider>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // Without a style the root view takes flex: 1 and would stretch the sheet.
  fit: { flexGrow: 0 },
  fill: { flex: 1 },
  // Android's own floating card, as iOS 26 floats its sheet above the home indicator.
  androidCard: { margin: SHEET_CARD_MARGIN, marginBottom: SHEET_CARD_MARGIN + bottomInset, borderRadius: corners.modal,
    overflow: 'hidden', backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, elevation: 8 },
  top: { gap: 12, paddingHorizontal: layout.screenInset, paddingBottom: 12 },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 16, paddingHorizontal: layout.screenInset, paddingTop: 4 },
});
