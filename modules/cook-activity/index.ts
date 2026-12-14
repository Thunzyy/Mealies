import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { CookActivityProps } from '../../src/lib/cookActivity';

interface NativeCookActivity {
  show(props: CookActivityProps & { channelName: string }): Promise<boolean>;
  dismiss(): Promise<void>;
  isShown(): Promise<boolean>;
  canScheduleExactAlarms(): Promise<boolean>;
  openExactAlarmSettings(): Promise<null>;
}

// Absent in Expo Go and on iOS: every call then resolves without doing anything.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeCookActivity>('CookActivity') : null;

export const cookActivityNative = {
  available: native !== null,
  async show(props: CookActivityProps, channelName: string): Promise<boolean> {
    if (!native) return false;
    try { return await native.show({ ...props, channelName }); } catch { return false; }
  },
  async dismiss(): Promise<void> {
    try { await native?.dismiss(); } catch { /* nothing shown */ }
  },
  async isShown(): Promise<boolean> {
    try { return (await native?.isShown()) ?? false; } catch { return false; }
  },
  /** True where exact alarms need no permission (below Android 12, iOS, Expo Go). */
  async canScheduleExactAlarms(): Promise<boolean> {
    try { return (await native?.canScheduleExactAlarms()) ?? true; } catch { return true; }
  },
  async openExactAlarmSettings(): Promise<void> {
    try { await native?.openExactAlarmSettings(); } catch { /* settings unavailable */ }
  },
};
