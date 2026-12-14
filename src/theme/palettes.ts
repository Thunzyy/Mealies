// Warm kitchen palette: cream, flour and caramel by day; espresso, saffron and paprika at night.
export const lightColors = {
  background: '#F7F2EA',
  surface: '#FFFDF9',
  surfaceElevated: '#EFE6D9',
  primary: '#88552F',
  accentText: '#88552F',
  accentIcon: '#88552F',
  outline: '#88552F',
  primaryLight: '#F2E3D0',
  primaryDark: '#6B4224',
  accent: '#B4472E',
  success: '#4D6B32',
  warning: '#8A5A10',
  error: '#A8352F',
  textPrimary: '#2A2019',
  textSecondary: '#6E6054',
  textDisabled: '#7A6B5E',
  textInverse: '#FFFFFF',
  onPhoto: '#FFFFFF',
  border: '#E8DDCE',
  borderLight: '#D9CBB8',
  tabBar: '#FFFDF9',
  tabBarActive: '#2A2019',
  tabBarInactive: '#6E6054',
  shadow: '#3B271612',
  /** A raised button or a segment's thumb, a step above every surface (as Norish's thumb). */
  thumb: '#FFFFFF',
  /** Grouped rows inside a sheet (Norish's sand). */
  sand: '#F3ECE2',
};

export type ThemeColors = typeof lightColors;

export const darkColors: ThemeColors = {
  background: '#16110D',
  surface: '#211A14',
  surfaceElevated: '#2C231B',
  primary: '#E9B47C',
  accentText: '#E9B47C',
  accentIcon: '#E9B47C',
  outline: '#E9B47C',
  primaryLight: '#3B2D20',
  primaryDark: '#F5D2AA',
  accent: '#F0A07E',
  success: '#A9CF8E',
  warning: '#EBC680',
  error: '#F4A9A0',
  textPrimary: '#F6EEE5',
  textSecondary: '#CDBDAB',
  textDisabled: '#AE9E8C',
  textInverse: '#2A1A0C',
  onPhoto: '#FFFFFF',
  border: '#3E3127',
  borderLight: '#54443A',
  tabBar: '#211A14',
  tabBarActive: '#F6EEE5',
  tabBarInactive: '#CDBDAB',
  shadow: '#05030229',
  thumb: '#3A2F25',
  sand: '#2C231B',
};

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = typeof THEME_PREFERENCES[number];

export function parseThemePreference(value: string | null): ThemePreference {
  return THEME_PREFERENCES.find(option => option === value) ?? 'system';
}

// Fixed tones keep custom accents readable across surfaces and backdrops.
export const ACCENT_PRESETS = ['caramel', 'tomato', 'olive', 'blueberry', 'plum', 'slate', 'norish', 'neutral'] as const;
export const BACKDROP_PRESETS = ['espresso', 'charcoal', 'night', 'forest', 'aubergine', 'norish'] as const;
export type AccentPreset = typeof ACCENT_PRESETS[number];
export type BackdropPreset = typeof BACKDROP_PRESETS[number];

const accentPresets = {
  neutral: { primary: '#333333', primaryLight: '#EAEAEA', primaryDark: '#1D1D1D' },
  caramel: { primary: '#88552F', primaryLight: '#F2E3D0', primaryDark: '#6B4224' },
  tomato: { primary: '#A23B28', primaryLight: '#F8E3DC', primaryDark: '#7C2C1D' },
  olive: { primary: '#56662B', primaryLight: '#E9EDD8', primaryDark: '#414D1F' },
  blueberry: { primary: '#3A5888', primaryLight: '#E2E8F3', primaryDark: '#2B4268' },
  plum: { primary: '#76395F', primaryLight: '#F2E2EC', primaryDark: '#582A47' },
  slate: { primary: '#4C5864', primaryLight: '#E5E8EB', primaryDark: '#38414A' },
  // Norish's own light theme (its HeroUI tokens, converted from OKLCH): sage green on warm paper.
  norish: { primary: '#336640', primaryLight: '#E2EEE4', primaryDark: '#24502F', background: '#F8F3E7', surface: '#FFFFFF',
    surfaceElevated: '#ECE7DE', border: '#E0DCD4', borderLight: '#D6D1C8', textPrimary: '#181918', textSecondary: '#5F5B55', tabBar: '#FFFFFF', sand: '#F1EDE4' },
} satisfies Record<AccentPreset, Pick<ThemeColors, 'primary' | 'primaryLight' | 'primaryDark'> & Partial<ThemeColors>>;

const backdropPresets = {
  espresso: { background: '#16110D', surface: '#211A14', surfaceElevated: '#2C231B', primaryLight: '#3B2D20', border: '#3E3127', borderLight: '#54443A', thumb: '#3A2F25', sand: '#2C231B' },
  charcoal: { background: '#121212', surface: '#1C1C1C', surfaceElevated: '#272727', primaryLight: '#36302A', border: '#333333', borderLight: '#4A4A4A', thumb: '#333333', sand: '#272727' },
  night: { background: '#0E1320', surface: '#171E2E', surfaceElevated: '#212A3D', primaryLight: '#33302F', border: '#2B3549', borderLight: '#3F4A63', thumb: '#2B3549', sand: '#212A3D' },
  forest: { background: '#0E1511', surface: '#17211B', surfaceElevated: '#212D25', primaryLight: '#33322A', border: '#2B3A31', borderLight: '#3F5146', thumb: '#2B3A31', sand: '#212D25' },
  aubergine: { background: '#160E15', surface: '#21161F', surfaceElevated: '#2D1F2A', primaryLight: '#3A2B2C', border: '#3D2B38', borderLight: '#54404E', thumb: '#3D2B38', sand: '#2D1F2A' },
  // Norish's own dark theme: warm graphite with its sage green as the action colour.
  norish: { background: '#14110D', surface: '#201E1A', surfaceElevated: '#272521', primaryLight: '#24382A', border: '#32302C', borderLight: '#3A3732', thumb: '#3A3732', sand: '#2D2B26',
    primary: '#76BE86', primaryDark: '#A2ECB1', textInverse: '#0F2416', tabBarActive: '#FBFCFC' },
} satisfies Record<BackdropPreset, Pick<ThemeColors, 'background' | 'surface' | 'surfaceElevated' | 'primaryLight' | 'border' | 'borderLight' | 'thumb' | 'sand'> & Partial<ThemeColors>>;

export function parseAccentPreset(value: string | null): AccentPreset {
  return ACCENT_PRESETS.find(option => option === value) ?? 'caramel';
}
export function parseBackdropPreset(value: string | null): BackdropPreset {
  return BACKDROP_PRESETS.find(option => option === value) ?? 'espresso';
}

export const darkAccents = {
  caramel: { primary: '#E9B47C', primaryLight: '#3B2D20', primaryDark: '#F5D2AA' },
  tomato: { primary: '#FFAB98', primaryLight: '#402925', primaryDark: '#FFCEC1' },
  olive: { primary: '#C2D589', primaryLight: '#2D361F', primaryDark: '#E7F5BB' },
  blueberry: { primary: '#9CC6FF', primaryLight: '#20334B', primaryDark: '#D3E5FF' },
  plum: { primary: '#EEAFD6', primaryLight: '#402739', primaryDark: '#FFD2ED' },
  slate: { primary: '#BBCADE', primaryLight: '#28333F', primaryDark: '#DCE7F4' },
  norish: { primary: '#76BE86', primaryLight: '#24382A', primaryDark: '#A2ECB1' },
  neutral: { primary: '#F5F5F5', primaryLight: '#323232', primaryDark: '#FFFFFF' },
} satisfies Record<AccentPreset, Pick<ThemeColors, 'primary' | 'primaryLight' | 'primaryDark'>>;

export interface AppearanceOptions {
  darkAccent: AccentPreset | null;
  outline: AccentPreset | null;
  accentText: AccentPreset | null;
  accentIcon: AccentPreset | null;
}

export function parseAppearanceOptions(raw: string | null): AppearanceOptions {
  let data: Partial<AppearanceOptions> = {};
  try {
    if (raw) data = JSON.parse(raw) ?? {};
  } catch {
    // Older installs and invalid values inherit the palette.
  }
  const tone = (value: AccentPreset | null | undefined) => ACCENT_PRESETS.find(id => id === value) ?? null;
  return {
    darkAccent: tone(data.darkAccent), outline: tone(data.outline),
    accentText: tone(data.accentText), accentIcon: tone(data.accentIcon),
  };
}

function withTints(colors: ThemeColors, dark: boolean, options?: AppearanceOptions): ThemeColors {
  const tones = dark ? darkAccents : accentPresets;
  const resolve = (id?: AccentPreset | null) => id ? tones[id].primary : colors.primary;
  return { ...colors, outline: resolve(options?.outline), accentText: resolve(options?.accentText), accentIcon: resolve(options?.accentIcon) };
}

export function lightPalette(accent: AccentPreset): ThemeColors {
  return withTints({ ...lightColors, ...accentPresets[accent] }, false);
}
export function darkPalette(backdrop: BackdropPreset): ThemeColors {
  const tones = backdropPresets[backdrop];
  return withTints({ ...darkColors, ...tones, tabBar: tones.surface }, true);
}

export function appearancePalette(theme: 'dark' | 'light', accent: AccentPreset, backdrop: BackdropPreset, options: AppearanceOptions) {
  if (theme === 'light') return withTints(lightPalette(accent), false, options);
  const base = darkPalette(backdrop);
  return withTints(options.darkAccent ? { ...base, ...darkAccents[options.darkAccent] } : base, true, options);
}

/** HeroUI reads these CSS variables; they mirror the semantic colors used by StyleSheet screens. */
export function heroUiVariables(colors: ThemeColors) {
  return {
    '--background': colors.background, '--foreground': colors.textPrimary,
    '--surface': colors.surface, '--surface-foreground': colors.textPrimary,
    '--surface-secondary': colors.surfaceElevated, '--surface-secondary-foreground': colors.textPrimary,
    '--surface-tertiary': colors.primaryLight, '--surface-tertiary-foreground': colors.accentText,
    '--muted': colors.textSecondary, '--accent': colors.primary, '--accent-foreground': colors.textInverse,
    '--default': colors.surfaceElevated, '--default-foreground': colors.textPrimary, '--border': colors.border,
    '--field-background': colors.surface, '--field-foreground': colors.textPrimary,
    '--field-placeholder': colors.textDisabled, '--field-border': colors.borderLight, '--focus': colors.outline,
    '--accent-icon': colors.accentIcon, '--accent-text': colors.accentText,
  };
}
