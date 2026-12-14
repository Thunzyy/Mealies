import { useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { resolveStepImage } from '../lib/stepMedia';
import { corners, useThemedStyles, type ThemeColors } from '../theme';

/** A photo written in a step's text; the server token is sent only to the server. */
export default function StepPhoto({ src, style, label }: { src: string; style?: StyleProp<ViewStyle>; label: string }) {
  const { serverUrl, token } = useAuth();
  const styles = useThemedStyles(createStyles);
  const [failed, setFailed] = useState(false);
  const resolved = resolveStepImage(serverUrl, src);
  const protectedSource = useAuthenticatedImage(resolved?.authenticated ? resolved.url : undefined, token);
  const source = resolved?.authenticated ? protectedSource : resolved ? { uri: resolved.url } : undefined;
  if (!resolved || failed) return null;
  return <View style={[styles.frame, style]} accessible accessibilityRole="image" accessibilityLabel={label}>
    {source ? <Image source={source} style={styles.image} resizeMode="cover" onError={() => setFailed(true)} /> : null}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: { width: '100%', aspectRatio: 4 / 3, overflow: 'hidden', borderRadius: corners.image, backgroundColor: colors.surfaceElevated },
  image: { width: '100%', height: '100%' },
});
