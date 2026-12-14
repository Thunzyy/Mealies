import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import SettingsRow from './settings/SettingsRow';
import AppIcon from './AppIcon';
import { AppAlert } from '../lib/appAlert';
import { PROJECT_AUTHOR, PROJECT_AUTHOR_URL, PROJECT_REPOSITORY_URL } from '../lib/legal';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

/** Settings row opening the project on GitHub, to star it. */
export function StarProjectLink() {
  const { t } = useTranslation();
  const open = () => {
    void Linking.openURL(PROJECT_REPOSITORY_URL).catch(() => AppAlert.alert(t('common.error'), t('common.actionFailed')));
  };
  return <SettingsRow external label={t('settings.starOnGithub')} icon="star"
    accessibilityHint={PROJECT_REPOSITORY_URL} onPress={open} />;
}

/** « Made with ♥ by Thunzyy », under the app's version; the name opens the author's GitHub profile. */
export function MadeWithLove() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  // The name sits where the translation puts it, so only the name itself is the link.
  const [before, after = ''] = t('settings.madeBy', { author: '\u0000' }).split('\u0000');
  const open = () => {
    void Linking.openURL(PROJECT_AUTHOR_URL).catch(() => AppAlert.alert(t('common.error'), t('common.actionFailed')));
  };
  return <View style={styles.credit}>
    <Text style={styles.text} accessibilityLabel={t('settings.madeWithLove', { author: '' }).trim()}>{t('settings.madeWith')}</Text>
    <AppIcon name="heart" size={16} color={colors.accentIcon} filled />
    {before.trim() ? <Text style={styles.text} importantForAccessibility="no" accessibilityElementsHidden>{before.trim()}</Text> : null}
    <Pressable accessibilityRole="link" accessibilityLabel={PROJECT_AUTHOR} accessibilityHint={PROJECT_AUTHOR_URL}
      hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }} onPress={open}
      style={({ pressed }) => pressed && styles.pressed}>
      <Text style={[styles.text, styles.link]}>{PROJECT_AUTHOR}</Text>
    </Pressable>
    {after.trim() ? <Text style={styles.text}>{after.trim()}</Text> : null}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  credit: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  text: { color: colors.textSecondary, fontSize: typography.size.sm },
  link: { color: colors.accentText, fontWeight: typography.weight.semibold, textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
});
