import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, StyleSheet, Text, View } from 'react-native';
import CloseButton, { HeaderConfirmButton, HeaderIconButton } from './CloseButton';
import ScreenHeading from './ScreenHeading';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { registerBrowserHost, type BrowserHost, type BrowserReply } from '../lib/browserTransport';
import { buildBrowserBootstrap, buildBrowserRequest, isServerUrl, normalizeBrowserServer, type BrowserRequest } from '../lib/browserTransportCore';
import { readBridgeMessage } from '../lib/mealieSchemas';
import { type ThemeColors, useThemedStyles, useTheme, layout, spacing, typography } from '../theme';

type Pending = {resolve: (reply: BrowserReply) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; onProgress?: (block: string) => void};

/** One long-lived WebView owns both interactive Access login and API requests.
 * Keeping the same instance is essential: sharedCookiesEnabled does not imply
 * that React Native fetch has access to WKWebView/Android WebView's cookie jar.
 */
export default function CloudflareSessionProvider({children}: {children: React.ReactNode}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const web = useRef<WebView<object>>(null);
  const serverRef = useRef('');
  const [server, setServer] = useState('');
  const [visible, setVisible] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [notice, setNotice] = useState<'cloudflare.probeFailed' | 'cloudflare.renewNotice' | 'cloudflare.networkNotice' | 'cloudflare.serverNotice' | null>(null);
  // « Full Mealie » is only what the user opened from Settings; a sign-in or renewal keeps its own title.
  const openedByUser = useRef(false);
  const [reloadKey, setReloadKey] = useState(0);
  const ready = useRef(false);
  const afterBrowsing = useRef<(() => void) | undefined>(undefined);
  const sequence = useRef(0);
  const channel = useRef(`mealie-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const queue = useRef<Array<() => void>>([]);
  const pending = useRef(new Map<string, Pending>());
  const login = useRef<{resolve: (token: string) => void; reject: (error: Error) => void} | null>(null);

  const rejectPending = useCallback((message: string) => {
    pending.current.forEach(item => { clearTimeout(item.timer); item.reject(new Error(message)); });
    pending.current.clear(); queue.current = [];
  }, []);

  const close = useCallback(() => {
    setVisible(false);
    const finished = afterBrowsing.current;
    afterBrowsing.current = undefined;
    finished?.();
    if (login.current) {
      const cancellation = new Error(i18n.t('cloudflare.cancelled'));
      cancellation.name = 'AbortError';
      login.current.reject(cancellation);
      login.current = null;
    }
    if (!ready.current) rejectPending(i18n.t('cloudflare.incomplete'));
  }, [rejectPending]);

  // Keep the bridge registered across language changes. Read current translations
  // from the instance inside callbacks instead of re-registering its host.
  useLayoutEffect(() => {
    const activate = (url: string, interactive: boolean) => {
      const normalized = normalizeBrowserServer(url);
      if (serverRef.current !== normalized) {
        rejectPending(i18n.t('cloudflare.serverChanged')); ready.current = false;
        serverRef.current = normalized; setServer(normalized);
        channel.current = `mealie-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      if (interactive) setVisible(true);
    };
    const browserHost: BrowserHost = {
      activate,
      signIn: (url: string) => new Promise<string>((resolve, reject) => {
        login.current?.reject(new Error(i18n.t('cloudflare.newLogin')));
        login.current = {resolve, reject};
        openedByUser.current = false;
        setBrowsing(false);
        setNotice(null);
        activate(url, true);
        // Existing authenticated page: manual Continue probes Mealie's own
        // session. Fresh login is detected from its scoped API response.
      }),
      show: (path?: string, onClose?: () => void) => {
        if (!serverRef.current) return;
        afterBrowsing.current = onClose;
        openedByUser.current = true;
        setBrowsing(true);
        setNotice(null);
        setPageLoading(!ready.current);
        setVisible(true);
        if (path) {
          const target = new URL(path, `${serverRef.current}/`).href;
          if (isServerUrl(target, serverRef.current)) {
            const navigate = () => web.current?.injectJavaScript(`location.href = ${JSON.stringify(target)}; true;`);
            if (ready.current) navigate(); else queue.current.push(navigate);
          }
        }
      },
      reset: () => {
        afterBrowsing.current = undefined;
        rejectPending(i18n.t('cloudflare.sessionClosed'));
        login.current?.reject(new Error(i18n.t('cloudflare.sessionClosed'))); login.current = null;
        ready.current = false;
        // Clear Mealie's UI session in its own origin on explicit app logout.
        // Access is the separate identity session; users may end it in the web UI.
        web.current?.injectJavaScript(`(function(){if(location.origin===${JSON.stringify(new URL(serverRef.current || 'https://localhost').origin)}){document.cookie='mealie.access_token=; Max-Age=0; path=/';document.cookie='auth._token.local=; Max-Age=0; path=/';localStorage.removeItem('auth._token.local');}})(); true;`);
        serverRef.current = ''; setServer(''); setVisible(false);
      },
      request: (request, onProgress, canSend) => new Promise<BrowserReply>((resolve, reject) => {
        const id = String(++sequence.current);
        const full: BrowserRequest = {...request, id};
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(new Error(i18n.t('cloudflare.timeout')));
        }, request.responseType === 'sse' || request.transfer?.kind === 'download' || request.parts?.some(part => part.fileKey) ? 10 * 60_000 : 60_000);
        pending.current.set(id, {resolve, reject, timer, onProgress});
        const send = () => {
          if (!pending.current.has(id)) return;
          try {
            if (canSend && !canSend()) throw new Error(i18n.t('cloudflare.serverChanged'));
            web.current?.injectJavaScript(buildBrowserRequest(serverRef.current, channel.current, full));
          }
          catch (error) { clearTimeout(timer); pending.current.delete(id); reject(error instanceof Error ? error : new Error(i18n.t('cloudflare.sendFailed'))); }
        };
        if (ready.current) send(); else queue.current.push(send);
      }),
    };
    let unregister = registerBrowserHost(browserHost);
    // Android may tear down and rebuild React roots while this provider stays mounted;
    // re-asserting the bridge on every return to the foreground keeps sign-in available.
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') unregister = registerBrowserHost(browserHost);
    });
    return () => { foreground.remove(); unregister(); rejectPending(i18n.t('cloudflare.browserClosed')); };
  }, [rejectPending]);

  useLayoutEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => subscription.remove();
  }, [visible, close]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = readBridgeMessage(event.nativeEvent.data, event.nativeEvent.url, serverRef.current, channel.current);
      if (!data) return;
      if (data.type === 'ready') {
        ready.current = true;
        setPageLoading(false);
        const callbacks = queue.current.splice(0); callbacks.forEach(send => send());
      } else if (data.type === 'token' && login.current) {
        login.current.resolve(data.token); login.current = null; setVisible(false);
      } else if (data.type === 'probe-failed' && login.current) setNotice('cloudflare.probeFailed');
      // The server itself is down: nothing to renew, no window to open; the failed request reports it.
      else if (data.type === 'server-unavailable') setNotice('cloudflare.serverNotice');
      else if (data.type === 'access-required') {
        openedByUser.current = false;
        ready.current = false; setVisible(true); setBrowsing(false);
        setNotice('cloudflare.renewNotice');
        web.current?.reload();
      } else if ('id' in data) {
        const item = pending.current.get(data.id); if (!item) return;
        if (data.type === 'progress') { item.onProgress?.(data.block); return; }
        clearTimeout(item.timer); pending.current.delete(data.id);
        if (data.type === 'response') item.resolve(data);
        else item.reject(new Error(data.message));
      }
    } catch { /* Unrelated page messages are never interpreted as commands. */ }
  };

  return <View style={styles.root}>
    {children}
    {server ? <View
      style={[styles.overlay, {paddingTop: insets.top, paddingBottom: insets.bottom}, !visible && styles.hidden]}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      <>
        {/* The long-lived browser bridge is a full-screen surface, never a card or a remounted modal. */}
        <ScreenHeading variant="modal" title={t(browsing ? 'cloudflare.webTitle' : 'cloudflare.signInTitle')}
          style={styles.heading}
          leading={<CloseButton small onPress={close} />}
          actions={<View style={styles.browserActions}>
            <HeaderIconButton small label={t('common.reload')} icon="refresh"
              onPress={() => { setNotice(null); ready.current = false; setReloadKey(k => k + 1); }} />
            <HeaderConfirmButton small label={t(login.current ? 'cloudflare.validate' : 'cloudflare.returnToApp')}
              onPress={() => {
                if (login.current) web.current?.injectJavaScript(`if(window.__mealieMobileProbe) window.__mealieMobileProbe(); true;`);
                else close();
              }} />
          </View>} />
        {notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{t(notice)}</Text>}
        {pageLoading && <ActivityIndicator color={colors.primary} />}
      </>
      <WebView<object>
        key={`${server}-${reloadKey}`}
        ref={web}
        style={styles.web}
        source={{uri: `${server}/`}}
        originWhitelist={['https://*']}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        domStorageEnabled
        onMessage={handleMessage}
        injectedJavaScriptBeforeContentLoaded={buildBrowserBootstrap(server, channel.current)}
        injectedJavaScript={buildBrowserBootstrap(server, channel.current)}
        onShouldStartLoadWithRequest={request => request.url.startsWith('https://')}
        onLoadStart={event => {
          ready.current = false; setPageLoading(true);
          if (!isServerUrl(event.nativeEvent.url, serverRef.current)) {
            setVisible(true); setBrowsing(false);
          }
        }}
        onLoadProgress={event => { if (event.nativeEvent.progress >= 1) setPageLoading(false); }}
        onLoadEnd={event => {
          setPageLoading(false);
          if (isServerUrl(event.nativeEvent.url, serverRef.current) && !login.current && openedByUser.current) {
            setBrowsing(true);
          }
          web.current?.injectJavaScript(buildBrowserBootstrap(server, channel.current));
        }}
        onError={() => { setPageLoading(false); setNotice('cloudflare.networkNotice'); rejectPending(i18n.t('cloudflare.networkError')); }}
      />
    </View> : null}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {flex: 1},
  overlay: {...StyleSheet.absoluteFill, zIndex: 9999, elevation: 40, backgroundColor: colors.background},
  // Preserve the real viewport even while the API bridge is hidden. A 1×1
  // initial layout makes Android WebView retain an unusable page scale.
  hidden: {opacity: 0},
  heading: { paddingLeft: layout.cardGap, paddingRight: spacing.sm, paddingTop: spacing.xs, paddingBottom: spacing.sm, gap: spacing.sm },
  browserActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end',
    padding: spacing.xs, gap: spacing.sm },
  notice: {color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20, paddingHorizontal: layout.screenInset, paddingBottom: spacing.sm},
  web: {flex: 1},
});
