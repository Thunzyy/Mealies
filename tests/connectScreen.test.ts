import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');

test('the sign-in logo keeps the original apron colours', () => {
  const screen = read('src/screens/auth/ConnectScreen.tsx');
  assert.match(screen, /<Image source=\{APP_LOGO\} style=\{styles\.logo\}/);
  assert.doesNotMatch(screen, /logo:\s*\{[^}]*tintColor/);
});

test('the Connect bar rides on the keyboard instead of jumping after it', () => {
  const screen = read('src/screens/auth/ConnectScreen.tsx');
  assert.doesNotMatch(screen, /KeyboardAvoidingView/);
  assert.match(screen, /const keyboardLift = useKeyboardLift\(\);/);
  assert.match(screen, /<Animated\.View style=\{\[styles\.footer, footerLift\]\}>/);
  const lift = read('src/hooks/useKeyboardLift.ts');
  assert.match(lift, /Keyboard\.addListener\('keyboardWillChangeFrame', move\)/);
  assert.match(lift, /withTiming\(covered, \{ duration: event\.duration/);
});

test('a complete address opens the sign-in step on its own, without touching what was typed', () => {
  const screen = read('src/screens/auth/ConnectScreen.tsx');
  assert.match(screen, /if \(server !== null \|\| !isCompleteServerAddress\(serverUrl\)\) return undefined;/);
  assert.match(screen, /setTimeout\(\(\) => checkTypedAddress\(serverUrl\), ADDRESS_PAUSE_MS\)/);
  assert.match(screen, /if \(!whileTyping\) setServerUrl\(url\);/);
  // Typing on drops the check still running for the shorter address.
  assert.match(screen, /if \(server !== null && normalizeServerUrl\(value\) === server\) return;\n\s+checkRun\.current \+= 1;/);
});

test('each server opens on its default method with Advanced closed', () => {
  const screen = read('src/screens/auth/ConnectScreen.tsx');
  assert.match(screen, /setMethod\(next\.defaultMethod\);\n\s+setAdvancedOpen\(false\);/);
});

test('the sign-in menu shows each method with its icon', () => {
  const step = read('src/screens/auth/ConnectSignInStep.tsx');
  assert.match(step, /options=\{methods\.map\(key => \(\{ key, label: methodLabels\[key\], icon: METHOD_ICONS\[key\] \}\)\)\}/);
  assert.match(step, /password: 'user', 'api-token': 'key', browser: 'globe'/);
});
