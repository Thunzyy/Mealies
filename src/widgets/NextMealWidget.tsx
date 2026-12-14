import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { HomeWidgetProps } from '../lib/homeWidgets';

/** Next meal: home screen (small) and Lock Screen (rectangular, inline).
 * The `'widget'` directive serialises this function into the widget extension: it may only use
 * its arguments and the Expo UI components and modifiers imported above, never other module code
 * or object spread. SF Symbols are used because Lucide cannot render inside WidgetKit. */
export function NextMealWidgetLayout(props: HomeWidgetProps, environment: WidgetEnvironment) {
  'widget';
  // App palette: cream and caramel by day, espresso and saffron at night.
  const dark = environment.colorScheme === 'dark';
  const background = dark ? '#16110D' : '#F7F2EA';
  const text = dark ? '#F6EEE5' : '#2A2019';
  const muted = dark ? '#CDBDAB' : '#6E6054';
  const accent = dark ? '#E9B47C' : '#88552F';
  const next = props.next;
  const family = environment.widgetFamily;

  if (family === 'accessoryInline') {
    return <Text modifiers={[containerBackground('clear', 'widget')]}>{next ? `${next.label} ${next.when} · ${next.dishes}` : props.emptyText}</Text>;
  }

  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName="fork.knife" size={12} />
          <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1)]}>{next ? `${next.label} · ${next.when}` : props.nextHeading}</Text>
        </HStack>
        <Text modifiers={[font({ textStyle: 'body' }), lineLimit(2)]}>{next ? next.dishes : props.emptyText}</Text>
      </VStack>
    );
  }

  return (
    <HStack modifiers={[containerBackground(background, 'widget')]}>
      <VStack alignment="leading" spacing={4}>
        <HStack spacing={4}>
          <Image systemName="fork.knife" size={13} color={accent} />
          <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), foregroundStyle(accent), lineLimit(1)]}>{props.nextHeading}</Text>
        </HStack>
        {next ? (
          <VStack alignment="leading" spacing={2} modifiers={[padding({ top: 4 })]}>
            <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), foregroundStyle(text), lineLimit(1)]}>{next.label}</Text>
            <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(muted), lineLimit(1)]}>{next.when}</Text>
            <Text modifiers={[font({ textStyle: 'headline' }), foregroundStyle(text), lineLimit(3)]}>{next.dishes}</Text>
          </VStack>
        ) : (
          <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(muted), lineLimit(3), padding({ top: 4 })]}>{props.emptyText}</Text>
        )}
        <Spacer />
        {next && next.kcal ? (
          <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(muted), lineLimit(1)]}>{next.kcal}</Text>
        ) : null}
      </VStack>
      <Spacer />
    </HStack>
  );
}
