import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useTheme } from '../../theme';

export function SettingsAvatar({ name, source, onError, large = false }: {
  name: string; source?: ImageSourcePropType; onError: () => void; large?: boolean;
}) {
  const { colors } = useTheme();
  const size = large ? 96 : 56;
  return <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primaryLight }]}>
    {source ? <Image source={source} onError={onError} style={styles.photo} />
      : <Text maxFontSizeMultiplier={1.5} style={{ color: colors.textPrimary, fontSize: large ? 36 : 22, fontWeight: '600' }}>
        {Array.from(name.trim())[0]?.toLocaleUpperCase()}
      </Text>}
  </View>;
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
});
