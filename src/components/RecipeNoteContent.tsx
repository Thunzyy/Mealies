import { useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { WebView } from 'react-native-webview';
import { parseNoteVideos, type NoteVideo } from '../lib/noteVideos';
import { AppAlert } from '../lib/appAlert';
import { type ThemeColors, corners, typography, useThemedStyles } from '../theme';
import ActionButton from './ActionButton';

export default function RecipeNoteContent({ text }: { text: string }) {
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const open = (url: string) => { void Linking.openURL(url).catch(() => AppAlert.alert(t('common.error'), t('common.actionFailed'))); };
  return <View style={styles.content}>{parseNoteVideos(text).map((part, index) => part.kind === 'video'
    ? <NoteVideoPlayer key={`${index}:${part.video.embedUrl}`} video={part.video} />
    : part.kind === 'link' ? <Text key={index} accessibilityRole="link" style={[styles.text, styles.link]} onPress={() => open(part.url)}>{part.text}</Text>
      : part.text.trim() ? <Text key={index} style={styles.text}>{part.text.trim()}</Text> : null)}</View>;
}

function NoteVideoPlayer({ video }: { video: NoteVideo }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return <View style={styles.video}>
    {!failed ? <View collapsable={false} style={styles.frame}>
      {focused && active && (
        <WebView
          containerStyle={styles.player}
          style={styles.player}
          source={{ uri: video.embedUrl, headers: { Referer: 'https://fr.pgnrd.mealiemobile' } }}
          originWhitelist={['https://*']}
          onShouldStartLoadWithRequest={request => request.isTopFrame === false || request.url === video.embedUrl || request.url === 'about:blank'}
          onOpenWindow={() => { /* Keep playback inside the embedded player. */ }}
          allowsFullscreenVideo allowsInlineMediaPlayback mediaPlaybackRequiresUserAction
          // Never use incognito here: Android WebView clears ALL app cookies, including Cloudflare.
          sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
          allowFileAccess={false} mixedContentMode="never"
          onError={() => { setFailed(true); }}
          onHttpError={() => { setFailed(true); }}
          onContentProcessDidTerminate={() => { setFailed(true); }}
          onRenderProcessGone={() => { setFailed(true); }}
        />
      )}
    </View> : <ActionButton icon="refresh" label={t('common.retry')} onPress={() => setFailed(false)} />}
    {failed && <Text accessibilityRole="alert" style={styles.text}>{t('noteVideo.failed')}</Text>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { gap: 8 },
  text: { color: colors.textSecondary, fontSize: typography.size.md, lineHeight: 24 },
  link: { color: colors.accentText, textDecorationLine: 'underline' },
  video: { gap: 8 },
  frame: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: corners.image, backgroundColor: colors.surfaceElevated },
  player: { flex: 1, width: '100%', borderRadius: corners.image, overflow: 'hidden' },
});
