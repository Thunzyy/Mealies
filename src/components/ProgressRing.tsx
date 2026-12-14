import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../theme';

interface Props {
  size: number;
  stroke: number;
  /** 0 to 1; capped at a full ring. */
  ratio: number;
  color: string;
  /** 1 draws a full circle from the top; 0.75 a gauge that opens at the bottom. */
  span?: number;
  children?: ReactNode;
}

/** A ring or gauge around its content (a value, an icon). Decorative: the parent carries the spoken value. */
export default function ProgressRing({ size, stroke, ratio, color, span = 1, children }: Props) {
  const { colors } = useTheme();
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * span;
  const filled = arc * Math.max(0, Math.min(1, ratio));
  // A full ring starts at the top; a gauge starts at the bottom left so its opening faces down.
  const rotation = span >= 1 ? -90 : 90 + (360 * (1 - span)) / 2;
  const transform = `rotate(${rotation} ${size / 2} ${size / 2})`;
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={size / 2} cy={size / 2} r={radius} stroke={colors.border} strokeWidth={stroke} fill="none"
        strokeLinecap="round" strokeDasharray={`${arc} ${circumference}`} transform={transform} />
      {filled > 0 && <Circle cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={stroke} fill="none"
        strokeLinecap="round" strokeDasharray={`${filled} ${circumference}`} transform={transform} />}
    </Svg>
    {children}
  </View>;
}
