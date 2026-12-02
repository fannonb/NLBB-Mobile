import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  SectionList,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FeedbackModalHost from '../../components/FeedbackModalHost';
import { ColorPalette, Fonts, Radius, ShadowPalette } from '../../constants/theme';
import { useThemedColors, useThemedShadows } from '../../hooks/useThemedColors';
import { useModalManager } from '../../hooks/useModalManager';
import { DEFAULT_NOTIFICATION_SETTINGS, NotificationSettings, preferencesApi } from '../../lib/api/preferences';
import { useAppStore } from '../../store/appStore';
import { useAuthStore } from '../../store/authStore';
import { getPushRegistrationStatus, registerForPushNotificationsAsync, subscribeToPushRegistrationStatus } from '../../lib/push';

type NotificationSettingId = keyof NotificationSettings;

interface NotificationSettingMeta {
  id: NotificationSettingId;
  label: string;
  description: string;
  icon: React.ComponentProps<typeof Feather>['name'];
}

interface NotificationSection {
  title: string;
  data: NotificationSettingMeta[];
}

// Only settings the backend enforces are listed (see the `preference` passed to
// createNotification in the backend). Keys are reused per role with role-specific copy.
const CUSTOMER_SECTIONS: NotificationSection[] = [
  {
    title: 'Bookings',
    data: [
      {
        id: 'bookingConfirmation',
        label: 'Booking Confirmations',
        description: 'When your request is sent and when a provider accepts it',
        icon: 'check-circle',
      },
      {
        id: 'bookingUpdate',
        label: 'Booking Updates',
        description: 'Declines, cancellations, completed visits and payment receipts',
        icon: 'edit-3',
      },
    ],
  },
];

const PROVIDER_SECTIONS: NotificationSection[] = [
  {
    title: 'Bookings',
    data: [
      {
        id: 'bookingConfirmation',
        label: 'New Booking Requests',
        description: 'When a customer requests an appointment',
        icon: 'calendar',
      },
      {
        id: 'bookingUpdate',
        label: 'Cancellations & Payments',
        description: 'When a customer cancels or a booking payment is confirmed',
        icon: 'edit-3',
      },
    ],
  },
  {
    title: 'Business',
    data: [
      {
        id: 'providerReview',
        label: 'New Reviews',
        description: 'When a customer reviews your business',
        icon: 'star',
      },
      {
        id: 'accountAlert',
        label: 'Subscription & Billing',
        description: 'Renewal reminders, expiry notices and payment confirmations',
        icon: 'credit-card',
      },
    ],
  },
];

function createNotificationSettingsStyles(p: ColorPalette, s: ShadowPalette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: p.bg },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 12 },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: p.card,
      alignItems: 'center',
      justifyContent: 'center',
      ...s.soft,
    },
    heading: { flex: 1, textAlign: 'center', fontFamily: Fonts.serifMedium, fontSize: 18, color: p.textPrimary },
    scroll: { paddingHorizontal: 24, paddingBottom: 32 },
    topSection: { marginTop: 16, marginBottom: 24 },
    topText: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 13, lineHeight: 20, marginBottom: 16 },
    buttonRow: { flexDirection: 'row', gap: 10 },
    quickBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.gold,
      borderRadius: Radius.md,
      paddingVertical: 10,
      ...s.gold,
    },
    quickBtnSecondary: {
      backgroundColor: p.card,
      ...s.soft,
    },
    quickBtnText: { color: p.bg, fontFamily: Fonts.sansMedium, fontSize: 13 },
    quickBtnTextSecondary: { color: p.textPrimary },
    sectionTitle: {
      fontFamily: Fonts.serifMedium,
      fontSize: 15,
      color: p.textPrimary,
      marginTop: 20,
      marginBottom: 12,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: p.card,
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderWidth: 1,
      borderColor: p.border,
    },
    settingBorder: { borderBottomWidth: 0 },
    settingLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
    settingIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: p.goldDim,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    settingContent: { flex: 1 },
    settingLabel: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 13 },
    settingDescription: { color: p.textMuted, fontFamily: Fonts.sans, fontSize: 11, marginTop: 4 },
    bottomSection: { marginTop: 28 },
    infoBox: {
      flexDirection: 'row',
      backgroundColor: p.goldDim,
      borderRadius: Radius.lg,
      padding: 14,
      gap: 12,
    },
    infoContent: { flex: 1 },
    infoTitle: { color: p.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 12 },
    infoText: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 11, marginTop: 2, lineHeight: 16 },
    loadingState: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingVertical: 24,
    },
    loadingText: {
      color: p.textSecondary,
      fontFamily: Fonts.sans,
      fontSize: 13,
    },
  });
}

export default function NotificationSettingsScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const palette = useThemedColors();
  const shadow = useThemedShadows();
  const styles = useMemo(() => createNotificationSettingsStyles(palette, shadow), [palette, shadow]);
  const storeNotificationSettings = useAppStore((state) => state.notificationSettings);
  const updateNotificationSettings = useAppStore((state) => state.updateNotificationSettings);
  const role = useAuthStore((state) => state.user?.role);
  const sections = role === 'provider' ? PROVIDER_SECTIONS : CUSTOMER_SECTIONS;
  const [settings, setSettings] = useState<NotificationSettings>({
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...storeNotificationSettings,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState(getPushRegistrationStatus);
  const connectingDevice = ['permission', 'token', 'backend'].includes(deviceStatus.phase);
  const { modal, showError, hideModal } = useModalManager();

  useEffect(() => subscribeToPushRegistrationStatus(setDeviceStatus), []);

  const retryDeviceAlerts = () => {
    const userId = useAuthStore.getState().user?.id;
    void registerForPushNotificationsAsync(() => Boolean(userId) && useAuthStore.getState().user?.id === userId);
  };

  useEffect(() => {
    let active = true;

    const loadPreferences = async () => {
      try {
        const preferences = await preferencesApi.getMyPreferences();
        if (!active) {
          return;
        }
        setSettings(preferences.notificationSettings);
        updateNotificationSettings(preferences.notificationSettings);
      } catch {
        if (active) {
          setSettings({
            ...DEFAULT_NOTIFICATION_SETTINGS,
            ...storeNotificationSettings,
          });
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadPreferences();

    return () => {
      active = false;
    };
  }, []);

  const saveNotificationSettings = async (nextSettings: NotificationSettings) => {
    const previous = settings;
    setSettings(nextSettings);
    updateNotificationSettings(nextSettings);
    setSaving(true);

    try {
      const updated = await preferencesApi.updateMyPreferences({
        notificationSettings: nextSettings,
      });
      setSettings(updated.notificationSettings);
      updateNotificationSettings(updated.notificationSettings);
    } catch (error) {
      setSettings(previous);
      updateNotificationSettings(previous);
      const message =
        error instanceof Error ? error.message : 'Failed to save notification settings';
      showError('Save Failed', message);
    } finally {
      setSaving(false);
    }
  };

  const toggleSetting = (id: NotificationSettingId) => {
    void saveNotificationSettings({
      ...settings,
      [id]: !settings[id],
    });
  };

  const setAllVisible = (enabled: boolean) => {
    const nextSettings = { ...settings };
    for (const section of sections) {
      for (const item of section.data) {
        nextSettings[item.id] = enabled;
      }
    }
    void saveNotificationSettings(nextSettings);
  };

  const renderItem = ({
    item: setting,
    index,
    section,
  }: {
    item: NotificationSettingMeta;
    index: number;
    section: NotificationSection;
  }) => (
    <View
      style={[
        styles.settingRow,
        index < section.data.length - 1 && styles.settingBorder,
      ]}
    >
      <View style={styles.settingLeft}>
        <View style={styles.settingIcon}>
          <Feather name={setting.icon} size={14} color={palette.gold} />
        </View>
        <View style={styles.settingContent}>
          <Text style={styles.settingLabel}>{setting.label}</Text>
          <Text style={styles.settingDescription}>{setting.description}</Text>
        </View>
      </View>
      <Switch
        value={settings[setting.id]}
        onValueChange={() => toggleSetting(setting.id)}
        trackColor={{ false: palette.border, true: palette.goldDim }}
        thumbColor={settings[setting.id] ? palette.gold : palette.textMuted}
        disabled={saving}
      />
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Feather name="arrow-left" size={20} color={palette.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.heading}>Notifications</Text>
        <View style={{ width: 40 }} />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        renderSectionHeader={({ section: { title } }) => (
          <Text style={styles.sectionTitle}>{title}</Text>
        )}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.topSection}>
            <Text style={styles.infoTitle}>Device alerts</Text>
            <Text style={styles.topText} accessibilityLiveRegion="polite">{deviceStatus.message}</Text>
            {deviceStatus.phase !== 'ready' && deviceStatus.phase !== 'unsupported' ? (
              <TouchableOpacity
                style={[styles.quickBtn, { marginBottom: 16 }]}
                disabled={connectingDevice}
                onPress={deviceStatus.phase === 'blocked' ? () => { void Linking.openSettings(); } : retryDeviceAlerts}
                accessibilityRole="button"
              >
                <Text style={styles.quickBtnText}>
                  {connectingDevice ? 'Connecting…' : deviceStatus.phase === 'blocked' ? 'Open device settings' : 'Retry device alerts'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <Text style={styles.topText}>Manage how and when you receive notifications</Text>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.quickBtn} onPress={() => setAllVisible(true)} disabled={saving || loading}>
                <Text style={styles.quickBtnText}>Enable All</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.quickBtn, styles.quickBtnSecondary]}
                onPress={() => setAllVisible(false)}
                disabled={saving || loading}
              >
                <Text style={[styles.quickBtnText, styles.quickBtnTextSecondary]}>Disable All</Text>
              </TouchableOpacity>
            </View>
            {(loading || saving) && (
              <View style={styles.loadingState}>
                <ActivityIndicator size="small" color={palette.gold} />
                <Text style={styles.loadingText}>
                  {loading ? 'Loading preferences...' : 'Saving changes...'}
                </Text>
              </View>
            )}
          </View>
        }
        ListFooterComponent={
          <View style={styles.bottomSection}>
            <View style={styles.infoBox}>
              <Feather name="info" size={16} color={palette.gold} />
              <View style={styles.infoContent}>
                <Text style={styles.infoTitle}>Push Notifications</Text>
                <Text style={styles.infoText}>
                  Turning an alert off only stops the push. It still appears in your in-app notifications. Push alerts also need to be allowed in your device settings.
                </Text>
              </View>
            </View>
          </View>
        }
      />
      <FeedbackModalHost modal={modal} onDismiss={hideModal} />
    </View>
  );
}
