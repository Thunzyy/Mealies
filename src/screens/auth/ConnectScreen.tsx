import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle } from 'react-native-reanimated';
import { AppAlert as Alert } from '../../lib/appAlert';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import {
  login, validateSession, getServerUrl, saveAccount, getSavedAccounts,
  getSavedProxyHeadersForServer, saveProxyHeadersForServer, removeSavedProxyHeadersForServer, getAppInfo,
} from '../../lib/mealieApi';
import type { SavedAccount, ProxyHeader, AppInfo, AuthTokenKind } from '../../lib/mealieApi';
import { signInWithBrowser } from '../../lib/browserTransport';
import { normalizeBrowserServer } from '../../lib/browserTransportCore';
import { connectOptions, isCompleteServerAddress, normalizeServerUrl, startingInputs, type ConnectOptions, type SignInMethod } from '../../lib/connectStep';
import { useKeyboardLift } from '../../hooks/useKeyboardLift';
import ActionButton from '../../components/ActionButton';
import AppIcon from '../../components/AppIcon';
import FormField from '../../components/FormField';
import HelpPopover from '../../components/HelpPopover';
import OidcLoginModal from '../../components/OidcLoginModal';
import ConnectSignInStep from './ConnectSignInStep';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type ThemeColors, useThemedStyles, useTheme, fieldSurface, groupedRow, layout, spacing } from '../../theme';

const APP_LOGO = require('../../../assets/brand/app-logo.png');
const STEP_ENTER = FadeIn.duration(220);
// A pause this long after a complete address opens the sign-in step without pressing Connect.
const ADDRESS_PAUSE_MS = 600;

/** Sign-in in two steps: the server address first, then, as soon as it is complete, the sign-in method for that server. */
export default function ConnectScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { signIn } = useAuth();
  // The Connect bar rides on the keyboard, and the form above it shrinks in the same frames.
  const keyboardLift = useKeyboardLift();
  const footerLift = useAnimatedStyle(() => ({ paddingBottom: Math.max(insets.bottom, keyboardLift.value) + spacing.md }));
  const [serverUrl, setServerUrl] = useState('');
  // The address the sign-in step was opened for; null while on the server step.
  const [server, setServer] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [proxyHeaders, setProxyHeaders] = useState<ProxyHeader[]>([]);
  // What the server answered -- null means unknown/unreachable, which keeps every method offered.
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [options, setOptions] = useState<ConnectOptions>(() => connectOptions(null));
  const [method, setMethod] = useState<SignInMethod>('password');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showOidcModal, setShowOidcModal] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const checkRun = useRef(0);
  // The server the typed username, password, token and headers belong to.
  const inputsServer = useRef<string | null>(null);

  useEffect(() => {
    getSavedAccounts().then(setSavedAccounts);
    getServerUrl().then(saved => { if (saved) setServerUrl(saved); });
  }, []);

  const savedServers = [...new Set(savedAccounts.map(account => account.serverUrl))];
  const usernameOptions = server ? savedAccounts.filter(account => account.serverUrl === server).map(account => account.username) : [];
  const activeHeaders = () => proxyHeaders.filter(header => header.name.trim());

  /**
   * Checks the server, then opens the sign-in step even when it does not answer (a proxy may be in the way).
   * While the address is still being typed (`whileTyping`), the field is left exactly as typed.
   */
  const continueWith = async (input: string, whileTyping = false) => {
    const url = normalizeServerUrl(input);
    if (!url) {
      if (!whileTyping) setAddressError(t('connect.invalidUrlMsg'));
      return;
    }
    setAddressError(null);
    const run = ++checkRun.current;
    if (!whileTyping) setServerUrl(url);
    setChecking(true);
    try {
      const saved = await getSavedProxyHeadersForServer(url).catch(() => []);
      const accounts = savedAccounts.filter(account => account.serverUrl === url);
      const inputs = startingInputs(url, inputsServer.current, { headers: saved, accounts },
        { headers: proxyHeaders, username, password, apiToken });
      const info = await getAppInfo(url, inputs.headers.filter(header => header.name.trim()));
      if (run !== checkRun.current) return;
      const next = connectOptions(info);
      inputsServer.current = url;
      setProxyHeaders(inputs.headers);
      setUsername(inputs.username);
      setPassword(inputs.password);
      setApiToken(inputs.apiToken);
      setAppInfo(info);
      setOptions(next);
      // Each server opens on username and password (where it takes them), with Advanced closed:
      // saved proxy headers are still sent.
      setMethod(next.defaultMethod);
      setAdvancedOpen(false);
      setServer(url);
    } finally {
      if (run === checkRun.current) setChecking(false);
    }
  };

  const checkTypedAddress = useEffectEvent((input: string) => { continueWith(input, true); });
  // A complete address, saved or typed, opens its sign-in step after a short pause.
  useEffect(() => {
    if (server !== null || !isCompleteServerAddress(serverUrl)) return undefined;
    const timer = setTimeout(() => checkTypedAddress(serverUrl), ADDRESS_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [serverUrl, server]);

  // Editing the address hides the sign-in fields until the new server is checked, and drops a check
  // still running for what was typed before, so its answer cannot open the step for a cut-off address.
  const changeServerUrl = (value: string) => {
    setServerUrl(value);
    setShowSaved(false);
    setAddressError(null);
    if (server !== null && normalizeServerUrl(value) === server) return;
    checkRun.current += 1;
    setChecking(false);
    if (server !== null) {
      setServer(null);
      setAppInfo(null);
    }
  };

  const toggleAdvanced = () => {
    if (!advancedOpen && proxyHeaders.length === 0) setProxyHeaders([{ name: '', value: '' }]);
    setAdvancedOpen(open => !open);
  };

  const selectUsername = (user: string) => {
    setUsername(user);
    const match = savedAccounts.find(account => account.serverUrl === server && account.username === user);
    if (match) setPassword(match.password);
  };

  // Accounts and proxy headers are always kept for the next sign-in.
  const keepProxyHeaders = async (url: string, headers: ProxyHeader[]) => {
    if (headers.length > 0) await saveProxyHeadersForServer(url, headers);
    else await removeSavedProxyHeadersForServer(url);
  };

  const handlePasswordSignIn = async (url: string) => {
    const user = username.trim();
    if (!user || !password) {
      Alert.alert(t('connect.missingFieldsTitle'), t('connect.missingFieldsMsg'));
      return;
    }
    const headers = activeHeaders();
    setLoading(true);
    try {
      // The resolved serverUrl may differ from what was entered — e.g. the
      // server force-redirects to the other scheme (see login()'s comment).
      const { token, serverUrl: resolvedUrl } = await login(url, user, password, headers);
      const profile = await validateSession(resolvedUrl, token, headers);
      await saveAccount({ serverUrl: resolvedUrl, username: user, password });
      await keepProxyHeaders(resolvedUrl, headers);
      await signIn(resolvedUrl, token, profile, headers);
    } catch (e) {
      Alert.alert(t('connect.connectionFailedTitle'), e instanceof Error ? e.message : t('connect.genericConnectError'));
    } finally {
      setLoading(false);
    }
  };

  // Shared by the OIDC WebView, the browser session and the pasted API token:
  // all end with a bearer token that validateSession checks.
  const completeTokenSignIn = async (token: string, tokenKind: AuthTokenKind = 'session', target = server ?? serverUrl, headers = activeHeaders()) => {
    setShowOidcModal(false);
    const url = target.trim().replace(/\/$/, '');
    setLoading(true);
    try {
      const profile = await validateSession(url, token, headers, tokenKind === 'api-token' ? 'native' : 'auto');
      await keepProxyHeaders(url, headers);
      await signIn(url, token, profile, headers, tokenKind);
    } catch (e) {
      Alert.alert(t('connect.connectionFailedTitle'), e instanceof Error ? e.message : t('connect.genericSignInError'));
    } finally {
      setLoading(false);
    }
  };

  const handleBrowserSignIn = async (current: string) => {
    // The browser session is HTTPS only: show the address it will really use,
    // so the token is never validated or stored against the plain-HTTP origin.
    let target: string;
    try { target = normalizeBrowserServer(current); } catch {
      Alert.alert(t('connect.invalidUrlTitle'), t('connect.invalidUrlMsg'));
      return;
    }
    const headers = activeHeaders();
    setServerUrl(target);
    setServer(target);
    inputsServer.current = target;
    setLoading(true);
    try {
      const token = await signInWithBrowser(target);
      await completeTokenSignIn(token, 'session', target, headers);
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') {
        Alert.alert(t('connect.cloudflareTitle'), error.message);
      }
    } finally { setLoading(false); }
  };

  const canSubmit = server === null ? serverUrl.trim().length > 0
    : method === 'password' ? Boolean(username.trim() && password)
    : method === 'api-token' ? Boolean(apiToken.trim()) : true;

  // The one bottom button: checks the server first, then signs in with the chosen method.
  const handleConnect = () => {
    if (loading || checking) return;
    if (server === null) { continueWith(serverUrl); return; }
    if (method === 'password') handlePasswordSignIn(server);
    else if (method === 'api-token') { const token = apiToken.trim(); if (token) completeTokenSignIn(token, 'api-token', server); }
    else if (method === 'browser') handleBrowserSignIn(server);
    else setShowOidcModal(true);
  };

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.inner, { paddingTop: insets.top + layout.sectionGap }]}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Image source={APP_LOGO} style={styles.logo} resizeMode="contain" accessible accessibilityRole="image"
          accessibilityLabel={t('connect.title')} accessibilityIgnoresInvertColors />

        <View style={styles.form}>
          <View style={styles.field}>
            <View style={styles.inputRow}>
              <View style={styles.inputGrow}><FormField label={t('connect.serverAddressLabel')}
                labelAccessory={<HelpPopover label={t('connect.serverAddressHelp')} text={t('connect.serverAddressExample')} />}
                leading={<AppIcon name="server" size={20} color={colors.textSecondary} />} error={addressError}
                placeholder={t('connect.serverAddressPlaceholder')} value={serverUrl} onChangeText={changeServerUrl}
                textContentType="URL"
                onFocus={() => setShowSaved(savedServers.length > 0 && server === null)}
                autoCapitalize="none" autoCorrect={false} keyboardType="url" autoComplete="url"
                returnKeyType="go" onSubmitEditing={() => { if (server === null) continueWith(serverUrl); }} />
              </View>
              {savedServers.length > 0 && <ActionButton label={t('common.savedServers')}
                icon={showSaved ? 'chevron-down' : 'chevron-right'} compact
                selected={showSaved} expanded={showSaved} onPress={() => setShowSaved(open => !open)} />}
            </View>
            {showSaved && savedServers.length > 0 && <View style={styles.dropdown}>
              {savedServers.map(url => <ActionButton key={url} label={url} appearance="row" style={styles.dropItem}
                onPress={() => { setShowSaved(false); continueWith(url); }} />)}
            </View>}
          </View>

          {server !== null && <Animated.View entering={STEP_ENTER}>
            <ConnectSignInStep appInfo={appInfo} methods={options.methods} method={method} onMethodChange={setMethod}
              username={username} onUsernameChange={setUsername} usernameOptions={usernameOptions} onSelectUsername={selectUsername}
              password={password} onPasswordChange={setPassword} apiToken={apiToken} onApiTokenChange={setApiToken}
              proxyHeaders={proxyHeaders} onAddProxyHeader={() => setProxyHeaders(headers => [...headers, { name: '', value: '' }])}
              onUpdateProxyHeader={(index, field, value) => setProxyHeaders(headers => headers.map((header, i) => (i === index ? { ...header, [field]: value } : header)))}
              onRemoveProxyHeader={index => setProxyHeaders(headers => headers.filter((_, i) => i !== index))}
              advancedOpen={advancedOpen} onToggleAdvanced={toggleAdvanced} onSubmit={handleConnect} disabled={loading} />
          </Animated.View>}
        </View>
      </ScrollView>
      <Animated.View style={[styles.footer, footerLift]}>
        <ActionButton label={t(loading || checking ? 'connect.connecting' : 'connect.connectButton')} primary onPress={handleConnect}
          loading={loading || checking} disabled={!canSubmit} />
      </Animated.View>
      <OidcLoginModal visible={showOidcModal} serverUrl={server ?? ''}
        proxyHeaders={activeHeaders()} providerName={appInfo?.oidcProviderName || 'SSO'}
        onSuccess={completeTokenSignIn} onCancel={() => setShowOidcModal(false)} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  inner: { flexGrow: 1, paddingHorizontal: layout.screenInset, paddingBottom: layout.sectionGap, justifyContent: 'center', gap: 52 },
  logo: { width: 112, height: 112, alignSelf: 'center' },
  form: { gap: layout.cardPadding },
  field: { gap: spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  inputGrow: { flex: 1, minWidth: 0 },
  dropdown: { ...fieldSurface(colors), overflow: 'hidden' },
  dropItem: { ...groupedRow(colors), borderRadius: 0, padding: layout.cardPadding },
  footer: { paddingHorizontal: layout.screenInset, paddingTop: spacing.sm, backgroundColor: colors.background },
});
