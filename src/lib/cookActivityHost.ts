import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';
import { cookActivityNative } from '../../modules/cook-activity';
import type { CookActivityProps } from './cookActivity';
import type { ActivityHost } from './cookActivityCoordinator';

const noopHost: ActivityHost = {
  async show() {},
  async end() {},
  async adopt() { return false; },
};

/** iOS Live Activity through expo-widgets. Missing module (Expo Go), disabled Live Activities
 * or any ActivityKit error leaves cooking mode working without the system surface. */
function iosHost(): ActivityHost {
  let factory: Promise<LiveActivityFactory<CookActivityProps> | null> | null = null;
  // expo-widgets throws on import when its native module is absent (Expo Go): check, then load lazily.
  const loadFactory = () => factory ??= requireOptionalNativeModule('ExpoWidgets')
    ? Promise.all([import('expo-widgets'), import('../widgets/CookActivity')])
      .then(([widgets, layout]) => widgets.createLiveActivity<CookActivityProps>('CookActivity', layout.CookActivityLayout))
      .catch(() => null)
    : Promise.resolve(null);
  let current: LiveActivity<CookActivityProps> | null = null;
  const stale = (at: number | null) => (at === null ? undefined : new Date(at));
  return {
    async show(props, staleAt) {
      try {
        if (current) { await current.update(props, stale(staleAt)); return; }
        const created = await loadFactory();
        current = created ? created.start(props, undefined, stale(staleAt)) : null;
      } catch {
        current = null;
      }
    },
    async end(final) {
      const activity = current;
      current = null;
      try { await activity?.end(final ? 'default' : 'immediate', final ?? undefined); } catch { /* already gone */ }
      if (final) return;
      // An activity already ended with its last state stays on the Lock Screen: remove it too.
      try {
        const created = await loadFactory();
        await Promise.all((created?.getInstances() ?? []).map(left => left.end('immediate').catch(() => undefined)));
      } catch { /* nothing left */ }
    },
    async adopt() {
      try {
        const created = await loadFactory();
        if (!created) return false;
        const [first, ...extra] = created.getInstances();
        await Promise.all(extra.map(activity => activity.end('immediate').catch(() => undefined)));
        current = first ?? null;
        return current !== null;
      } catch {
        return false;
      }
    },
  };
}

function androidHost(channelName: () => string): ActivityHost {
  if (!cookActivityNative.available) return noopHost;
  return {
    async show(props) { await cookActivityNative.show(props, channelName()); },
    // Android has no lingering dismissal: a finished timer's notification is replaced by the alarm.
    async end() { await cookActivityNative.dismiss(); },
    async adopt() { return cookActivityNative.isShown(); },
  };
}

/** Taps on the Live Activity's buttons (iOS); nothing elsewhere. */
export function listenActivityButtons(onTarget: (target: string) => void): void {
  if (Platform.OS !== 'ios' || !requireOptionalNativeModule('ExpoWidgets')) return;
  import('expo-widgets')
    .then(widgets => { widgets.addUserInteractionListener(event => onTarget(event.target)); })
    .catch(() => undefined);
}

export function createActivityHost(channelName: () => string): ActivityHost {
  if (Platform.OS === 'ios') return iosHost();
  if (Platform.OS === 'android') return androidHost(channelName);
  return noopHost;
}
