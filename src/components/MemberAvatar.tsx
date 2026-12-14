import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { memberAvatarUrl, type MemberSummary } from '../lib/memberProfile';
import { corners, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import AppIcon from './AppIcon';

interface Props {
  member: Pick<MemberSummary, 'id' | 'cacheKey'>;
  size?: number;
}

/** The member's Mealie profile photo, or a person icon when there is none. Decorative: callers label the row. */
export default function MemberAvatar({ member, size = 42 }: Props) {
  const { serverUrl, token } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const uri = serverUrl ? memberAvatarUrl(serverUrl, member) : undefined;
  const image = useAuthenticatedImage(uri, token);
  const [failed, setFailed] = useState('');
  return <View accessible={false} importantForAccessibility="no-hide-descendants"
    style={[styles.avatar, { width: size, height: size }]}>
    {image && uri && failed !== uri
      ? <Image source={image} style={styles.image} onError={() => setFailed(uri)} />
      : <AppIcon name="user" size={Math.round(size * 0.5)} color={colors.accentIcon} />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  avatar: { borderRadius: corners.pill, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
});
