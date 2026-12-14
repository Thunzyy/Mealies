import { Button, HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { accessibilityLabel, buttonStyle, font, foregroundStyle, lineLimit, monospacedDigit, padding, tint, truncationMode } from '@expo/ui/swift-ui/modifiers';
import type { LiveActivityEnvironment, LiveActivityLayout } from 'expo-widgets';
import type { CookActivityProps } from '../lib/cookActivity';

/** Dynamic Island and Lock Screen layout for cooking mode.
 * The `'widget'` directive serialises this function into the widget extension: it may only use
 * its arguments and the Expo UI components and modifiers imported above, never other module code.
 * SF Symbols are used because Lucide cannot render inside WidgetKit. */
export function CookActivityLayout(props: CookActivityProps, environment: LiveActivityEnvironment): LiveActivityLayout {
  'widget';
  // Caramel by day, saffron at night; the Dynamic Island is always black, so it uses saffron.
  const accent = environment.colorScheme === 'dark' ? '#E9B47C' : '#88552F';
  const island = '#E9B47C';
  const secondary = { type: 'hierarchical' as const, style: 'secondary' as const };
  const running = props.timer === 'running' && props.timerStart !== null && props.timerEnd !== null;
  const hasTimer = props.timer !== 'none';
  const finished = props.timer === 'finished';
  // Paused and finished carry an icon as well as text: state never relies on colour alone.
  const symbol = props.timer === 'paused' ? 'pause.fill' : finished ? 'alarm.fill' : 'timer';
  const statusLabel = props.timer === 'paused' ? `${props.pausedText} ${props.timerText ?? ''}` : props.timerText ?? '';

  const countdown = (textStyle: 'title' | 'body' | 'caption', color: string) => props.timer === 'running' && props.timerStart !== null && props.timerEnd !== null
    ? <Text timerInterval={{ lower: new Date(props.timerStart), upper: new Date(props.timerEnd) }} countsDown
        modifiers={[font({ textStyle, weight: 'semibold' }), monospacedDigit(), foregroundStyle(color)]} />
    : <Text modifiers={[font({ textStyle, weight: 'semibold' }), monospacedDigit(), foregroundStyle(color), accessibilityLabel(statusLabel)]}>
        {props.timerText ?? ''}
      </Text>;

  // Once the time is up: an alarm clock, the done text and a button removing the activity
  // (target 'cook-dismiss', COOK_DISMISS_TARGET in src/lib/cookActivity.ts).
  const dismiss = (color: string) => (
    <Button target="cook-dismiss" modifiers={[buttonStyle('plain'), accessibilityLabel(props.dismissText)]}>
      <Image systemName="xmark.circle.fill" size={26} color={color} />
    </Button>
  );
  const timerBlock = (textStyle: 'title' | 'body', color: string) => finished ? (
    <HStack spacing={10}>
      <VStack alignment="trailing" spacing={0}>
        <Image systemName="alarm.fill" size={textStyle === 'title' ? 22 : 18} color={color} />
        <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), foregroundStyle(color), lineLimit(1)]}>{props.timerText ?? ''}</Text>
      </VStack>
      {dismiss(color)}
    </HStack>
  ) : (
    <HStack spacing={6}>
      {props.timer === 'paused' ? <Image systemName={symbol} size={textStyle === 'title' ? 18 : 14} color={color} /> : null}
      {countdown(textStyle, color)}
    </HStack>
  );

  const details = (titleColor: string | null) => (
    <VStack alignment="leading" spacing={2}>
      {/* No spread here: a Babel helper from module scope would not exist in the extension. */}
      <Text modifiers={titleColor ? [font({ textStyle: 'headline' }), truncationMode('tail'), foregroundStyle(titleColor)] : [font({ textStyle: 'headline' }), truncationMode('tail')]}>{props.recipeName}</Text>
      {props.stepLine ? <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(secondary), truncationMode('tail')]}>{props.stepLine}</Text> : null}
      {/* A running timer drains its own bar; otherwise the bar shows the steps reached. */}
      {running && props.timerStart !== null && props.timerEnd !== null
        ? <ProgressView timerInterval={{ lower: new Date(props.timerStart), upper: new Date(props.timerEnd) }} countsDown modifiers={[tint(titleColor ?? accent)]} />
        : props.stepShort && !finished ? <ProgressView value={props.progress} modifiers={[tint(titleColor ?? accent)]} /> : null}
    </VStack>
  );

  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 })]}>
        <Image systemName="frying.pan.fill" size={26} color={accent} />
        {details(null)}
        <Spacer />
        {hasTimer ? timerBlock('title', accent) : null}
      </HStack>
    ),
    compactLeading: <Image systemName={hasTimer && !finished ? symbol : 'frying.pan.fill'} size={14} color={island} />,
    compactTrailing: finished
      ? <Image systemName="alarm.fill" size={14} color={island} />
      : hasTimer
      ? countdown('caption', island)
      : <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), monospacedDigit(), foregroundStyle(island)]}>{props.stepShort}</Text>,
    minimal: hasTimer && running
      ? countdown('caption', island)
      : <Image systemName={hasTimer ? symbol : 'frying.pan.fill'} size={14} color={island} />,
    expandedLeading: <Image systemName="frying.pan.fill" size={24} color={island} modifiers={[padding({ leading: 4 })]} />,
    expandedTrailing: hasTimer ? timerBlock('body', island) : <Text modifiers={[font({ textStyle: 'body', weight: 'semibold' }), monospacedDigit(), foregroundStyle(island)]}>{props.stepShort}</Text>,
    expandedBottom: <HStack modifiers={[padding({ horizontal: 8 })]}>{details('#FFFFFF')}<Spacer /></HStack>,
  };
}
