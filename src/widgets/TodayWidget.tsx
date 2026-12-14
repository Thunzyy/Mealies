import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, monospacedDigit, padding, tint } from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { HomeWidgetProps } from '../lib/homeWidgets';

/** Today's meals: medium shows three rows from the next meal on, large the whole day and the
 * calories bar. Same `'widget'` directive rules as NextMealWidget: arguments and Expo UI only. */
export function TodayWidgetLayout(props: HomeWidgetProps, environment: WidgetEnvironment) {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const background = dark ? '#16110D' : '#F7F2EA';
  const text = dark ? '#F6EEE5' : '#2A2019';
  const muted = dark ? '#CDBDAB' : '#6E6054';
  const accent = dark ? '#E9B47C' : '#88552F';
  const danger = dark ? '#F4A9A0' : '#A8352F';
  const large = environment.widgetFamily === 'systemLarge' || environment.widgetFamily === 'systemExtraLarge';
  const meals = large ? props.meals : props.shortMeals;
  const more = large ? props.more : props.shortMore;
  const calories = props.calories;

  // The next meal is marked by its icon and weight, not by colour alone.
  const row = (meal: HomeWidgetProps['meals'][number], index: number) => (
    <HStack key={index} spacing={8}>
      <Image systemName={meal.next ? 'fork.knife.circle.fill' : 'circle'} size={meal.next ? 16 : 8} color={meal.next ? accent : muted} />
      <VStack alignment="leading" spacing={1}>
        <Text modifiers={[font({ textStyle: 'caption', weight: meal.next ? 'semibold' : 'regular' }), monospacedDigit(), foregroundStyle(meal.next ? accent : muted), lineLimit(1)]}>
          {meal.time ? `${meal.label} · ${meal.time}` : meal.label}
        </Text>
        <Text modifiers={[font({ textStyle: 'subheadline', weight: meal.next ? 'semibold' : 'regular' }), foregroundStyle(text), lineLimit(1)]}>{meal.dishes}</Text>
      </VStack>
      <Spacer />
      {meal.kcal ? <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(muted)]}>{meal.kcal}</Text> : null}
    </HStack>
  );

  return (
    <VStack alignment="leading" spacing={large ? 10 : 6} modifiers={[containerBackground(background, 'widget')]}>
      <HStack spacing={6}>
        <Image systemName="calendar" size={13} color={accent} />
        <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), foregroundStyle(accent), lineLimit(1)]}>{props.dayTitle}</Text>
        <Spacer />
        {calories && !large ? (
          <HStack spacing={3}>
            {calories.over ? <Image systemName="exclamationmark.triangle.fill" size={11} color={danger} /> : <Image systemName="flame" size={11} color={muted} />}
            <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(calories.over ? danger : muted), lineLimit(1)]}>{calories.remainingText}</Text>
          </HStack>
        ) : null}
      </HStack>
      {meals.length ? meals.map(row) : (
        <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(muted)]}>{props.emptyText}</Text>
      )}
      {more ? <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle(muted), padding({ leading: 24 })]}>{more}</Text> : null}
      <Spacer />
      {calories && large ? (
        <VStack alignment="leading" spacing={4}>
          <HStack spacing={4}>
            {calories.over ? <Image systemName="exclamationmark.triangle.fill" size={12} color={danger} /> : <Image systemName="flame" size={12} color={accent} />}
            <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), monospacedDigit(), foregroundStyle(calories.over ? danger : text)]}>{calories.remainingText}</Text>
            <Spacer />
            <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(muted)]}>{calories.plannedText}</Text>
          </HStack>
          <ProgressView value={calories.progress} modifiers={[tint(calories.over ? danger : accent)]} />
          {calories.missingText ? <Text modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(muted)]}>{calories.missingText}</Text> : null}
        </VStack>
      ) : null}
    </VStack>
  );
}
