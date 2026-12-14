// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/highlighted-text.tsx,
// licensed under the GNU AGPL-3.0. Changes: theme colours through StyleSheet; an empty search returns the text as is.
import { StyleSheet, Text } from 'react-native';
import { highlightSegments } from '../../lib/highlightSegments';
import { useThemedStyles, type ThemeColors } from '../../theme';

/** A name (a recipe title, an article, a tag) with the search terms on an accent-tinted highlight; goes inside a `Text`. */
export function HighlightedText({ text, search }: { text: string; search: string }) {
  const styles = useThemedStyles(createStyles);
  if (!search.trim()) return <>{text}</>;
  return <>{highlightSegments(text, search).map((segment, index) => segment.highlighted
    ? <Text key={index} style={styles.hit}>{segment.text}</Text>
    : segment.text)}</>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  hit: { backgroundColor: colors.primaryLight, color: colors.accentText },
});
