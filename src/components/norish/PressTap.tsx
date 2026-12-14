// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/press-tap.tsx,
// licensed under the GNU AGPL-3.0. Changes: the tap is a Pressable (`PressTapTarget`) inside the card
// instead of a gesture-handler tap over it, so a button on the card (a heart) keeps its own press and
// does not dip the card; `style` places the card frame that springs.
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from './PressableScale';

const PressTapContext = createContext<ReturnType<typeof usePressScale>['press'] | null>(null);

/** A card that springs smaller under the finger while its `PressTapTarget` is pressed (no dip
 * under Reduce Motion). `style` is the card's place in its list: width and margins. */
export function PressTap({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { style: scaled, press } = usePressScale();
  return <PressTapContext.Provider value={press}>
    <Animated.View style={[style, scaled]}>{children}</Animated.View>
  </PressTapContext.Provider>;
}

/** The part of a `PressTap` card that opens it on a tap; its press dips the whole card. */
export function PressTapTarget({ onPress, onPressIn, onPressOut, ...props }: ComponentProps<typeof Pressable>) {
  const press = useContext(PressTapContext);
  return <Pressable {...props}
    onPress={event => { press?.(false, true); onPress?.(event); }}
    onPressIn={event => { press?.(true); onPressIn?.(event); }}
    onPressOut={event => { press?.(false); onPressOut?.(event); }} />;
}
