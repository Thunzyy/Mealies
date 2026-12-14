import { Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import SettingsRow from './settings/SettingsRow';
import { AppAlert } from '../lib/appAlert';
import { PRIVACY_POLICY_URL } from '../lib/legal';

/** Opens the public privacy policy required by App Store and Google Play review. */
export default function PrivacyPolicyLink({ first }: { first?: boolean }) {
  const { t } = useTranslation();
  const open = () => {
    void Linking.openURL(PRIVACY_POLICY_URL).catch(() => AppAlert.alert(t('common.error'), t('common.actionFailed')));
  };
  return <SettingsRow external label={t('settings.privacyPolicy')} first={first} icon="shield" onPress={open} />;
}
