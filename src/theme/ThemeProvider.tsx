import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Uniwind, useUniwind } from 'uniwind';
import * as SystemUI from 'expo-system-ui';
import {
  appearancePalette, heroUiVariables, parseAppearanceOptions, type AppearanceOptions, parseAccentPreset, parseBackdropPreset, parseThemePreference,
  type AccentPreset, type BackdropPreset, type ThemeColors, type ThemePreference,
} from './palettes';

const OPTIONS_KEY = 'mealie_mobile.appearance.options';
const THEME_KEY = 'mealie_mobile.appearance';
const ACCENT_KEY = 'mealie_mobile.appearance.accent';
const BACKDROP_KEY = 'mealie_mobile.appearance.backdrop';

// HeroUI components read CSS variables; keep them on the same presets as StyleSheet screens.
function applyPresets(accent: AccentPreset, backdrop: BackdropPreset, options: AppearanceOptions) {
  Uniwind.updateCSSVariables('light', heroUiVariables(appearancePalette('light', accent, backdrop, options)));
  Uniwind.updateCSSVariables('dark', heroUiVariables(appearancePalette('dark', accent, backdrop, options)));
}

interface ThemeContextValue {
  colors: ThemeColors;
  theme: 'light' | 'dark';
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
  /** Action color in light mode and backdrop in dark mode, each from a fixed preset list. */
  accent: AccentPreset;
  backdrop: BackdropPreset;
  setAccent: (accent: AccentPreset) => Promise<void>;
  setBackdrop: (backdrop: BackdropPreset) => Promise<void>;
  options: AppearanceOptions;
  setOptions: (options: AppearanceOptions) => Promise<void>;
  saving: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { theme: activeTheme } = useUniwind();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [accent, setAccentState] = useState<AccentPreset>('caramel');
  const [backdrop, setBackdropState] = useState<BackdropPreset>('espresso');
  const [options, setOptionsState] = useState(() => parseAppearanceOptions(null));
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const writeInProgress = useRef(false);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      let savedOptions = parseAppearanceOptions(null);
      let saved: ThemePreference = 'system';
      let savedAccent: AccentPreset = 'caramel';
      let savedBackdrop: BackdropPreset = 'espresso';
      try {
        const [theme, tone, base, custom] = await Promise.all([THEME_KEY, ACCENT_KEY, BACKDROP_KEY, OPTIONS_KEY].map(key => AsyncStorage.getItem(key)));
        savedOptions = parseAppearanceOptions(custom);
        saved = parseThemePreference(theme);
        savedAccent = parseAccentPreset(tone);
        savedBackdrop = parseBackdropPreset(base);
      } catch {
        // A missing preference must not block access to the app.
      }
      if (!active) return;
      applyPresets(savedAccent, savedBackdrop, savedOptions);
      setOptionsState(savedOptions);
      Uniwind.setTheme(saved);
      setPreferenceState(saved);
      setAccentState(savedAccent);
      setBackdropState(savedBackdrop);
      setReady(true);
    };
    void initialize();
    return () => { active = false; };
  }, []);

  // One write at a time; each choice is applied only after storage confirms,
  // so errors never look like a saved choice.
  const save = useCallback(async (key: string, value: string, apply: () => void) => {
    if (writeInProgress.current) return;
    writeInProgress.current = true;
    setSaving(true);
    try {
      await AsyncStorage.setItem(key, value);
      apply();
    } finally {
      writeInProgress.current = false;
      setSaving(false);
    }
  }, []);
  const setPreference = useCallback((next: ThemePreference) => save(THEME_KEY, next, () => {
    Uniwind.setTheme(next);
    setPreferenceState(next);
  }), [save]);
  const setAccent = useCallback((next: AccentPreset) => save(ACCENT_KEY, next, () => {
    applyPresets(next, backdrop, options);
    setAccentState(next);
  }), [save, backdrop, options]);
  const setBackdrop = useCallback((next: BackdropPreset) => save(BACKDROP_KEY, next, () => {
    applyPresets(accent, next, options);
    setBackdropState(next);
  }), [save, accent, options]);
  const setOptions = useCallback((next: AppearanceOptions) => save(OPTIONS_KEY, JSON.stringify(next), () => {
    applyPresets(accent, backdrop, next);
    setOptionsState(next);
  }), [save, accent, backdrop]);

  const theme = activeTheme === 'dark' ? 'dark' : 'light';
  const value = useMemo<ThemeContextValue>(() => ({
    colors: appearancePalette(theme, accent, backdrop, options),
    options, setOptions,
    theme, preference, setPreference, accent, backdrop, setAccent, setBackdrop, saving,
  }), [theme, preference, setPreference, accent, backdrop, setAccent, setBackdrop, saving, options, setOptions]);

  // The native root view shows behind modals, transitions and the first frame;
  // left unset, iOS paints it pure black in dark mode.
  const { background } = value.colors;
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(background).catch(() => undefined);
  }, [background]);

  if (!ready) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme requires ThemeProvider');
  return context;
}

type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function useThemedStyles<T extends NamedStyles<T>>(factory: (colors: ThemeColors) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors), [factory, colors]);
}
