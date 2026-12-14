import { KeyboardAvoidingView, StyleSheet, View, type KeyboardAvoidingViewProps } from 'react-native';

interface Props extends KeyboardAvoidingViewProps {
  /** Safe-area bottom (Android navigation bar, iOS home indicator) plus any extra breathing room. */
  bottomInset: number;
}

/**
 * KeyboardAvoidingView that keeps the safe-area bottom. React Native composes the keyboard
 * padding after the style it receives, so a paddingBottom given there is reset to 0 while the
 * keyboard is closed and footers slide under the Android navigation bar. The inset and the
 * backdrop live on an outer view instead; the keyboard padding then only covers what lies above.
 */
export default function SafeKeyboardAvoidingView({ bottomInset, style, pointerEvents, ...props }: Props) {
  const { backgroundColor, ...inner } = StyleSheet.flatten(style) ?? {};
  return <View pointerEvents={pointerEvents} style={{ flex: 1, paddingBottom: bottomInset, backgroundColor }}>
    <KeyboardAvoidingView {...props} pointerEvents={pointerEvents} style={{ ...inner, flex: 1 }} />
  </View>;
}
