import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// iOS paints the native root view pure black in dark mode wherever React has not
// drawn yet (before the first render, behind modals and transitions).
test('the native root background follows the active palette', () => {
  const provider = readFileSync('src/theme/ThemeProvider.tsx', 'utf8');
  assert.match(provider, /from 'expo-system-ui'/);
  assert.match(provider, /const \{ background \} = value\.colors;/);
  assert.match(provider, /SystemUI\.setBackgroundColorAsync\(background\)[\s\S]*\}, \[background\]\);/);
  const { expo } = JSON.parse(readFileSync('app.json', 'utf8'));
  assert.equal(expo.backgroundColor, '#F7F2EA');
});

test('the splash screen stays until the themed app can render', () => {
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /SplashScreen\.preventAutoHideAsync\(\)/);
  assert.match(app, /SplashScreen\.hideAsync\(\)/);
});
