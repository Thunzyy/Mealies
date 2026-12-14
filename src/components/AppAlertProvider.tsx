import { createContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, findNodeHandle, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextInstance } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Card } from 'heroui-native/card';
import ActionButton from './ActionButton';
import CloseButton from './CloseButton';
import { alertController } from '../lib/appAlert';
import { ROOT_ALERT_HOST, canDismissAlert, type AlertRequest, type AppAlertButton } from '../lib/alertController';
import { useThemedStyles, layout, modalSurface, typography, type ThemeColors } from '../theme';

export const AlertHostDepth = createContext(0);

export function useAppAlertSnapshot() {
  return useSyncExternalStore(alertController.subscribe, alertController.getSnapshot, alertController.getSnapshot);
}

export default function AppAlertProvider({ children }: { children: ReactNode }) {
  const snapshot = useAppAlertSnapshot();
  const request = snapshot.host === ROOT_ALERT_HOST ? snapshot.alert : null;
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const afterDismiss = useRef<(() => void) | null>(null);
  useEffect(() => () => alertController.clear(), []);

  const dispatch = (callback: () => void) => {
    if (Platform.OS !== 'ios') { callback(); return; }
    afterDismiss.current = callback;
  };
  const finish = (index?: number) => {
    if (!request || closingRef.current || (index === undefined && !canDismissAlert(request))) return;
    // Keep the menu visible when a disabled action receives a stale tap.
    if (index !== undefined && request.buttons[index]?.disabled) return;
    // iOS must finish dismissing this native window before a callback opens a
    // camera, share sheet or another modal. Android does not emit onDismiss.
    if (Platform.OS === 'ios') { closingRef.current = true; setClosing(true); }
    if (index === undefined) alertController.dismiss(request.id, dispatch);
    else alertController.choose(request.id, index, dispatch);
  };

  return <>
    <View style={styles.root} accessibilityElementsHidden={Boolean(request)} importantForAccessibility={request ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
    <Modal visible={Boolean(request) && !closing} transparent animationType="none" statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => finish()} onDismiss={() => {
        const callback = afterDismiss.current;
        afterDismiss.current = null;
        closingRef.current = false;
        setClosing(false);
        callback?.();
      }}>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
        {request && <AppAlertSurface key={request.id} request={request} onChoose={finish} onDismiss={() => finish()} />}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  </>;
}

/** Rendered in the same native window as its caller, never in a second portal. */
export function AppAlertSurface({ request, onChoose, onDismiss }: { request: AlertRequest; onChoose?: (index: number) => void; onDismiss?: () => void }) {
  const themedStyles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [availableHeight, setAvailableHeight] = useState<number>();
  const heading = useRef<TextInstance>(null);
  const dismissible = canDismissAlert(request);
  const menu = request.options.presentation === 'menu';
  const buttons: readonly AppAlertButton[] = request.buttons.length ? request.buttons : [{ text: t('common.ok') }];
  // Short confirmations (Cancel / Delete) read as one decision when the
  // choices sit side by side; longer lists keep the stacked rows.
  const inline = !menu && buttons.length === 2 && buttons.every(button => !button.icon);
  // A lone acknowledgement (OK) is centered like a button, not left-aligned like a menu row.
  const single = !menu && buttons.length === 1;
  const confirmIndex = inline ? buttons.findIndex(button => button.style !== 'cancel') : -1;
  const dismiss = onDismiss ?? (() => alertController.dismiss(request.id));

  useEffect(() => {
    Keyboard.dismiss();
    const timer = setTimeout(() => {
      const target = findNodeHandle(heading.current);
      if (target) AccessibilityInfo.setAccessibilityFocus(target);
    }, 100);
    return () => clearTimeout(timer);
  }, [request.id]);

  return <View style={themedStyles.overlay} accessibilityViewIsModal importantForAccessibility="yes">
    <Pressable style={[themedStyles.scrim, menu && themedStyles.menuScrim]} onPress={dismissible ? dismiss : undefined} accessible={false} />
    <View style={[themedStyles.position, menu && themedStyles.menuPosition, { paddingTop: insets.top + (menu ? 8 : 24), paddingBottom: insets.bottom + 24 }]} pointerEvents="box-none">
      <View style={[themedStyles.viewport, menu && themedStyles.menuViewport]} pointerEvents="box-none"
        onLayout={({ nativeEvent }) => setAvailableHeight(nativeEvent.layout.height)}>
      <Card className="shadow-none" background={null}
        style={[themedStyles.card, menu && themedStyles.menuCard, availableHeight !== undefined && { maxHeight: availableHeight }]}>
        {/* A menu without a title is a plain list of choices; its Cancel row and the backdrop close it. */}
        {menu && !request.title.trim() ? null : <View style={menu ? themedStyles.menuHeader : themedStyles.header}>
          <Text ref={heading} accessibilityRole="header" style={menu ? themedStyles.menuTitle : themedStyles.title}>{request.title}</Text>
          {dismissible && <CloseButton onPress={dismiss} />}
        </View>}
        <ScrollView showsVerticalScrollIndicator={false} style={themedStyles.scroll} contentContainerStyle={[themedStyles.scrollContent, menu && themedStyles.menuScrollContent]} keyboardShouldPersistTaps="handled">
          {request.message ? <Text style={themedStyles.message}>{request.message}</Text> : null}
          <View style={[themedStyles.actions, menu && themedStyles.menuActions, inline && themedStyles.inlineActions]}>
            {buttons.map((button, index) => <View key={`${request.id}-${index}`}
              style={inline ? themedStyles.inlineAction
                : menu && button.style === 'destructive' && index > 0 && buttons[index - 1]?.style !== 'destructive' ? themedStyles.destructiveGroup : undefined}>
              <ActionButton
              label={button.text || t('common.ok')}
              icon={button.icon} disabled={button.disabled} selected={button.selected}
              appearance={inline || single ? 'pill' : 'row'} tone={button.style === 'destructive' ? 'danger' : 'default'}
              primary={inline ? index === confirmIndex
                : !menu && button.style !== 'cancel' && button.style !== 'destructive' && buttons.filter(item => item.style !== 'cancel').length === 1}
              onPress={() => onChoose ? onChoose(index) : alertController.choose(request.id, index)} />
            </View>)}
          </View>
        </ScrollView>
      </Card>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({ root: { flex: 1 } });
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000 },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0, 0, 0, 0.56)' },
  position: { flex: 1, justifyContent: 'center', paddingHorizontal: layout.screenInset },
  viewport: { flex: 1, justifyContent: 'center' },
  card: { ...modalSurface(colors), width: '100%', maxWidth: 480, maxHeight: '100%', alignSelf: 'center', padding: 20, gap: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, marginTop: -8, marginRight: -8, marginBottom: 12 },
  title: { flex: 1, fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { gap: 20, paddingBottom: 2 },
  message: { fontSize: typography.size.lg, lineHeight: 25, color: colors.textSecondary },
  actions: { gap: 12, alignItems: 'stretch' },
  // Wraps to a stack when large text no longer fits two buttons per line.
  inlineActions: { flexDirection: 'row', flexWrap: 'wrap' },
  inlineAction: { flexGrow: 1, flexBasis: 128 },
  menuScrim: { backgroundColor: 'rgba(0, 0, 0, 0.24)' },
  menuPosition: { paddingHorizontal: layout.screenInset, justifyContent: 'flex-start' },
  menuViewport: { justifyContent: 'flex-start' },
  menuCard: { maxWidth: 340, alignSelf: 'flex-end', padding: 12 },
  menuHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, paddingLeft: 12, marginBottom: 6 },
  menuTitle: { flex: 1, fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  menuScrollContent: { gap: 8 },
  menuActions: { gap: 2 },
  destructiveGroup: { marginTop: 6, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
