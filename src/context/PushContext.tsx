import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import type { DevicePushToken, NotificationPermissionsStatus, NotificationResponse } from 'expo-notifications';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useAuth } from './AuthContext';
import { api, MealieHttpError } from '../lib/mealieApi';
import { AppAlert } from '../lib/appAlert';
import {
  currentPushKey, enrollPush, loadPushStatus, openPush, pushAccountKey, pushChoiceKey, pushDevicePreference,
  reserveAutomaticPermissionPrompt, revokeOtherPushKeys, savePushDevicePreference, savePushKey, updatePush, type PushScope,
} from '../lib/push/client';
import { loadPushRelay, usePushRelay } from '../lib/push/relay';
import {
  installationIdentity, notificationData, previewLabel, pushChannel, pushGroups, pushServerUrl,
  type PushPreferenceChange, type PushStatus, type PushTarget,
} from '../lib/push/contract';
import { pushCopy, pushGroupLabel, pushLanguage } from '../lib/push/copy';
import { useCatalogue } from './CatalogueContext';
import { observeMealieWrites, type Activity } from '../lib/push/activity';
import { flushActivities, reportActivities } from '../lib/push/outbox';
import { installNotificationHandler, requestPermission } from '../lib/notifications/service';

type NativeNotifications = typeof import('expo-notifications');
type Permission = 'granted' | 'requestable' | 'blocked';
type Notice = 'loadFailed' | 'activationFailed' | 'saveFailed';
type OpenNotification = { message: string; target: PushTarget };

const nativeBuild = (Platform.OS === 'android' || Platform.OS === 'ios')
  && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

function expoProjectId() {
  return z.uuid().safeParse(Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId).data;
}

function permissionStatus(native: NativeNotifications, result: NotificationPermissionsStatus): Permission {
  if (result.granted || result.ios?.status === native.IosAuthorizationStatus.PROVISIONAL
      || result.ios?.status === native.IosAuthorizationStatus.EPHEMERAL) return 'granted';
  return result.canAskAgain ? 'requestable' : 'blocked';
}

async function iosPushNeedsSigning() {
  if (Platform.OS !== 'ios') return false;
  const { ApplicationReleaseType, getIosApplicationReleaseTypeAsync, getIosPushNotificationServiceEnvironmentAsync } =
    await import('expo-application');
  const release = await getIosApplicationReleaseTypeAsync();
  // App Store apps can receive push without an embedded provisioning profile.
  return [ApplicationReleaseType.DEVELOPMENT, ApplicationReleaseType.AD_HOC, ApplicationReleaseType.ENTERPRISE].includes(release)
    && (await getIosPushNotificationServiceEnvironmentAsync()) === null;
}

function isIosPushSigningError(error: Error) {
  return Platform.OS === 'ios' && error.message.includes('aps-environment');
}

async function getExpoToken(native: NativeNotifications, devicePushToken?: DevicePushToken) {
  const projectId = expoProjectId();
  if (!projectId) throw new Error('Missing Expo project ID');
  return (await native.getExpoPushTokenAsync({ projectId, devicePushToken })).data;
}

export function PushProvider({ children }: { children: ReactNode }) {
  const { user, serverUrl } = useAuth();
  const relay = usePushRelay();
  useEffect(() => { void loadPushRelay(); }, []);
  // Wait for the saved relay: enrolling on the build default first would register this phone twice.
  const account = user && relay.loaded ? pushAccountKey(serverUrl, user, relay.url) : '';
  const choices = user ? pushChoiceKey(serverUrl, user) : '';
  return <PushSession key={account} account={account} choices={choices} managedPush={relay.url}>{children}</PushSession>;
}

function usePushSession(account: string, choices: string, managedPush: string | undefined) {
  const { serverUrl, token, user } = useAuth();
  const catalogue = useCatalogue();
  const { i18n } = useTranslation();
  const locale = pushLanguage(i18n.resolvedLanguage ?? i18n.language);
  const copy = pushCopy(locale);
  const [status, setStatus] = useState<PushStatus>();
  const [permission, setPermission] = useState<Permission>();
  const [iosSigningRequired, setIosSigningRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [destination, setDestination] = useState<OpenNotification>();
  const active = useRef(false);
  const currentToken = useRef(token);
  currentToken.current = token;
  const writing = useRef(false);
  const deferredResume = useRef<() => void>(undefined);
  const discovered = useRef(false);
  const revision = useRef(0);
  const renewal = useRef<{ locale: string; at: number }>(undefined);
  const currentInstallation = useRef(status?.installation);
  currentInstallation.current = status?.installation;
  const currentCopy = useRef(copy);
  currentCopy.current = copy;
  const lastTap = useRef('');
  const tapOrder = useRef(0);
  const memberId = user?.id;
  const groupId = user?.groupId;
  const householdId = user?.householdId;
  const scope = useMemo<PushScope>(() => ({
    serverUrl, token, isCurrent: () => active.current && currentToken.current === token,
    member: memberId ? { id: memberId, groupId, householdId } : undefined,
  }), [serverUrl, token, memberId, groupId, householdId]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const run = useCallback(async (action: () => Promise<void | boolean>, failure: Notice = 'saveFailed') => {
    if (!scope.isCurrent() || writing.current) return;
    writing.current = true;
    revision.current++;
    setBusy(true);
    setLoading(false);
    setNotice(undefined);
    try { return await action(); }
    catch (error) {
      if (scope.isCurrent()) {
        if (error instanceof Error && isIosPushSigningError(error)) setIosSigningRequired(true);
        else setNotice(failure);
      }
    }
    finally {
      writing.current = false;
      const resume = deferredResume.current;
      deferredResume.current = undefined;
      if (active.current) {
        setBusy(false);
        resume?.();
      }
    }
  }, [scope]);

  const activate = useCallback((automatic = false) => run(async () => {
    if (iosSigningRequired) return;
    const preference = await pushDevicePreference(choices);
    if (!scope.isCurrent() || (automatic && preference.paused)) return;
    const native = await import('expo-notifications');
    const result = await native.getPermissionsAsync();
    let allowed = permissionStatus(native, result);
    if (!scope.isCurrent()) return;
    // Expo reports "denied" on Android before the first prompt when notifications
    // are off. The platform's canAskAgain and our one-time prompt record govern it.
    if (automatic && allowed === 'blocked') return;
    if (Platform.OS === 'android') {
      for (const group of Object.keys(pushGroups)) {
        const name = pushGroupLabel(copy, group);
        await native.setNotificationChannelAsync(pushChannel(group), { name, importance: native.AndroidImportance.DEFAULT });
      }
      await native.setNotificationChannelAsync(pushChannel('test'), {
        name: copy.testNotice, importance: native.AndroidImportance.DEFAULT,
      });
    }
    if (!scope.isCurrent()) return;
    if (allowed === 'requestable') {
      // iOS tracks the decision itself. Android also needs the local one-time prompt guard.
      if (automatic && Platform.OS === 'android' && !(await reserveAutomaticPermissionPrompt())) return;
      if (!scope.isCurrent()) return;
      allowed = permissionStatus(native, await native.requestPermissionsAsync());
    }
    if (!scope.isCurrent()) return;
    setPermission(allowed);
    if (allowed !== 'granted') return;
    const expoToken = await getExpoToken(native);
    await revokeOtherPushKeys(scope, account);
    const key = await savePushKey(scope, account);
    let value: PushStatus;
    try {
      value = await enrollPush(scope, key, expoToken, locale, true, preference.events);
    } catch (error) {
      if (!(error instanceof MealieHttpError) || error.status !== 409) throw error;
      const replacement = await savePushKey(scope, account, key);
      value = await enrollPush(scope, replacement, expoToken, locale, true, preference.events);
    }
    if (!scope.isCurrent()) return;
    renewal.current = { locale, at: Date.now() };
    setStatus(value);
    await savePushDevicePreference(choices, { paused: false, events: value.installation?.events }).catch(() => {});
    void revokeOtherPushKeys(scope, account).catch(() => {});
    return true;
  }, 'activationFailed'), [account, choices, copy, iosSigningRequired, locale, run, scope]);

  const refresh = useCallback(async (interactive = false) => {
    if (!nativeBuild || iosSigningRequired || !account || !scope.token || writing.current) return;
    if (!expoProjectId()) {
      if (interactive) setNotice('loadFailed');
      return;
    }
    const read = ++revision.current;
    const isCurrent = () => scope.isCurrent() && read === revision.current;
    let loaded = false;
    if (interactive) {
      discovered.current = true;
      setLoading(true);
      setNotice(undefined);
    }
    try {
      const needsSigning = await iosPushNeedsSigning().catch(() => false);
      if (!isCurrent()) return;
      if (needsSigning) {
        setIosSigningRequired(true);
        return;
      }
      const key = await currentPushKey(account);
      if (!isCurrent() || (!key && !discovered.current && !managedPush)) return;
      const native = await import('expo-notifications');
      const allowed = permissionStatus(native, await native.getPermissionsAsync());
      const value = await loadPushStatus(scope, key);
      if (!isCurrent()) return;
      setStatus(value);
      setPermission(allowed);
      setLoading(false);
      loaded = true;
      if (managedPush && value.available && !value.installation && AppState.currentState !== 'background'
        && AppState.currentState !== 'inactive') {
        await activate(true);
        return;
      }
      // First launch without the shared relay: still ask once, for local reminders.
      if (!value.available && allowed === 'requestable' && AppState.currentState === 'active'
        && await reserveAutomaticPermissionPrompt()) {
        await requestPermission(currentCopy.current.title);
        if (isCurrent()) setPermission(permissionStatus(native, await native.getPermissionsAsync()));
        return;
      }
      if (allowed !== 'granted' || !key || !value.installation?.enabled) return;
      const last = renewal.current;
      if (last?.locale === locale && Date.now() - last.at < 86_400_000) return;
      const expoToken = await getExpoToken(native);
      if (!isCurrent()) return;
      const renewed = await enrollPush(scope, key, expoToken, locale, false);
      if (isCurrent()) {
        setStatus(renewed);
        renewal.current = { locale, at: Date.now() };
      }
    } catch (error) {
      if (isCurrent()) {
        if (error instanceof Error && isIosPushSigningError(error)) setIosSigningRequired(true);
        else if (interactive && !loaded) setNotice('loadFailed');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [account, activate, iosSigningRequired, locale, scope]);

  useEffect(() => {
    if (!nativeBuild || !account || !scope.token) return;
    const resume = () => {
      // The permission dialog can foreground the app while a JWT is being
      // renewed. Check enrollment again with the latest session once idle.
      if (writing.current) {
        deferredResume.current = resume;
        return;
      }
      if (!scope.isCurrent()) return;
      void revokeOtherPushKeys(scope, account).catch(() => {});
      void refresh();
      if (managedPush && expoProjectId()) void flushActivities(account, scope).catch(() => {});
    };
    resume();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') resume(); });
    return () => {
      if (deferredResume.current === resume) deferredResume.current = undefined;
      listener.remove();
    };
  }, [account, refresh, scope]);

  useEffect(() => {
    if (!nativeBuild || !managedPush || !expoProjectId() || !account || !scope.token) return;
    const picture = (activity: Activity) => import('../lib/push/photos')
      .then(module => module.notificationPhoto(scope, activity, user ?? undefined, catalogue)).catch(() => undefined);
    const stop = observeMealieWrites((identity, activities, result) => {
      if (!scope.isCurrent() || identity.token !== scope.token
        || pushServerUrl(identity.serverUrl) !== pushServerUrl(scope.serverUrl)) return;
      const candidates: unknown[] = Array.isArray(result) ? result : [result];
      const foreign = candidates.some(candidate => {
        const owner = z.object({ groupId: z.string().nullish(), householdId: z.string().nullish() }).safeParse(candidate).data;
        return (owner?.groupId && owner.groupId !== user?.groupId) || (owner?.householdId && owner.householdId !== user?.householdId);
      });
      if (foreign) return;
      const actor = previewLabel(user?.fullName) ?? previewLabel(user?.username);
      void Promise.all(activities.map(async activity => {
        let name = activity.preview?.name;
        let recipeId = activity.recipeId;
        const { target, kind } = activity;
        // URL and photo imports return a slug only. Share the detail screen's in-flight read.
        if (kind === 'recipeCreated' && target.screen === 'recipes' && target.slug) {
          const recipe = await api.getRecipe(target.slug).catch(() => undefined);
          if (recipe && recipe.groupId === user?.groupId) {
            name = previewLabel(recipe.name) ?? name;
            recipeId = recipe.id;
          }
        }
        const images = activity.photo || activity.avatar
          ? { photo: activity.photo, avatar: activity.avatar } : await picture({ ...activity, recipeId });
        return { kind, target, tripMemberIds: activity.tripMemberIds, ...images, preview: { ...activity.preview, actor, name } };
      })).then(events => reportActivities(account, scope, events)).catch(() => {});
    }, async recipeId => ({
      scope, ...await picture({ kind: 'recipeDeleted', target: { screen: 'recipes' }, recipeId }),
    }));
    const retry = setInterval(() => {
      if (AppState.currentState === 'active') void flushActivities(account, scope).catch(() => {});
    }, 20_000);
    return () => { stop(); clearInterval(retry); };
  }, [account, scope, user, catalogue]);

  useEffect(() => {
    if (!nativeBuild || !account || !scope.token) return;
    let listening = true;
    let cleanup = () => {};
    void import('expo-notifications').then(native => {
      if (!listening) return;
      native.setNotificationHandler({
        handleNotification: async notification => {
          const data = notificationData.safeParse(notification.request.content.data);
          const installation = currentInstallation.current;
          // Local reminders carry no push payload and are always shown.
          const show = !data.success || (installation?.enabled === true && installation.id === data.data.installation);
          return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
        },
      });
      const processing = new Set<string>();
      const onTap = async (response: NotificationResponse) => {
        const payload = notificationData.safeParse(response.notification.request.content.data);
        if (!payload.success || response.actionIdentifier !== native.DEFAULT_ACTION_IDENTIFIER) return;
        const { message, installation } = payload.data;
        if (!listening || lastTap.current === message || processing.has(message)) return;
        processing.add(message);
        const order = ++tapOrder.current;
        const consume = () => {
          lastTap.current = message;
          const latest = native.getLastNotificationResponse()?.notification.request.identifier;
          if (latest === response.notification.request.identifier) native.clearLastNotificationResponse();
        };
        try {
          const key = await currentPushKey(account);
          const server = managedPush ? pushServerUrl(scope.serverUrl) : undefined;
          const id = key ? await digestStringAsync(CryptoDigestAlgorithm.SHA256, installationIdentity(key, server)) : undefined;
          if (!listening || !scope.isCurrent() || tapOrder.current !== order) return;
          if (!key || id !== installation) { consume(); return; }
          const target = await openPush(scope, key, message);
          if (listening && scope.isCurrent() && tapOrder.current === order) {
            consume();
            setDestination({ message, target });
          }
        } catch (error) {
          if (!listening || !scope.isCurrent() || tapOrder.current !== order) return;
          const expired = error instanceof MealieHttpError && (error.status === 404 || error.status === 403);
          if (expired) consume();
          AppAlert.alert(currentCopy.current.title, expired ? currentCopy.current.expired : currentCopy.current.loadFailed);
        } finally {
          processing.delete(message);
        }
      };
      const tap = native.addNotificationResponseReceivedListener(response => { void onTap(response); });
      const openLast = () => {
        const response = native.getLastNotificationResponse();
        if (response) void onTap(response);
      };
      openLast();
      const resume = AppState.addEventListener('change', state => { if (state === 'active') openLast(); });
      cleanup = () => {
        tap.remove();
        resume.remove();
        installNotificationHandler(true);
      };
    }).catch(() => {});
    return () => { listening = false; cleanup(); };
  }, [account, scope]);

  useEffect(() => {
    if (!nativeBuild || !account || !status?.installation?.enabled || !scope.token) return;
    let listening = true;
    let cleanup = () => {};
    void import('expo-notifications').then(native => {
      if (!listening) return;
      const listener = native.addPushTokenListener(deviceToken => {
        void (async () => {
          const key = await currentPushKey(account);
          if (!key || !listening || !scope.isCurrent()) return;
          const expoToken = await getExpoToken(native, deviceToken);
          if (!listening || !scope.isCurrent()) return;
          await enrollPush(scope, key, expoToken, locale, false);
          renewal.current = { locale, at: Date.now() };
        })().catch(() => { renewal.current = undefined; });
      });
      cleanup = () => { listener.remove(); };
    }).catch(() => {});
    return () => { listening = false; cleanup(); };
  }, [account, locale, scope, status?.installation?.enabled]);

  function change(preference: PushPreferenceChange) {
    return run(async () => {
      const key = await currentPushKey(account);
      if (!key) throw new Error('Missing push registration');
      let value: PushStatus | undefined;
      try {
        value = await updatePush(scope, key, preference);
      } catch (error) {
        // Older relays reject the batch schema. They merge flags on the server, so writes must stay ordered.
        if (!('kinds' in preference) || !(error instanceof MealieHttpError) || error.status !== 400) throw error;
        for (const kind of preference.kinds) {
          value = await updatePush(scope, key, { kind, enabled: preference.enabled });
        }
      } finally {
        // Publish once, including the last confirmed state after a partial legacy write.
        if (value && scope.isCurrent()) {
          setStatus(value);
          await savePushDevicePreference(choices, { paused: value.installation?.enabled === false, events: value.installation?.events });
        }
      }
    });
  }

  const clearDestination = useCallback((message: string) => {
    setDestination(value => value?.message === message ? undefined : value);
  }, []);
  return { nativeBuild, iosSigningRequired, status, permission, loading, busy, notice, destination, clearDestination,
    refresh, activate, change, locale, copy };
}

const PushContext = createContext<ReturnType<typeof usePushSession> | null>(null);

function PushSession({ account, choices, managedPush, children }: {
  account: string; choices: string; managedPush: string | undefined; children: ReactNode;
}) {
  const value = usePushSession(account, choices, managedPush);
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush() {
  const value = useContext(PushContext);
  if (!value) throw new Error('PushProvider is required');
  return value;
}
