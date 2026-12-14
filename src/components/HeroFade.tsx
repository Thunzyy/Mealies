import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme';

/** The bottom of a hero photo melting into the page, so the title below reads as part of the picture. */
export default function HeroFade({ height = 160 }: { height?: number }) {
  const { colors } = useTheme();
  return <View pointerEvents="none" style={[styles.fade, { height }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    {/* Replace the native SVG when the 90 pt placeholder becomes a 160 pt photo fade.
        A reused percentage viewport can keep the old drawing height on iOS. */}
    <Svg key={height} width="100%" height={height}>
      <Defs>
        <LinearGradient id="heroFade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.background} stopOpacity={0} />
          <Stop offset="0.6" stopColor={colors.background} stopOpacity={0.75} />
          <Stop offset="1" stopColor={colors.background} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={height} fill="url(#heroFade)" />
    </Svg>
  </View>;
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
