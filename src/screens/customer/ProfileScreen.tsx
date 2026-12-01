import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ImageSource, pickImageAsDataUri } from '../../lib/imagePicker';
import { ColorPalette, Fonts, Radius, ShadowPalette } from '../../constants/theme';
import { useThemedColors, useThemedShadows } from '../../hooks/useThemedColors';
import { useAuthStore } from '../../store/authStore';
import { useAppStore } from '../../store/appStore';
import CustomerAppHeader from '../../components/CustomerAppHeader';
import LegalLinksSection from '../../components/LegalLinksSection';
import AccountDangerZone from '../../components/AccountDangerZone';
import DeleteAccountModal from '../../components/DeleteAccountModal';
import AccountSettingsSection from '../../components/AccountSettingsSection';
import ChangePasswordModal from '../../components/ChangePasswordModal';
import ConfirmModal from '../../components/ConfirmModal';
import { submitPasswordChange } from '../../lib/changePassword';
import ActionSheetModal, { ActionSheetOption } from '../../components/ActionSheetModal';
import FeedbackModalHost from '../../components/FeedbackModalHost';
import { useModalManager } from '../../hooks/useModalManager';
import { useRequireAuth } from '../../hooks/useRequireAuth';
import { useFavoriteProviderCards } from '../../hooks/useFavoriteProviderCards';
import { coalesceImageUri } from '../../lib/config';
import { toCustomerBookingCard } from '../../lib/api/bookings';
import { authApi } from '../../lib/api/auth';
import { isApiClientError } from '../../lib/api/client';
import { useBookingDataStore } from '../../store/bookingDataStore';
import { useShallow } from 'zustand/react/shallow';



const formatStatusLabel = (status: string) =>
  status.charAt(0).toUpperCase() + status.slice(1);

function createProfileStyles(p: ColorPalette, s: ShadowPalette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: p.bg },
    scroll: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },
    userSection: { alignItems: 'center', marginBottom: 32 },
    avatarWrap: { position: 'relative', marginBottom: 16 },
    avatar: {
      width: 96,
      height: 96,
      borderRadius: 48,
      borderWidth: 2,
      borderColor: p.gold,
      padding: 4,
    },
    avatarPlaceholder: {
      backgroundColor: p.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarInitial: {
      color: p.textPrimary,
      fontFamily: Fonts.serifMedium,
      fontSize: 30,
    },
    cameraBtn: {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: p.gold,
      alignItems: 'center',
      justifyContent: 'center',
      ...s.gold,
    },
    userName: { fontFamily: Fonts.serif, fontSize: 24, color: p.textPrimary, marginBottom: 6 },
    userMeta: { color: p.textSecondary, fontSize: 13, marginBottom: 20, textAlign: 'center' },
    editBtn: {
      paddingHorizontal: 24,
      paddingVertical: 10,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: p.gold,
    },
    editBtnText: { color: p.gold, fontFamily: Fonts.sansMedium, fontSize: 14 },
    section: { marginBottom: 32 },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    sectionTitle: { fontFamily: Fonts.serifMedium, fontSize: 18, color: p.textPrimary },
    seeAll: { color: p.gold, fontFamily: Fonts.sansMedium, fontSize: 12 },
    favGrid: { flexDirection: 'row', gap: 14 },
    favCard: {
      flex: 1,
      backgroundColor: p.card,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: p.border,
      ...s.card,
    },
    emptyCard: {
      padding: 20,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 132,
      gap: 8,
    },
    emptyCardTitle: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 14 },
    emptyCardText: { color: p.textSecondary, fontSize: 12, textAlign: 'center', lineHeight: 18 },
    favImgWrap: { height: 96, position: 'relative' },
    favImg: { width: '100%', height: '100%', resizeMode: 'cover' },
    favHeart: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: 'rgba(26,26,26,0.7)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    favInfo: { padding: 12 },
    favName: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 14, marginBottom: 2 },
    favCat: { color: p.textSecondary, fontSize: 11, marginBottom: 6 },
    favRating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    favRatingText: { color: p.textPrimary, fontFamily: Fonts.sansBold, fontSize: 11 },
    recentCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: p.card,
      borderRadius: Radius.lg,
      padding: 16,
      gap: 14,
      borderWidth: 1,
      borderColor: p.border,
      ...s.card,
    },
    recentImg: { width: 48, height: 48, borderRadius: Radius.md, resizeMode: 'cover' },
    recentImgPlaceholder: {
      backgroundColor: p.bg,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: p.border,
    },
    recentInfo: { flex: 1 },
    recentName: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 14, marginBottom: 4 },
    recentService: { color: p.textSecondary, fontSize: 12, marginBottom: 4 },
    recentDate: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    recentDateText: { color: p.textSecondary, fontSize: 11 },
    upcomingBadge: {
      backgroundColor: p.bg,
      borderRadius: Radius.md,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: p.border,
    },
    upcomingText: { color: p.gold, fontFamily: Fonts.sansBold, fontSize: 10 },

    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: p.card,
      borderRadius: Radius.lg,
      paddingVertical: 16,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: 'rgba(220,38,38,0.2)',
      ...s.soft,
    },
    logoutText: { color: p.error, fontFamily: Fonts.sansMedium, fontSize: 14 },
    guestCard: {
      backgroundColor: p.card,
      borderRadius: Radius.xl,
      padding: 28,
      alignItems: 'center',
      marginBottom: 24,
      borderWidth: 1,
      borderColor: p.goldBorder,
      ...s.card,
    },
    guestEmblem: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: p.goldDim,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 16,
      borderWidth: 1,
      borderColor: p.goldBorder,
    },
    guestTitle: {
      fontFamily: Fonts.serifMedium,
      fontSize: 22,
      color: p.textPrimary,
      marginBottom: 8,
      textAlign: 'center',
    },
    guestText: {
      fontFamily: Fonts.sans,
      fontSize: 14,
      color: p.textSecondary,
      textAlign: 'center',
      lineHeight: 22,
      marginBottom: 20,
    },
    guestPrimaryBtn: {
      width: '100%',
      backgroundColor: p.gold,
      borderRadius: Radius.md,
      paddingVertical: 14,
      alignItems: 'center',
      marginBottom: 10,
      ...s.gold,
    },
    guestPrimaryBtnText: { color: p.onGold, fontFamily: Fonts.sansBold, fontSize: 15 },
    guestSecondaryBtn: {
      width: '100%',
      borderRadius: Radius.md,
      paddingVertical: 14,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: p.border,
    },
    guestSecondaryBtnText: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 14 },
    guestProviderSignIn: { paddingVertical: 13, marginTop: 4 },
    guestProviderSignInText: { color: p.goldText, fontFamily: Fonts.sansBold, fontSize: 14 },
  });
}

export default function ProfileScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const palette = useThemedColors();
  const shadow = useThemedShadows();
  const styles = useMemo(() => createProfileStyles(palette, shadow), [palette, shadow]);
  const { logout, deleteAccount, user, refreshCurrentUser } = useAuthStore(useShallow((state) => ({ logout: state.logout, deleteAccount: state.deleteAccount, user: state.user, refreshCurrentUser: state.refreshCurrentUser })));
  const { isLoggedIn, requireAuth } = useRequireAuth();
  const { customerNotifications, favorites, hydrateFavorites, hydrateCustomerNotifications } = useAppStore(useShallow((state) => ({ customerNotifications: state.customerNotifications, favorites: state.favorites, hydrateFavorites: state.hydrateFavorites, hydrateCustomerNotifications: state.hydrateCustomerNotifications })));
  const { modal, showActionSheet, showInfo, showError, showSuccess, hideModal } = useModalManager();
  const unreadCount = isLoggedIn ? customerNotifications.filter((notification) => !notification.isRead).length : 0;
  const bookingRecords = useBookingDataStore((state) => state.records);
  const loadMyBookings = useBookingDataStore((state) => state.loadMyBookings);
  const { providers, loading: providersLoading } = useFavoriteProviderCards(favorites);
  const [favoritesLoading, setFavoritesLoading] = useState(isLoggedIn);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [changePasswordVisible, setChangePasswordVisible] = useState(false);
  const [logoutConfirmVisible, setLogoutConfirmVisible] = useState(false);
  const recentBooking = useMemo(
    () => (isLoggedIn && bookingRecords[0] ? toCustomerBookingCard(bookingRecords[0]) : null),
    [bookingRecords, isLoggedIn]
  );

  const favoriteProviders = useMemo(
    () => providers.slice(0, 2),
    [providers]
  );
  const favoritesPending = isLoggedIn && (favoritesLoading || (providersLoading && favorites.length > 0));

  const userMeta = [user?.email, user?.phone].filter(Boolean).join(' | ');
  const avatarInitial = (user?.name?.trim()?.charAt(0) ?? 'U').toUpperCase();

  const pickAndUploadAvatar = async (source: ImageSource) => {
    try {
      const picked = await pickImageAsDataUri(source, { aspect: [1, 1] });
      if (picked.status === 'permission-denied') {
        showInfo('Permission Required', `${source === 'camera' ? 'Camera' : 'Gallery'} permission is required to update your photo.`);
        return;
      }
      if (picked.status === 'unreadable') {
        showError('Image Error', 'Could not process selected image. Please try again.');
        return;
      }
      if (picked.status !== 'picked') {
        return;
      }

      setUploadingAvatar(true);
      await authApi.uploadAvatar({ dataUri: picked.dataUri });
      await refreshCurrentUser({ force: true });
      showSuccess('Photo Updated', 'Profile photo updated.');
    } catch (error) {
      const message =
        isApiClientError(error) ? error.message : error instanceof Error ? error.message : 'Image upload failed';
      showError('Upload Failed', message);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const openAvatarPicker = () => {
    const options: ActionSheetOption[] = [
      {
        id: 'camera',
        label: 'Take Photo',
        icon: 'camera',
        onPress: () => {
          void pickAndUploadAvatar('camera');
        },
      },
      {
        id: 'gallery',
        label: 'Choose from Gallery',
        icon: 'image',
        onPress: () => {
          void pickAndUploadAvatar('gallery');
        },
      },
    ];
    showActionSheet('Update Photo', options);
  };

  useEffect(() => {
    let active = true;
    hydrateCustomerNotifications();

    if (!isLoggedIn) {
      setFavoritesLoading(false);
      return () => {
        active = false;
      };
    }

    setFavoritesLoading(true);
    hydrateFavorites().finally(() => {
      if (active) {
        setFavoritesLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [hydrateCustomerNotifications, hydrateFavorites, isLoggedIn]);

  useFocusEffect(
    React.useCallback(() => {
      if (isLoggedIn) {
        void refreshCurrentUser();
        void loadMyBookings();
      }
    }, [refreshCurrentUser, isLoggedIn, loadMyBookings])
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <CustomerAppHeader
        variant="page"
        navigation={navigation}
        unreadCount={unreadCount}
        title={isLoggedIn ? 'Profile' : 'Account'}
        pageSubtitle={isLoggedIn ? 'Account & preferences' : 'Browse freely, sign in to book'}
        showAvatar={false}
        onNotifPress={() => requireAuth('notifications', () => navigation.navigate('Notifications'))}
      />

      <ActionSheetModal
        visible={modal.visible && modal.type === 'actionSheet'}
        title={modal.title}
        options={modal.data ?? []}
        onDismiss={hideModal}
      />
      <FeedbackModalHost modal={modal} onDismiss={hideModal} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {!isLoggedIn ? (
          <>
            <View style={styles.guestCard}>
              <View style={styles.guestEmblem}>
                <Feather name="user" size={28} color={palette.gold} />
              </View>
              <Text style={styles.guestTitle}>Browsing as guest</Text>
              <Text style={styles.guestText}>
                Explore providers and services now. Sign in when you are ready to book, save favorites, and contact shops.
              </Text>
              <TouchableOpacity
                style={styles.guestPrimaryBtn}
                accessibilityRole="button"
                onPress={() => navigation.navigate('AccountType')}
                activeOpacity={0.85}
              >
                <Text style={styles.guestPrimaryBtnText}>Create account</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.guestSecondaryBtn}
                accessibilityRole="button"
                onPress={() => navigation.navigate('Login')}
                activeOpacity={0.8}
              >
                <Text style={styles.guestSecondaryBtnText}>Sign in</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.guestProviderSignIn}
                accessibilityRole="button"
                onPress={() => navigation.navigate('Login', { role: 'provider' })}
              >
                <Text style={styles.guestProviderSignInText}>Provider sign-in</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
        <View style={styles.userSection}>
          <View style={styles.avatarWrap}>
            {user?.avatar ? (
              <Image source={{ uri: user.avatar }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarPlaceholder]}>
                <Text style={styles.avatarInitial}>{avatarInitial}</Text>
              </View>
            )}
            <TouchableOpacity style={styles.cameraBtn} onPress={openAvatarPicker} disabled={uploadingAvatar}>
              {uploadingAvatar ? (
                <ActivityIndicator size="small" color={palette.bg} />
              ) : (
                <Feather name="camera" size={12} color={palette.bg} />
              )}
            </TouchableOpacity>
          </View>
          <Text style={styles.userName}>{user?.name ?? 'Your Profile'}</Text>
          <Text style={styles.userMeta}>{userMeta || 'Account details will appear here'}</Text>
          <TouchableOpacity style={styles.editBtn} onPress={() => navigation.navigate('EditProfile')}>
            <Text style={styles.editBtnText}>Edit Profile</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Saved Favorites</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Favorites')}>
              <Text style={styles.seeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.favGrid}>
            {favoritesPending ? (
              <View style={[styles.favCard, styles.emptyCard]}>
                <Feather name="heart" size={18} color={palette.gold} />
                <Text style={styles.emptyCardTitle}>Loading favorites...</Text>
                <Text style={styles.emptyCardText}>Fetching your saved providers.</Text>
              </View>
            ) : favoriteProviders.length > 0 ? (
              favoriteProviders.map((provider) => (
                <TouchableOpacity
                  key={provider.id}
                  onPress={() => navigation.navigate('ProviderDetails', { providerId: provider.id })}
                  style={styles.favCard}
                  activeOpacity={0.85}
                >
                  <View style={styles.favImgWrap}>
                    <Image source={{ uri: coalesceImageUri(provider.coverImage) }} style={styles.favImg} />
                    <View style={styles.favHeart}>
                      <Feather name="heart" size={12} color={palette.gold} />
                    </View>
                  </View>
                  <View style={styles.favInfo}>
                    <Text style={styles.favName} numberOfLines={1}>
                      {provider.name}
                    </Text>
                    <Text style={styles.favCat}>{provider.category}</Text>
                    <View style={styles.favRating}>
                      <Feather name="star" size={10} color={palette.gold} />
                      <Text style={styles.favRatingText}>{provider.rating}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))
            ) : (
              <View style={[styles.favCard, styles.emptyCard]}>
                <Feather name="heart" size={18} color={palette.gold} />
                <Text style={styles.emptyCardTitle}>No favorites yet</Text>
                <Text style={styles.emptyCardText}>Providers you save will appear here.</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent Bookings</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Bookings')}>
              <Text style={styles.seeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          {recentBooking ? (
            <TouchableOpacity onPress={() => navigation.navigate('Bookings')} style={styles.recentCard}>
              {recentBooking.providerImage ? (
                <Image source={{ uri: recentBooking.providerImage }} style={styles.recentImg} />
              ) : (
                <View style={[styles.recentImg, styles.recentImgPlaceholder]}>
                  <Feather name="calendar" size={18} color={palette.gold} />
                </View>
              )}
              <View style={styles.recentInfo}>
                <Text style={styles.recentName}>{recentBooking.providerName}</Text>
                <Text style={styles.recentService}>{recentBooking.serviceName}</Text>
                <View style={styles.recentDate}>
                  <Feather name="calendar" size={10} color={palette.textMuted} />
                  <Text style={styles.recentDateText}>
                    {recentBooking.date} at {recentBooking.time}
                  </Text>
                </View>
              </View>
              <View style={styles.upcomingBadge}>
                <Text style={styles.upcomingText}>{formatStatusLabel(recentBooking.status)}</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={[styles.recentCard, styles.emptyCard]}>
              <Feather name="calendar" size={18} color={palette.gold} />
              <Text style={styles.emptyCardTitle}>No bookings yet</Text>
              <Text style={styles.emptyCardText}>Your recent appointments will show here.</Text>
            </View>
          )}
        </View>

        <AccountSettingsSection
          navigation={navigation}
          onChangePasswordPress={() => setChangePasswordVisible(true)}
        />

        <TouchableOpacity onPress={() => setLogoutConfirmVisible(true)} style={styles.logoutBtn}>
          <Feather name="log-out" size={18} color={palette.error} />
          <Text style={styles.logoutText}>Log Out</Text>
        </TouchableOpacity>
          </>
        )}

        {isLoggedIn ? (
          <AccountDangerZone role="customer" onDeletePress={() => setDeleteVisible(true)} />
        ) : null}

        <LegalLinksSection navigation={navigation} />
      </ScrollView>

      <ChangePasswordModal
        visible={changePasswordVisible}
        onDismiss={() => setChangePasswordVisible(false)}
        onChangePassword={submitPasswordChange}
        onSuccess={showSuccess}
        onError={showError}
      />

      <ConfirmModal
        visible={logoutConfirmVisible}
        title="Log out?"
        message="You'll need to sign in again to book or see your favorites."
        confirmLabel="Log Out"
        isDanger
        onCancel={() => setLogoutConfirmVisible(false)}
        onConfirm={() => {
          setLogoutConfirmVisible(false);
          void logout();
        }}
      />

      <DeleteAccountModal
        visible={deleteVisible}
        role="customer"
        onDismiss={() => setDeleteVisible(false)}
        onDeleteAccount={deleteAccount}
        onSuccess={() => {
          setDeleteVisible(false);
          navigation.getParent()?.reset({
            index: 0,
            routes: [{ name: 'CustomerApp' }],
          });
        }}
      />
    </View>
  );
}
