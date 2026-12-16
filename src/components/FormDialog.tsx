import { SettingsAppearance } from './settings/settingsAppearance';
import { Fragment, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Keyboard, PanResponder, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Dialog } from 'heroui-native/dialog';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import PageEntrance from './PageEntrance';
import { ModalHeader, type HeaderConfirm } from './controls/ModalHeader';
import CloseButton from './CloseButton';
import SafeKeyboardAvoidingView from './SafeKeyboardAvoidingView';
import { AlertHostDepth, AppAlertSurface, useAppAlertSnapshot } from './AppAlertProvider';
import { alertController } from '../lib/appAlert';
import { AuthContext, useAuth } from '../context/AuthContext';
import { CatalogueContext, useCatalogue } from '../context/CatalogueContext';
import { useBackSlide } from '../hooks/useBackSlide';
import { type ThemeColors, useThemedStyles, layout, modalSurface, typography } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  confirm?: HeaderConfirm;
  onClose: () => void;
  busy?: boolean;
  /** Fill the safe, keyboard-aware viewport instead of a centered card. */
  fullScreen?: boolean;
  /** Let a child such as FlatList own the scrolling area beneath the header. */
  contentScroll?: boolean;
  /** Actions kept visible below the scrolling content. */
  footer?: ReactNode;
  footerLayout?: 'row' | 'singleAction';
  /** A line above the footer; off where the form already ends cleanly. */
  footerDivider?: boolean;
  /** Shows a back control before the title, for a sub-view inside the same window. */
  onBack?: () => void;
  /** Settings sub-page: back chevron, swipe right to go back, full-width borderless footer. */
  page?: boolean;
  /** A page also offers a cross that closes it at once, e.g. from any step of a guided setup. */
  showClose?: boolean;
  /** A page follows a right swipe back; false lets the content own horizontal swipes (a step pager). */
  swipeBack?: boolean;
  /** Called when the scrolling content nears its end, or is too short to scroll, to show more of a long list. */
  onEndReached?: () => void;
  /**
   * The page opens iOS native modals (photo source sheet, photo library, camera, file picker).
   * On iOS HeroUI draws dialogs in a FullWindowOverlay, above native modals, which would then
   * open behind the page; this draws it in the app's own view tree instead.
   */
  nativePickers?: boolean;
  /** Render within MainTabs so a native AppSheet stays above this page. */
  belowSheet?: boolean;
  children: ReactNode;
}

const END_DISTANCE = 600;

export default function FormDialog({ visible, title, confirm, onClose, busy, fullScreen = false, contentScroll = true, footer, footerLayout: footerLayoutProp, footerDivider = true, onBack, page = false, showClose = false, swipeBack = true, onEndReached, nativePickers = false, belowSheet = false, children }: Props) {
  if (page) fullScreen = true;
  const footerLayout = footerLayoutProp ?? (page ? 'singleAction' : 'row');
  const styles = useThemedStyles(createStyles);
  // HeroUI mounts the portal above the authenticated app and its catalogue.
  const account = useAuth();
  const catalogue = useCatalogue();
  const insets = useSafeAreaInsets();
  const [availableHeight, setAvailableHeight] = useState<number>();
  const { t } = useTranslation();
  // On iOS the HeroUI portal is a full-window overlay drawn above the root alert
  // window, so confirmations raised from this dialog must render inside it.
  const host = useId();
  const depth = useContext(AlertHostDepth) + 1;
  const snapshot = useAppAlertSnapshot();
  const alert = visible && snapshot.host === host ? snapshot.alert : null;
  useLayoutEffect(() => visible ? alertController.registerHost(host, depth) : undefined, [host, depth, visible]);
  useEffect(() => {
    if (!visible) return;
    return () => Keyboard.dismiss();
  }, [visible]);
  const close = () => {
    if (busy) return;
    Keyboard.dismiss();
    onClose();
  };
  const back = () => { if (busy) return; if (onBack) onBack(); else close(); };
  // Infinite lists: the latest callback, and the scroll view's measured height.
  const endReached = useRef(onEndReached);
  endReached.current = onEndReached;
  const scrollHeight = useRef(0);
  // Swipe right to go back. React Native's responder system is used because
  // gesture-handler pans never activate inside HeroUI's iOS full-window overlay.
  // The whole page follows a swipe, uncovering the screen underneath.
  const reveal = fullScreen;
  const Entrance = fullScreen ? PageEntrance : Fragment;
  // The nutrition setup pager owns its own horizontal transition.
  const { drag, leaving, width, reduced: reducedMotion, slideBack: finishBack } = useBackSlide(back, busy, page && visible && swipeBack);
  const slideBack = () => finishBack();
  const latest = useRef({ page, reducedMotion, busy, leaving });
  latest.current = { page, reducedMotion, busy, leaving };
  const swipe = useMemo(() => {
    const horizontal = (dx: number, dy: number) => latest.current.page && !latest.current.leaving && !latest.current.busy && dx > 14 && dx > Math.abs(dy) * 2;
    const reset = () => Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => horizontal(g.dx, g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => { if (!latest.current.reducedMotion) drag.setValue(Math.max(0, g.dx)); },
      onPanResponderRelease: (_, g) => {
        const current = latest.current;
        if (current.busy || !(g.dx > 90 || (g.dx > 30 && g.vx > 0.5))) { reset(); return; }
        finishBack(true);
      },
      onPanResponderTerminate: reset,
    });
  }, [drag, finishBack]);
  // HeroUI keeps an empty root View beside the portal. In a stack with gap it would
  // shift every row below the page's opener for the duration of the transition.
  return <Dialog style={styles.portalAnchor} isOpen={visible} onOpenChange={open => {
    if (open) return;
    // Android Back answers the confirmation first, as it does for AppModal.
    if (alert) alertController.dismiss(alert.id);
    else if (page) slideBack();
    else close();
  }}>
    <Dialog.Portal hostName={belowSheet ? 'tab-pages' : undefined} unstable_accessibilityContainerViewIsModal disableFullWindowOverlay={nativePickers} style={fullScreen ? styles.fullScreenPortal : undefined}>
      <AlertHostDepth.Provider value={depth}>
      {/* A page dims the screen beneath only while it slides over it, as a stack screen does. */}
      {reveal ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pageDim,
        { opacity: drag.interpolate({ inputRange: [0, Math.max(1, width)], outputRange: [1, 0], extrapolate: 'clamp' }) }]} />
        : <Dialog.Overlay variant="default" isCloseOnPress={!busy} />}
      <Entrance {...(fullScreen ? { nested: Boolean(onBack) && swipeBack, animateReturn: false } : {})}>
      <Animated.View pointerEvents={leaving ? 'none' : 'box-none'} style={[styles.slide, reveal && { transform: [{ translateX: drag }] }]}>
      <SafeKeyboardAvoidingView behavior="padding" pointerEvents="box-none" bottomInset={insets.bottom + (fullScreen ? 0 : 16)}
        accessibilityElementsHidden={Boolean(alert)} importantForAccessibility={alert ? 'no-hide-descendants' : 'auto'}
        style={[styles.position, fullScreen && styles.fullScreenPosition, page && styles.pageBackground,
          fullScreen && { paddingLeft: insets.left, paddingRight: insets.right },
          { paddingTop: insets.top + (fullScreen ? 0 : 16) }]}>
        <View style={[styles.viewport, fullScreen && styles.fullScreenViewport]} pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setAvailableHeight(nativeEvent.layout.height)}>
          {/* HeroUI wraps Content in unbounded gesture views. Use the measured
              keyboard-safe viewport and reserve vertical gestures for scrolling. */}
          <Dialog.Content isSwipeable={false} animation={reveal ? 'disabled' : undefined}
            style={[styles.content, fullScreen && styles.fullScreenContent, page && styles.pageContent, page && styles.pageBackground,
              availableHeight !== undefined && { maxHeight: availableHeight },
              fullScreen && availableHeight !== undefined && { height: availableHeight }]}
            accessibilityViewIsModal>
            {/* Inside Content: HeroUI's portal gesture root lives there, outside it the pan never fires.
                A page moves Content's padding here so a swipe starting at the screen edge is caught too. */}
            <Animated.View {...(page && swipeBack ? swipe.panHandlers : {})}
              onTouchEnd={page ? event => {
                const input = TextInput.State.currentlyFocusedInput();
                if (input && event.target !== input) Keyboard.dismiss();
              } : undefined}
              style={[styles.body, fullScreen && styles.fullBody, page && styles.pageBody]}>
            {confirm ? <View style={styles.editorHeader}>
              <ModalHeader title={title} closable={!busy} onClose={close} confirm={confirm} />
            </View> : <View style={styles.header}>
              {(onBack || page) && <ActionButton label={t('common.back')} icon="chevron-left" compact disabled={busy} onPress={page ? slideBack : back} />}
              <Dialog.Title style={[styles.title, page && styles.pageTitle]}>{title}</Dialog.Title>
              {!page && <CloseButton disabled={busy} onPress={close} />}
              {/* Balances the back button so the page title sits in the middle. */}
              {page && (showClose ? <CloseButton disabled={busy} onPress={close} />
                : <View style={styles.headerSpacer} />)}
            </View>}
            <SettingsAppearance.Provider value={page}><AuthContext.Provider value={account}><CatalogueContext.Provider value={catalogue}>
            {contentScroll ? <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={page ? "on-drag" : "none"} style={[styles.scroll, fullScreen && styles.fullScreenScroll]} contentContainerStyle={styles.fields}
              scrollEventThrottle={onEndReached ? 100 : undefined}
              onLayout={({ nativeEvent }) => { scrollHeight.current = nativeEvent.layout.height; }}
              onScroll={onEndReached ? ({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
                if (layoutMeasurement.height + contentOffset.y >= contentSize.height - END_DISTANCE) endReached.current?.();
              } : undefined}
              onContentSizeChange={onEndReached ? (_width, height) => {
                if (scrollHeight.current && height < scrollHeight.current + END_DISTANCE) endReached.current?.();
              } : undefined}>
              {children}
            </ScrollView> : <View style={[styles.fields, styles.listBody]}>{children}</View>}
            {footer ? <View style={[styles.footer, footerLayout === 'singleAction' && styles.singleActionFooter, page && styles.pageFooter, !footerDivider && styles.pageFooter]}>{footer}</View> : null}
            </CatalogueContext.Provider></AuthContext.Provider></SettingsAppearance.Provider>
            </Animated.View>
          </Dialog.Content>
        </View>
      </SafeKeyboardAvoidingView>
      </Animated.View>
      </Entrance>
      {alert && <AppAlertSurface key={alert.id} request={alert} />}
      </AlertHostDepth.Provider>
    </Dialog.Portal>
  </Dialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  portalAnchor: { position: 'absolute' },
  fullScreenPortal: { padding: 0, zIndex: 2 }, // Above the floating tab bar inside MainTabs.
  slide: { flex: 1 },
  pageDim: { backgroundColor: colors.shadow },
  body: { flexShrink: 1, minHeight: 0 }, fullBody: { flex: 1 },
  position: { flex: 1, width: '100%', paddingHorizontal: layout.screenInset, justifyContent: 'center' },
  fullScreenPosition: { paddingHorizontal: 0, backgroundColor: colors.surface },
  viewport: { flex: 1, justifyContent: 'center' },
  // A full page stays anchored at the top. iOS resizes the keyboard as its suggestion bar
  // comes and goes while typing; the height measured below lags one frame behind, and a
  // centered page would jump up and down by half the difference on each keystroke.
  fullScreenViewport: { justifyContent: 'flex-start' },
  content: { ...modalSurface(colors), width: '100%', maxWidth: 520, maxHeight: '100%', alignSelf: 'center', padding: 20 },
  fullScreenContent: { maxWidth: '100%', borderRadius: 0, borderWidth: 0, boxShadow: 'none' },
  pageBackground: { backgroundColor: colors.background },
  pageContent: { padding: 0 },
  pageBody: { paddingHorizontal: layout.screenInset, paddingTop: 12, paddingBottom: 16, backgroundColor: colors.background },
  editorHeader: { marginBottom: 16 },
  header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  title: { flex: 1, fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  pageTitle: { textAlign: 'center', fontSize: 17, fontWeight: '600' },
  headerSpacer: { width: layout.touchTarget },
  scroll: { flexGrow: 0, flexShrink: 1 },
  fullScreenScroll: { flexGrow: 1 },
  listBody: { flex: 1, minHeight: 0 },
  fields: { gap: 16, paddingBottom: 4 },
  footer: { flexShrink: 0, flexDirection: 'row', gap: 8, paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderTopColor: colors.border },
  singleActionFooter: { flexDirection: 'column', alignItems: 'stretch', borderTopWidth: 0, marginTop: 0 },
  pageFooter: { borderTopWidth: 0, marginTop: 0 },
});
