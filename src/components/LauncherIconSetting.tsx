import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import AppCard from './AppCard';
import { AppAlert } from '../lib/appAlert';
import { type ThemeColors, spacing, typography, useThemedStyles } from '../theme';

const icons = ['white', 'black'] as const;
type LauncherIcon = typeof icons[number];
const iconPreviews = {
  white: require('../../assets/launcher/white.png'),
  black: require('../../assets/launcher/black.png'),
};
const nativeIcons = requireOptionalNativeModule<{
  getIcon(): Promise<LauncherIcon | 'default' | null>;
  setIcon(icon: LauncherIcon): Promise<void>;
}>('MealieLauncherIcon');

export default function LauncherIconSetting() {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [icon, setIcon] = useState<LauncherIcon | 'default' | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    nativeIcons?.getIcon().then(current => { if (active) setIcon(current); }, () => undefined);
    return () => { active = false; };
  }, []);

  if (!nativeIcons || !icon) return null;

  const chooseIcon = async (next: LauncherIcon) => {
    if (next === icon || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await nativeIcons.setIcon(next);
      setIcon(next);
    } catch {
      AppAlert.alert(t('common.error'), t('settings.launcherIconError'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return <AppCard style={styles.card}>
    <Text style={styles.label}>{t('settings.launcherIcon')}</Text>
    <View style={styles.options}>
      {icons.map(option => <ActionButton key={option} label={t(`settings.launcherIcons.${option}`)}
        leading={<Image source={iconPreviews[option]} style={styles.preview} accessible={false} />}
        selected={icon === option} disabled={saving} onPress={() => { void chooseIcon(option); }} />)}
    </View>
  </AppCard>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { gap: spacing.sm },
  label: { fontSize: typography.size.md, color: colors.textSecondary },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  preview: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
});
