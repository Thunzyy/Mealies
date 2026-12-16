import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppAlert } from '../../lib/appAlert';
import {
  ACCENT_PRESETS, BACKDROP_PRESETS, darkAccents, darkPalette, lightPalette, useTheme, type AccentPreset,
} from '../../theme';
import { StyleSheet, View } from 'react-native';
import ActionButton from '../ActionButton';
import ThemeSwatches from '../ThemeSwatches';
import { Card } from '../controls/Card';

const modes = [
  { value: 'system', label: 'settings.appearanceSystem', icon: 'monitor' },
  { value: 'light', label: 'settings.appearanceLight', icon: 'sun' },
  { value: 'dark', label: 'settings.appearanceDark', icon: 'moon' },
] as const;
const roles = ['outline', 'accentText', 'accentIcon'] as const;

export default function AppearanceSettings() {
  const { t } = useTranslation();
  const { theme, colors, preference, accent, backdrop, options, saving,
    setPreference, setAccent, setBackdrop, setOptions } = useTheme();
  const [open, setOpen] = useState<string>();
  const row = (key: string) => ({
    expanded: open === key, disabled: saving,
    onToggle: () => setOpen(current => current === key ? undefined : key),
  });
  const save = (write: Promise<void>) => {
    void write.catch(() => AppAlert.alert(t('common.error'), t('settings.preferencesSaveError')));
  };
  const tones = (dark: boolean) => ACCENT_PRESETS.map(id => ({
    id, name: t('settings.accents.' + id), color: dark ? darkAccents[id].primary : lightPalette(id).primary,
  }));
  const inherited = (name: string, color: string) => ({ id: 'auto' as const, name, color });
  const choose = (key: typeof roles[number] | 'darkAccent', id: AccentPreset | 'auto') =>
    save(setOptions({ ...options, [key]: id === 'auto' ? null : id }));

  return <>
    <View style={styles.modes}>
      {modes.map(({ value, label, icon }) => <ActionButton key={value} label={t(label)} icon={icon}
        selected={preference === value} disabled={saving} style={styles.mode}
        onPress={() => { if (preference !== value) save(setPreference(value)); }} />)}
    </View>
    <Card>
      <ThemeSwatches first {...row('light')} label={t('settings.accentLabel')} selected={accent}
        onSelect={id => save(setAccent(id))} options={tones(false)} />
      <ThemeSwatches {...row('dark')} label={t('settings.darkAccent')} selected={options.darkAccent ?? 'auto'}
        onSelect={id => choose('darkAccent', id)}
        options={[inherited(t('settings.byBackdrop'), darkPalette(backdrop).primary), ...tones(true)]} />
      <ThemeSwatches {...row('backdrop')} label={t('settings.backdropLabel')} selected={backdrop}
        onSelect={id => save(setBackdrop(id))}
        options={BACKDROP_PRESETS.map(id => ({ id, name: t('settings.backdrops.' + id), color: darkPalette(id).surface }))} />
    </Card>
    <Card>
      {roles.map((role, index) => <ThemeSwatches key={role} first={!index} {...row(role)}
        label={t('settings.' + role)} selected={options[role] ?? 'auto'} onSelect={id => choose(role, id)}
        options={[inherited(t('settings.byButtons'), colors.primary), ...tones(theme === 'dark')]} />)}
    </Card>
  </>;
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mode: { flexGrow: 1, paddingHorizontal: 10 },
});
