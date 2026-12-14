import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type TextInputInstance, type ViewInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from '../../components/ActionButton';
import AppCard from '../../components/AppCard';
import AppIcon, { type AppIconName } from '../../components/AppIcon';
import DropdownMenu from '../../components/DropdownMenu';
import FormField from '../../components/FormField';
import type { AppInfo, ProxyHeader } from '../../lib/mealieApi';
import { isOldMealieVersion } from '../../lib/mealieApi';
import type { SignInMethod } from '../../lib/connectStep';
import { type ThemeColors, useThemedStyles, useTheme, fieldSurface, groupedRow, layout, spacing, typography } from '../../theme';

interface Props {
  appInfo: AppInfo | null;
  methods: SignInMethod[];
  method: SignInMethod;
  onMethodChange: (method: SignInMethod) => void;
  username: string;
  onUsernameChange: (value: string) => void;
  usernameOptions: string[];
  onSelectUsername: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  apiToken: string;
  onApiTokenChange: (value: string) => void;
  proxyHeaders: ProxyHeader[];
  onAddProxyHeader: () => void;
  onUpdateProxyHeader: (index: number, field: keyof ProxyHeader, value: string) => void;
  onRemoveProxyHeader: (index: number) => void;
  advancedOpen: boolean;
  onToggleAdvanced: () => void;
  onSubmit: () => void;
  disabled: boolean;
}

const METHOD_ICONS = { password: 'user', 'api-token': 'key', browser: 'globe', oidc: 'shield' } satisfies Record<SignInMethod, AppIconName>;

/** Shown once the server is known: the sign-in method from a closed menu, its fields, and proxy headers under Advanced. */
export default function ConnectSignInStep(props: Props) {
  const {
    appInfo, methods, method, onMethodChange, username, onUsernameChange, usernameOptions, onSelectUsername,
    password, onPasswordChange, apiToken, onApiTokenChange, proxyHeaders, onAddProxyHeader, onUpdateProxyHeader,
    onRemoveProxyHeader, advancedOpen, onToggleAdvanced, onSubmit, disabled,
  } = props;
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [methodMenu, setMethodMenu] = useState(false);
  const [showUsers, setShowUsers] = useState(false);
  const methodAnchor = useRef<ViewInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const methodLabels = {
    password: t('connect.methodPassword'),
    'api-token': t('connect.methodApiToken'),
    browser: t('connect.methodBrowser'),
    oidc: appInfo?.oidcProviderName || 'SSO',
  } satisfies Record<SignInMethod, string>;

  return <View style={styles.step}>
    {appInfo && isOldMealieVersion(appInfo.version) && <Text style={styles.warning}>
      {t('connect.oldVersionWarning', { version: appInfo.version })}
    </Text>}

    <View style={styles.field}>
      <Text style={styles.label}>{t('connect.methodLabel')}</Text>
      <Pressable ref={methodAnchor} collapsable={false} onPress={() => setMethodMenu(true)} disabled={disabled}
        accessibilityRole="button" accessibilityLabel={`${t('connect.methodLabel')} · ${methodLabels[method]}`}
        accessibilityState={{ expanded: methodMenu, disabled }}
        style={({ pressed }) => [styles.select, methodMenu && styles.selectOpen, pressed && styles.pressed]}>
        <AppIcon name={METHOD_ICONS[method]} size={22} color={colors.textSecondary} />
        <Text style={styles.selectText} numberOfLines={1}>{methodLabels[method]}</Text>
        <AppIcon name="chevron-down" size={20} color={colors.textSecondary} />
      </Pressable>
      <DropdownMenu visible={methodMenu} anchor={methodAnchor} matchAnchorWidth title={t('connect.methodLabel')}
        selected={method} options={methods.map(key => ({ key, label: methodLabels[key], icon: METHOD_ICONS[key] }))}
        onSelect={onMethodChange} onClose={() => setMethodMenu(false)} />
    </View>

    {method === 'password' && <>
      <View style={styles.field}>
        <View style={styles.inputRow}>
          <View style={styles.inputGrow}><FormField label={t('connect.usernameLabel')}
            placeholder={t('connect.usernamePlaceholder')} value={username}
            onChangeText={value => { onUsernameChange(value); setShowUsers(false); }}
            onFocus={() => setShowUsers(usernameOptions.length > 0)} autoCapitalize="none"
            autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()} />
          </View>
          {usernameOptions.length > 0 && <ActionButton label={t('common.savedAccounts')}
            icon={showUsers ? 'chevron-down' : 'chevron-right'} compact selected={showUsers} expanded={showUsers}
            onPress={() => setShowUsers(open => !open)} />}
        </View>
        {showUsers && usernameOptions.length > 0 && <View style={styles.dropdown}>
          {usernameOptions.map(user => <ActionButton key={user} label={user} appearance="row" style={styles.dropItem}
            onPress={() => { setShowUsers(false); onSelectUsername(user); passwordRef.current?.focus(); }} />)}
        </View>}
      </View>
      <FormField ref={passwordRef} label={t('connect.passwordLabel')}
        placeholder={t('connect.passwordPlaceholder')} value={password} onChangeText={onPasswordChange}
        secureTextEntry autoComplete="password" textContentType="password" returnKeyType="go" onSubmitEditing={onSubmit} />
    </>}

    {method === 'api-token' && <View style={styles.field}>
      <FormField label={t('connect.apiTokenLabel')} placeholder={t('connect.apiTokenPlaceholder')}
        value={apiToken} onChangeText={onApiTokenChange} autoCapitalize="none" autoCorrect={false} secureTextEntry
        returnKeyType="go" onSubmitEditing={onSubmit} />
      <Text style={styles.hint}>{t('connect.apiTokenHint')}</Text>
    </View>}

    <ActionButton label={t('connect.advanced')} appearance="row"
      icon={advancedOpen ? 'chevron-down' : 'chevron-right'} selected={advancedOpen} expanded={advancedOpen}
      onPress={onToggleAdvanced} />
    {advancedOpen && <View style={styles.advanced}>
      <Text style={styles.hint}>{t('connect.proxyHint')}</Text>
      {proxyHeaders.map((header, index) => <AppCard key={index} variant="flat" style={styles.proxyCard}>
        <View style={styles.proxyCardHeader}>
          <Text style={styles.proxyCardTitle}>{t('connect.proxyHeaderTitle', { number: index + 1 })}</Text>
          <ActionButton label={t('connect.removeProxyHeader', { number: index + 1 })} style={styles.removeHeader}
            icon="x" compact appearance="plain" tone="danger" onPress={() => onRemoveProxyHeader(index)} />
        </View>
        <FormField label={t('connect.proxyHeaderNamePlaceholder')} placeholder={t('connect.proxyHeaderNamePlaceholder')}
          value={header.name} onChangeText={value => onUpdateProxyHeader(index, 'name', value)} autoCapitalize="none" autoCorrect={false} />
        <FormField label={t('connect.proxyHeaderValuePlaceholder')} placeholder={t('connect.proxyHeaderValuePlaceholder')}
          value={header.value} onChangeText={value => onUpdateProxyHeader(index, 'value', value)} autoCapitalize="none" autoCorrect={false} secureTextEntry />
      </AppCard>)}
      <ActionButton label={t('connect.addHeader')} onPress={onAddProxyHeader} />
    </View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  step: { gap: layout.cardPadding },
  warning: { fontSize: typography.size.sm, color: colors.warning, lineHeight: 20 },
  field: { gap: spacing.sm },
  label: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
  select: { ...fieldSurface(colors), minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  selectOpen: { borderColor: colors.outline },
  pressed: { opacity: 0.8 },
  selectText: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  inputGrow: { flex: 1, minWidth: 0 },
  dropdown: { ...fieldSurface(colors), overflow: 'hidden' },
  dropItem: { ...groupedRow(colors), borderRadius: 0, padding: layout.cardPadding },
  hint: { fontSize: typography.size.sm, color: colors.textSecondary, lineHeight: 20 },
  advanced: { gap: layout.cardGap },
  proxyCard: { gap: layout.cardGap, backgroundColor: colors.surfaceElevated },
  proxyCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  proxyCardTitle: { flex: 1, fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  removeHeader: { flexShrink: 0 },
});
