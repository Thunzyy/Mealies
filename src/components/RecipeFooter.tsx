import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/mealieApi';
import { categoryMealIcon } from '../lib/categoryLabel';
import { memberDisplayName, type MemberSummary } from '../lib/memberProfile';
import type { Recipe, RecipeSummary } from '../types';
import { type ThemeColors, corners, groupedRow, typography, useTheme, useThemedStyles } from '../theme';
import AppCard from './AppCard';
import AppIcon from './AppIcon';
import ActionButton from './ActionButton';
import MemberAvatar from './MemberAvatar';
import MemberProfileDialog from './MemberProfileDialog';

type HistoryPage = Awaited<ReturnType<typeof api.getCookingHistory>>;

export default function RecipeFooter({ recipe, onOpenRecipe }: { recipe: Recipe; onOpenRecipe?: (recipe: RecipeSummary) => void }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [expanded, setExpanded] = useState(false);
  const [events, setEvents] = useState<HistoryPage['items']>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Who recorded each event: their photo and name open their profile. Unknown authors stay plain text.
  const [members, setMembers] = useState<Map<string, MemberSummary>>(new Map());
  const [profile, setProfile] = useState<MemberSummary>();
  useEffect(() => {
    if (!expanded || members.size) return;
    api.getHouseholdMembers().then(page => {
      if (alive.current) setMembers(new Map(page.items.map(member => [member.id, member])));
    }).catch(() => undefined);
  }, [expanded, members.size]);
  const load = useCallback(async (requestedPage: number) => {
    if (pending.current) return;
    pending.current = true; setLoading(true); setError(false);
    try {
      const result = await api.getCookingHistory(recipe.id, requestedPage);
      if (!alive.current) return;
      // Guard recipe boundaries even if an older server ignores a query filter.
      const rows = result.items.filter(event => event.recipeId === recipe.id && event.eventType === 'info');
      // Newest first, whatever order the pages arrive in.
      setEvents(previous => [...previous, ...rows.filter(row => !previous.some(event => event.id === row.id))]
        .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)));
      setPage(result.page); setTotalPages(result.total_pages);
      // The server count covers every matching page, not just loaded rows.
      setTotal(rows.length === result.items.length ? result.total : null);
    } catch { if (alive.current) setError(true); }
    finally { pending.current = false; if (alive.current) setLoading(false); }
  }, [recipe.id]);
  useEffect(() => { void load(1); }, [load]);
  const dateLabel = (timestamp: string) => {
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : t('recipeFooter.dateUnknown');
  };
  // The "added" row closes the history once every page is read.
  const added = page >= totalPages && recipe.dateAdded && Number.isFinite(new Date(recipe.dateAdded).getTime()) ? recipe.dateAdded : null;
  const addedShown = added !== null;
  return <View style={styles.container}>
    {recipe.tags.length > 0 && <View style={styles.section}>
      <View style={styles.titleRow}>
        <AppIcon name="tags" color={colors.accentIcon} />
        <Text accessibilityRole="header" style={styles.title}>{t('recipeFooter.tags')}</Text>
      </View>
      <View style={styles.chips}>{recipe.tags.map(item => <View key={item.id} style={styles.chip}>
        <AppIcon name={categoryMealIcon(item.name) ?? 'tag'} size={16} color={colors.accentIcon} />
        <Text style={styles.chipText}>{item.name}</Text>
      </View>)}</View>
    </View>}
    <AppCard style={styles.history}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} style={styles.header}
        onPress={() => setExpanded(!expanded)}>
        <AppIcon name="pot" color={colors.accentIcon} />
        <Text style={[styles.title, styles.grow]}>{t('recipeFooter.history')}</Text>
        {total !== null && <Text style={styles.count}>{total}</Text>}
        <AppIcon name={expanded ? 'chevron-down' : 'chevron-right'} />
      </TouchableOpacity>
      {expanded && <View style={styles.section}>
        {events.map((event, index) => {
          // No divider under the last row: the card edge already closes the list.
          const last = index === events.length - 1 && !addedShown;
          const author = event.userId ? members.get(event.userId) : undefined;
          const copy = <View style={styles.eventCopy}>
            <Text style={styles.date}>{dateLabel(event.timestamp)}</Text>
            <Text style={styles.subject}>{event.subject}</Text>
            {event.eventMessage ? <Text style={styles.caption}>{event.eventMessage}</Text> : null}
          </View>;
          return author
            ? <TouchableOpacity key={event.id} style={[styles.event, styles.eventWithAuthor, last && styles.lastEvent]} accessibilityRole="button"
                accessibilityLabel={[dateLabel(event.timestamp), event.subject, event.eventMessage].filter(Boolean).join(' · ')}
                accessibilityHint={t('memberProfile.openProfile', { name: memberDisplayName(author) })}
                onPress={() => setProfile(author)}>
                <MemberAvatar member={author} size={40} />{copy}
              </TouchableOpacity>
            : <View key={event.id} style={[styles.event, last && styles.lastEvent]}>{copy}</View>;
        })}
        {added !== null && (() => {
          const author = members.get(recipe.userId);
          const label = author ? t('recipeFooter.addedByOn', { name: memberDisplayName(author), date: dateLabel(added) })
            : t('recipeFooter.addedOn', { date: dateLabel(added) });
          return author
            ? <TouchableOpacity style={[styles.event, styles.eventWithAuthor, styles.lastEvent]} accessibilityRole="button" accessibilityLabel={label}
                accessibilityHint={t('memberProfile.openProfile', { name: memberDisplayName(author) })} onPress={() => setProfile(author)}>
                <MemberAvatar member={author} size={40} />
                <View style={styles.eventCopy}><Text style={styles.subject}>{label}</Text></View>
              </TouchableOpacity>
            : <View style={[styles.event, styles.lastEvent]}><Text style={styles.subject}>{label}</Text></View>;
        })()}
        {loading && <ActivityIndicator color={colors.primary} />}
        {error && <><Text accessibilityRole="alert" style={styles.caption}>{t('recipeFooter.error')}</Text><ActionButton label={t('common.retry')} onPress={() => { void load(page + 1); }} /></>}
        {!loading && !error && page > 0 && page < totalPages && <ActionButton label={t('recipeFooter.more')} onPress={() => { void load(page + 1); }} />}
      </View>}
    </AppCard>
    {profile && <MemberProfileDialog member={profile} onClose={() => setProfile(undefined)}
      onOpenRecipe={onOpenRecipe && (target => { setProfile(undefined); onOpenRecipe(target); })} />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { gap: 24 }, section: { gap: 12 },
  title: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primaryLight, borderRadius: corners.pill, paddingHorizontal: 16, paddingVertical: 12 },
  chipText: { color: colors.accentText, fontSize: typography.size.md },
  history: { gap: 12 },
  count: { color: colors.accentText, backgroundColor: colors.primaryLight, borderRadius: corners.pill, paddingHorizontal: 10, paddingVertical: 4, fontSize: typography.size.sm, fontWeight: '600', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }, grow: { flex: 1 },
  caption: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 21 },
  event: { ...groupedRow(colors), paddingVertical: 12, gap: 6 },
  lastEvent: { borderBottomWidth: 0 },
  eventWithAuthor: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eventCopy: { flex: 1, minWidth: 0, gap: 6 },
  date: { color: colors.accentText, fontSize: typography.size.sm },
  subject: { color: colors.textPrimary, fontSize: typography.size.md },
});
