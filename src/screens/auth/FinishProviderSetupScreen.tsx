import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthScreenLayout, NLBBButton, NLBBCard } from '../../components/ui';
import { ColorPalette, Fonts } from '../../constants/theme';
import { useThemedColors } from '../../hooks/useThemedColors';
import { finishProviderRegistration, getProviderRegistration, type ProviderRegistration } from '../../lib/providerRegistration';
import { useAuthStore } from '../../store/authStore';
import type { RootStackParamList } from '../../types';

export default function FinishProviderSetupScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'FinishProviderSetup'>) {
  const palette = useThemedColors();
  const styles = useMemo(() => createStyles(palette), [palette]);
  const userId = useAuthStore((state) => state.user?.id);
  const [registration, setRegistration] = useState<ProviderRegistration | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void getProviderRegistration(userId).then((pending) => {
      if (!active) return;
      setRegistration(pending);
      setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);

  const handleFinishSetup = async () => {
    if (!userId || !registration || saving) return;

    setSaving(true);
    setSaveFailed(false);
    try {
      await finishProviderRegistration(userId, registration);
      if (navigation.isFocused()) navigation.goBack();
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthScreenLayout
      title="Finish provider setup"
      subtitle="Your account is ready. Save your business details to finish registration."
      showLogo={false}
    >
      <View style={styles.content}>
        <NLBBCard style={styles.card}>
          {loading ? <ActivityIndicator color={palette.gold} /> : registration ? (
            <>
              <Text style={styles.businessName}>{registration.business.name}</Text>
              <Text style={styles.details}>{registration.business.location}</Text>
              {saveFailed ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  We couldn’t save your business details. Check your connection and try again.
                </Text>
              ) : null}
              <NLBBButton label={saveFailed ? 'Try again' : 'Finish setup'} onPress={handleFinishSetup} loading={saving} />
            </>
          ) : (
            <Text style={styles.details}>Open your provider Profile to review your business details.</Text>
          )}
        </NLBBCard>
        <NLBBButton label="Back to dashboard" variant="ghost" onPress={navigation.goBack} disabled={saving} />
      </View>
    </AuthScreenLayout>
  );
}

function createStyles(p: ColorPalette) {
  return StyleSheet.create({
    content: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 12 },
    card: { gap: 12 },
    businessName: { color: p.textPrimary, fontFamily: Fonts.sansBold, fontSize: 17 },
    details: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20 },
    error: { color: p.error, fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20 },
  });
}
