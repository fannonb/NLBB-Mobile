import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ScrollView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ColorPalette, Fonts, Radius, ShadowPalette } from '../../constants/theme';
import { useThemedColors, useThemedShadows } from '../../hooks/useThemedColors';
import { useCurrentDeviceLocation } from '../../hooks/useCurrentDeviceLocation';
import { useProviderDirectory } from '../../hooks/useProviderDirectory';
import { useProviderCardSearch } from '../../hooks/useProviderCardSearch';
import SearchBar from '../../components/SearchBar';
import ExploreFilterSheet, {
  DEFAULT_EXPLORE_FILTERS,
  ExploreFilters,
  hasActiveFilters,
} from '../../components/ExploreFilterSheet';
import EmptyState from '../../components/EmptyState';
import ExploreCardSkeleton from '../../components/ExploreCardSkeleton';
import CustomerAppHeader from '../../components/CustomerAppHeader';
import { withProviderDistances } from '../../lib/location/providerDistance';
import { useAppStore } from '../../store/appStore';
import { useAuthStore } from '../../store/authStore';
import { ProviderCardData } from '../../types';

import ProviderCoverImage from '../../components/ProviderCoverImage';
import { formatRatingSummary } from '../../lib/ratingLabel';
import { useShallow } from 'zustand/react/shallow';

function createExploreStyles(p: ColorPalette, s: ShadowPalette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: p.bg },
    heroSection: {
      paddingHorizontal: 24,
      paddingTop: 12,
      paddingBottom: 16,
      backgroundColor: 'transparent',
    },
    searchWrap: { paddingHorizontal: 24, marginBottom: 16 },
    filtersContainer: { marginBottom: 16, flexGrow: 0, flexShrink: 0 },
    filtersScroll: {
      paddingHorizontal: 24,
      gap: 10,
      alignItems: 'center',
      flexGrow: 0,
    },
    filterChip: {
      alignSelf: 'flex-start',
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: Radius.full,
      backgroundColor: p.card,
      borderWidth: 1.5,
      borderColor: p.border,
    },
    filterChipActive: {
      backgroundColor: p.gold,
      borderColor: p.gold,
      shadowColor: p.gold,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.15,
      shadowRadius: 6,
      elevation: 3,
    },
    filterText: { color: p.textSecondary, fontFamily: Fonts.sansMedium, fontSize: 13 },
    filterTextActive: { color: p.bg, fontFamily: Fonts.sansBold, fontWeight: '700' },
    list: { paddingHorizontal: 24, paddingBottom: 24 },
    resultCount: { color: p.textMuted, fontFamily: Fonts.sans, fontSize: 13, marginBottom: 16, marginTop: 4 },
    loadMore: { alignItems: 'center', paddingVertical: 14, marginTop: 8 },
    loadMoreText: { color: p.goldText, fontFamily: Fonts.sansBold, fontSize: 14 },
    listCard: {
      flexDirection: 'row',
      backgroundColor: p.card,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      marginBottom: 14,
      borderWidth: 1,
      borderColor: p.border,
      ...s.card,
    },
    listImg: { width: 90, height: 110, resizeMode: 'cover' },
    listInfo: { flex: 1, padding: 14 },
    listTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
    listName: { color: p.textPrimary, fontFamily: Fonts.serifMedium, fontSize: 15, flex: 1 },
    listCat: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 12, marginBottom: 8 },
    listMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
    metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    metaText: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 12 },
    dot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: p.border },
    listFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    listPrice: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 13 },
    statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    statusText: { fontFamily: Fonts.sansMedium, fontSize: 11 },
  });
}

function ProviderListCard({
  provider,
  onPress,
  styles,
  palette,
}: {
  provider: ProviderCardData;
  onPress: () => void;
  styles: ReturnType<typeof createExploreStyles>;
  palette: ColorPalette;
}) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.listCard} activeOpacity={0.85}>
      <ProviderCoverImage uri={provider.coverImage} category={provider.category} style={styles.listImg} iconSize={28} />
      <View style={styles.listInfo}>
        <View style={styles.listTop}>
          <Text style={styles.listName} numberOfLines={1}>{provider.name}</Text>
          {provider.isVerified && <Feather name="check-circle" size={13} color={palette.gold} />}
        </View>
        <Text style={styles.listCat}>{provider.category}</Text>
        <View style={styles.listMeta}>
          <View style={styles.metaItem}>
            <Feather name="star" size={11} color={palette.gold} />
            <Text style={styles.metaText}>{formatRatingSummary(provider.rating, provider.reviewCount)}</Text>
          </View>
          <View style={styles.dot} />
          <View style={styles.metaItem}>
            <Feather name="map-pin" size={11} color={palette.textMuted} />
            <Text style={styles.metaText}>{provider.distance ?? provider.location}</Text>
          </View>
        </View>
        <View style={styles.listFooter}>
          <Text style={styles.listPrice}>from Ksh {provider.priceFrom.toLocaleString()}</Text>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: provider.isOpen ? 'rgba(34,197,94,0.1)' : 'rgba(107,114,128,0.1)' },
            ]}
          >
            <Text style={[styles.statusText, { color: provider.isOpen ? palette.success : palette.textMuted }]}>
              {provider.isOpen ? 'Open' : 'Closed'}
            </Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function ExploreScreen({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const palette = useThemedColors();
  const shadow = useThemedShadows();
  const styles = useMemo(() => createExploreStyles(palette, shadow), [palette, shadow]);
  const currentLocation = useCurrentDeviceLocation();
  const { user } = useAuthStore(useShallow((state) => ({ user: state.user })));
  const { customerNotifications, hydrateCustomerNotifications } = useAppStore(useShallow((state) => ({ customerNotifications: state.customerNotifications, hydrateCustomerNotifications: state.hydrateCustomerNotifications })));
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [filters, setFilters] = useState<ExploreFilters>(DEFAULT_EXPLORE_FILTERS);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const { categories } = useProviderDirectory();
  const { providers, loading: loadingPage, error, refresh, hasMore, loadMore } = useProviderCardSearch({
    search: search.trim() || undefined,
    category: activeCategory ?? undefined,
    minRating: filters.minRating ?? undefined,
    maxPrice: filters.maxPrice ?? undefined,
    openNow: filters.openNowOnly,
  });
  const loading = loadingPage && providers.length === 0;
  const unreadCount = customerNotifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (route?.params?.category || route?.params?.search) {
      setActiveCategory(route.params.category ?? null);
      setSearch(route.params.search ?? '');
      navigation.setParams({ category: undefined, search: undefined });
    }
  }, [navigation, route?.params?.category, route?.params?.search]);

  useEffect(() => {
    hydrateCustomerNotifications();
  }, [hydrateCustomerNotifications]);

  const rankedProviders = useMemo(
    () => withProviderDistances(providers, currentLocation),
    [providers, currentLocation]
  );

  const filtered = useMemo(() => {
    return rankedProviders.filter((provider) => {
      const distanceKm = provider.distanceKm;
      const hasKnownDistance = typeof distanceKm === 'number' && Number.isFinite(distanceKm);
      return filters.maxDistanceKm === null || !hasKnownDistance || distanceKm <= filters.maxDistanceKm;
    });
  }, [rankedProviders, filters.maxDistanceKm]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <CustomerAppHeader
        variant="page"
        navigation={navigation}
        unreadCount={unreadCount}
        avatarUri={user?.avatar}
        title="Explore"
        pageSubtitle="Salons & studios near you"
        noBorder
        transparentBg
      />

      <View style={styles.heroSection}>
        <SearchBar
          value={search}
          onChangeText={setSearch}
          onFilterPress={() => setFilterSheetVisible(true)}
          filterActive={hasActiveFilters(filters)}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtersScroll}
        style={styles.filtersContainer}
        bounces={false}
      >
        <TouchableOpacity
          onPress={() => setActiveCategory(null)}
          style={[styles.filterChip, !activeCategory && styles.filterChipActive]}
        >
          <Text style={[styles.filterText, !activeCategory && styles.filterTextActive]}>All</Text>
        </TouchableOpacity>
        {categories.map((category) => (
          <TouchableOpacity
            key={category.id}
            onPress={() => setActiveCategory(activeCategory === category.name ? null : category.name)}
            style={[styles.filterChip, activeCategory === category.name && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, activeCategory === category.name && styles.filterTextActive]}>
              {category.name}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <FlatList
        data={(loading ? [1, 2, 3, 4] : filtered) as any}
        keyExtractor={(item) => (loading ? String(item) : (item as ProviderCardData).id)}
        renderItem={({ item }) => {
          if (loading) {
            return <ExploreCardSkeleton />;
          }
          return (
            <ProviderListCard
              provider={item as ProviderCardData}
              styles={styles}
              palette={palette}
              onPress={() => navigation.navigate('ProviderDetails', { providerId: item.id })}
            />
          );
        }}
        contentContainerStyle={[styles.list, !loading && filtered.length === 0 && { flex: 1 }]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          loading ? (
            <Text style={styles.resultCount}>Searching nearby providers...</Text>
          ) : filtered.length > 0 ? (
            <Text style={styles.resultCount}>
              {`${filtered.length} provider${filtered.length !== 1 ? 's' : ''} ${hasMore ? 'shown' : 'found'}`}
            </Text>
          ) : undefined
        }
        ListEmptyComponent={
          loading ? undefined : error && providers.length === 0 ? (
            <EmptyState
              icon="wifi-off"
              title="Couldn’t load providers"
              message="Check your connection and try again."
              ctaLabel="Try again"
              onCta={() => void refresh()}
            />
          ) : hasMore ? undefined : (
            <EmptyState
              icon="search"
              title="No providers found"
              message={`We couldn't find any providers matching "${search || 'your filters'}". Try a different search or category.`}
              ctaLabel="Clear filters"
              onCta={() => {
                setSearch('');
                setActiveCategory(null);
                setFilters(DEFAULT_EXPLORE_FILTERS);
              }}
            />
          )
        }
        ListFooterComponent={hasMore ? (
          <TouchableOpacity accessibilityRole="button" disabled={loadingPage} onPress={loadMore} style={styles.loadMore}>
            <Text style={styles.loadMoreText}>{loadingPage ? 'Loading…' : error ? 'Retry loading more' : 'Load more providers'}</Text>
          </TouchableOpacity>
        ) : undefined}
      />

      <ExploreFilterSheet
        visible={filterSheetVisible}
        initialFilters={filters}
        onApply={setFilters}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}
