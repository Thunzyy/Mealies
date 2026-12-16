import { useState, type ReactElement, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { DragList, DragPressable } from './controls/dragList';
import { AppAlert } from '../lib/appAlert';
import { type IngredientDraft } from '../lib/recipeEditDraft';
import { ingredientFields } from '../lib/ingredientEditing';
import { useThemedStyles, type ThemeColors, layout } from '../theme';
import AppIcon from './AppIcon';
import CataloguePhoto from './CataloguePhoto';

type Move = (key: string, to: number) => void;

export function OrderedFields({ children, onMove, disabled }: {
  children: ReactElement[]; onMove: Move; disabled: boolean;
}) {
  const rows = children.map(child => ({ kind: 'item' as const, key: String(child.key), value: child }));
  return <DragList nested rows={rows} renderHeading={() => null} renderItem={item => item}
    canLift={() => !disabled} onLift={() => Keyboard.dismiss()}
    onDrop={({ item, rows: ordered }) => onMove(String(item.key), ordered.findIndex(row => row.key === item.key))} />;
}

interface GripProps {
  label: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove?: () => void;
  onTitle?: () => void;
}

/** A tap also offers one-place moves, including to people who cannot drag. */
export function EditorGrip({ label, index, count, onMove, onRemove, onTitle }: GripProps) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  return <DragPressable style={styles.grip} accessibilityRole="button" accessibilityLabel={label}
    onPress={() => AppAlert.alert(label, undefined, [
      ...(index > 0 ? [{ text: t('common.moveUp'), onPress: () => onMove(index - 1) }] : []),
      ...(index + 1 < count ? [{ text: t('common.moveDown'), onPress: () => onMove(index + 1) }] : []),
      ...(onTitle ? [{ text: t('recipeEdit.stepTitlePlaceholder'), onPress: onTitle }] : []),
      ...(onRemove ? [{ text: t('common.remove'), style: 'destructive' as const, onPress: onRemove }] : []),
      { text: t('common.cancel'), style: 'cancel' },
    ], { presentation: 'menu', cancelable: true })}>
    <AppIcon name="grip-vertical" size={20} />
  </DragPressable>;
}

export function IngredientEditorRow({ row, children, ...grip }: GripProps & { row: IngredientDraft; children: ReactNode }) {
  const [expanded, setExpanded] = useState(!row.text.trim());
  const styles = useThemedStyles(createStyles);
  const fields = ingredientFields(row);
  const food = row.parsed?.food;
  return <View style={[styles.block, grip.index > 0 && styles.separator]}>
    <View style={styles.line}>
      <Pressable style={styles.summary} accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded(open => !open)}>
        <CataloguePhoto kind="food" name={fields.name} foodId={food?.name === fields.name ? food.id : undefined} size={32} />
        <View style={styles.copy}>
          {!!row.title && !expanded && <Text style={styles.title}>{row.title}</Text>}
          <Text style={styles.text}>{row.text || grip.label}</Text>
        </View>
      </Pressable>
      {grip.count > 1 && <EditorGrip {...grip} />}
    </View>
    {expanded && <View style={styles.fields}>{children}</View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  block: { backgroundColor: colors.sand },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  line: { flexDirection: 'row', alignItems: 'center' },
  summary: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 54, paddingVertical: 8 },
  copy: { flex: 1, gap: 4 },
  title: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  text: { color: colors.textPrimary, fontSize: 17, lineHeight: 24 },
  grip: { width: layout.touchTarget, height: layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  fields: { gap: 8, paddingBottom: 12 },
});
