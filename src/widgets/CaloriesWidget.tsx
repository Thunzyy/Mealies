import { Gauge, HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, gaugeStyle, lineLimit, monospacedDigit, tint } from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { HomeWidgetProps } from '../lib/homeWidgets';

/** Calories left to plan today: home screen (small) and Lock Screen (circular gauge, rectangular).
 * Same `'widget'` directive rules as NextMealWidget: arguments and Expo UI only. */
export function CaloriesWidgetLayout(props: HomeWidgetProps, environment: WidgetEnvironment) {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const background = dark ? '#16110D' : '#F7F2EA';
  const text = dark ? '#F6EEE5' : '#2A2019';
  const muted = dark ? '#CDBDAB' : '#6E6054';
  const accent = dark ? '#E9B47C' : '#88552F';
  const danger = dark ? '#F4A9A0' : '#A8352F';
  const calories = props.calories;
  const family = environment.widgetFamily;
  // An excess carries a warning symbol as well as its words.
  const symbol = calories && calories.over ? 'exclamationmark.triangle.fill' : 'flame.fill';
  const message = props.state === 'ready' ? props.noGoalText : props.emptyText;

  if (family === 'accessoryCircular') {
    return calories ? (
      <Gauge value={calories.progress} modifiers={[gaugeStyle('circularCapacity'), containerBackground('clear', 'widget')]}
        currentValueLabel={<Image systemName={symbol} size={14} />} />
    ) : <Image systemName="flame" size={18} modifiers={[containerBackground('clear', 'widget')]} />;
  }

  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={2} modifiers={[containerBackground('clear', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={12} />
          <Text modifiers={[font({ textStyle: 'headline' }), monospacedDigit(), lineLimit(1)]}>{calories ? calories.remainingText : props.caloriesHeading}</Text>
        </HStack>
        {calories ? <ProgressView value={calories.progress} /> : null}
        <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), lineLimit(1)]}>{calories ? calories.plannedText : message}</Text>
      </VStack>
    );
  }

  return (
    <HStack modifiers={[containerBackground(background, 'widget')]}>
      <VStack alignment="leading" spacing={6}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={13} color={calories && calories.over ? danger : accent} />
          <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), foregroundStyle(accent), lineLimit(1)]}>{props.caloriesHeading}</Text>
        </HStack>
        {calories ? (
          <VStack alignment="leading" spacing={6}>
            <Text modifiers={[font({ textStyle: 'title3', weight: 'bold' }), monospacedDigit(), foregroundStyle(calories.over ? danger : text), lineLimit(3)]}>{calories.remainingText}</Text>
            <Spacer />
            <ProgressView value={calories.progress} modifiers={[tint(calories.over ? danger : accent)]} />
            <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(muted), lineLimit(2)]}>{calories.plannedText}</Text>
            {calories.missingText ? <Text modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(muted), lineLimit(1)]}>{calories.missingText}</Text> : null}
          </VStack>
        ) : (
          <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(muted), lineLimit(3)]}>{message}</Text>
        )}
      </VStack>
      <Spacer />
    </HStack>
  );
}
