import { useContext, useId, useLayoutEffect, useRef } from 'react';
import { Modal, Platform, StyleSheet, View, type ModalProps } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import PageEntrance from './PageEntrance';
import { alertController } from '../lib/appAlert';
import { AlertHostDepth, AppAlertSurface, useAppAlertSnapshot } from './AppAlertProvider';

/** Modal-compatible host: alerts stay inside this native window on iOS and Android. */
export default function AppModal({ children, visible = true, onRequestClose, onDismiss, page, ...props }: ModalProps & { page?: boolean }) {
  const host = useId();
  const depth = useContext(AlertHostDepth) + 1;
  const snapshot = useAppAlertSnapshot();
  const request = snapshot.host === host ? snapshot.alert : null;
  const unregister = useRef<(() => void) | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const release = () => {
    unregister.current?.();
    unregister.current = null;
  };

  useLayoutEffect(() => {
    if (visible && !unregister.current) unregister.current = alertController.registerHost(host, depth);
    if (!visible && Platform.OS !== 'ios') release();
  }, [host, depth, visible]);
  useLayoutEffect(() => release, []);

  // Slide page content independently of native dismissal and alert handoff.
  return <Modal {...props} animationType="none" visible={visible} onDismiss={() => {
    // Do not present a transferred root notice while UIKit still dismisses
    // this window. Android releases synchronously because it has no event.
    if (!visibleRef.current) release();
    onDismiss?.();
  }} onRequestClose={event => {
    if (request) alertController.dismiss(request.id);
    else onRequestClose?.(event);
  }}>
    <AlertHostDepth.Provider value={depth}>
      <GestureHandlerRootView style={styles.root}>
        {/* Native windows have their own frame; navigator insets may be zero. */}
        <SafeAreaProvider>
        <View style={styles.root} accessibilityElementsHidden={Boolean(request)} importantForAccessibility={request ? 'no-hide-descendants' : 'auto'}>
          {page ? <PageEntrance>{children}</PageEntrance> : children}
        </View>
        {request && <AppAlertSurface key={request.id} request={request} />}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </AlertHostDepth.Provider>
  </Modal>;
}

const styles = StyleSheet.create({ root: { flex: 1 } });
