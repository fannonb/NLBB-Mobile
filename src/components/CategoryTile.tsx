import React from 'react';
import { TouchableOpacity, Text, View, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppStore } from '../store/appStore';
import { Fonts } from '../constants/theme';
import { getCategoryVisual } from '../constants/categoryVisuals';
import { useThemedColors } from '../hooks/useThemedColors';

interface CategoryTileProps {
  category: { id: string; name: string; slug?: string; icon?: string };
  onPress: () => void;
  compact?: boolean;
}

export default function CategoryTile({ category, onPress, compact = false }: CategoryTileProps) {
  const palette = useThemedColors();
  const theme = useAppStore((state) => state.theme);
  const visual = getCategoryVisual(category.slug ?? category.name, category.icon);

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.82} style={styles.wrapper} accessibilityRole="button" accessibilityLabel={`Browse ${category.name}`}>
      <View
        style={[
          styles.tile,
          compact && styles.compactTile,
          { backgroundColor: theme === 'dark' ? palette.cardInner : visual.bg, borderColor: palette.borderLight },
        ]}
      >
        <View style={[styles.iconBadge, compact && styles.compactIconBadge, { backgroundColor: palette.card }]}>
          <MaterialCommunityIcons name={visual.icon} size={compact ? 20 : 24} color={visual.color} />
        </View>
        <Text style={[styles.label, { color: palette.textPrimary }]} numberOfLines={compact ? 2 : 1}>
          {category.name}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
  },
  tile: {
    borderRadius: 16,
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactTile: { minHeight: 66, gap: 4, paddingVertical: 6 },
  compactIconBadge: { width: 30, height: 30, borderRadius: 15 },
  label: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.2,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
});
