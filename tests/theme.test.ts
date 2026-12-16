import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  ACCENT_PRESETS, BACKDROP_PRESETS, darkColors, darkPalette, heroUiVariables, lightColors, lightPalette,
  appearancePalette, parseAppearanceOptions, parseAccentPreset, parseBackdropPreset, parseThemePreference,
} from '../src/theme/palettes';

function luminance(hex: string) {
  const channels = [1, 3, 5].map(index => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('every light accent and dark backdrop keeps body text, secondary text and action labels readable', () => {
  const palettes = [...ACCENT_PRESETS.map(lightPalette), ...BACKDROP_PRESETS.map(darkPalette)];
  for (const colors of palettes) {
    for (const surface of [colors.background, colors.surface, colors.surfaceElevated]) {
      for (const text of [colors.textPrimary, colors.textSecondary]) {
        assert.ok(contrast(text, surface) >= 4.5, `${text} on ${surface}`);
      }
    }
    assert.ok(contrast(colors.textInverse, colors.primary) >= 4.5);
    assert.ok(contrast(colors.primary, colors.primaryLight) >= 4.5);
    assert.ok(contrast(colors.error, colors.surface) >= 4.5);
    assert.ok(contrast(colors.warning, colors.surface) >= 4.5);
    assert.ok(contrast(colors.warning, colors.primaryLight) >= 4.5);
    assert.ok(contrast(colors.textInverse, colors.warning) >= 4.5);
    assert.equal(colors.onPhoto, '#FFFFFF');
  }
});

test('HeroUI variables match legacy screen palettes in both themes', () => {
  const css = readFileSync(new URL('../global.css', import.meta.url), 'utf8');
  const roles = { background: 'background', foreground: 'textPrimary', surface: 'surface', accent: 'primary', 'accent-text': 'accentText', 'accent-icon': 'accentIcon', focus: 'outline', 'accent-foreground': 'textInverse', muted: 'textSecondary', 'field-placeholder': 'textDisabled' } as const;
  for (const [name, palette] of [['light', lightColors], ['dark', darkColors]] as const) {
    const block = css.match(new RegExp(`@variant ${name} \\{([^}]+)\\}`))?.[1];
    assert.ok(block, `Missing ${name} CSS variant`);
    for (const [variable, token] of Object.entries(roles)) {
      assert.ok(block.includes(`--${variable}: ${palette[token]};`), `${name} ${variable} drift`);
    }
  }
});

test('missing or corrupt appearance preferences follow the device', () => {
  for (const value of [null, '', 'undefined', 'Dark', 'unknown']) assert.equal(parseThemePreference(value), 'system');
  assert.equal(parseThemePreference('dark'), 'dark');
  assert.equal(parseThemePreference('light'), 'light');
});

test('the default presets are the documented palettes and HeroUI variables follow each preset', () => {
  assert.deepEqual(lightPalette('caramel'), lightColors);
  assert.deepEqual(darkPalette('espresso'), darkColors);
  const plum = heroUiVariables(lightPalette('plum'));
  assert.equal(plum['--accent'], lightPalette('plum').primary);
  assert.equal(plum['--surface-tertiary'], lightPalette('plum').primaryLight);
  const night = heroUiVariables(darkPalette('night'));
  assert.equal(night['--background'], darkPalette('night').background);
  assert.equal(night['--accent'], darkColors.primary, 'the dark backdrop keeps the saffron action color');
});

test('missing or corrupt color presets fall back to caramel and espresso', () => {
  for (const value of [null, '', 'green', 'Caramel']) {
    assert.equal(parseAccentPreset(value), 'caramel');
    assert.equal(parseBackdropPreset(value), 'espresso');
  }
  assert.equal(parseAccentPreset('olive'), 'olive');
  assert.equal(parseBackdropPreset('night'), 'night');
});

test('raised buttons and sheet groups keep text readable in every preset', () => {
  const palettes = [...ACCENT_PRESETS.map(lightPalette), ...BACKDROP_PRESETS.map(darkPalette)];
  for (const colors of palettes) {
    for (const surface of [colors.thumb, colors.sand]) {
      assert.ok(contrast(colors.textPrimary, surface) >= 4.5, `${colors.textPrimary} on ${surface}`);
      assert.ok(contrast(colors.textSecondary, surface) >= 4.5, `${colors.textSecondary} on ${surface}`);
    }
  }
});

test('appearance roles inherit by default and tolerate corrupt stored options independently', () => {
  const defaults = parseAppearanceOptions(null);
  for (const raw of ['null', '[]', 'invalid', '{"glass":true,"outline":"#FFF"}']) {
    assert.deepEqual(parseAppearanceOptions(raw), defaults);
  }
  const options = parseAppearanceOptions('{"darkAccent":"plum","accentIcon":"neutral","accentText":"tomato","outline":"bad","glass":false}');
  assert.deepEqual(options, { darkAccent: 'plum', accentIcon: 'neutral', accentText: 'tomato', outline: null });
  for (const theme of ['light', 'dark'] as const) for (const backdrop of BACKDROP_PRESETS) {
    const base = appearancePalette(theme, 'olive', backdrop, defaults);
    assert.deepEqual(base, theme === 'dark' ? darkPalette(backdrop) : lightPalette('olive'));
    const colors = appearancePalette(theme, 'olive', backdrop, options);
    assert.equal(colors.background, base.background);
    assert.equal(colors.primary, theme === 'light' ? base.primary : '#EEAFD6');
    assert.equal(colors.outline, colors.primary);
    assert.equal(colors.accentIcon, theme === 'light' ? '#333333' : '#F5F5F5');
    assert.equal(colors.accentText, theme === 'light' ? '#A23B28' : '#FFAB98');
    const vars = heroUiVariables(colors);
    assert.equal(vars['--accent-text'], colors.accentText);
    assert.equal(vars['--accent-icon'], colors.accentIcon);
    assert.equal(vars['--focus'], colors.outline);
  }
});

test('each custom tint stays readable with every button tone and backdrop', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const backdrop of BACKDROP_PRESETS) {
      for (const accent of ACCENT_PRESETS) {
        for (const tint of [null, ...ACCENT_PRESETS]) {
          const colors = appearancePalette(theme, accent, backdrop, {
            darkAccent: accent, accentText: tint, accentIcon: tint, outline: tint,
          });
          assert.ok(contrast(colors.primary, colors.textInverse) >= 4.5);
          for (const surface of [colors.background, colors.surface, colors.surfaceElevated, colors.sand, colors.thumb, colors.primaryLight]) {
            for (const ink of [colors.accentText, colors.accentIcon, colors.outline]) {
              assert.ok(contrast(ink, surface) >= 4.5, `${ink} on ${surface}`);
            }
          }
        }
      }
    }
  }
});
