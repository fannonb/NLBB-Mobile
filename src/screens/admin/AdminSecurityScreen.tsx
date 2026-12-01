import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AuthScreenLayout, NLBBButton, NLBBCard, NLBBInput } from '../../components/ui';
import { useThemedColors } from '../../hooks/useThemedColors';
import { apiClient } from '../../lib/api/client';
import { getStoredSession, setStoredSession, type SessionTokens } from '../../lib/authSession';

type Status = { verified: boolean; factors: Array<{ id: string; name?: string }> };
type Enrollment = { factorId: string; secret: string };

export default function AdminSecurityScreen() {
  const palette = useThemedColors();
  const [status, setStatus] = useState<Status | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [factorId, setFactorId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.get<Status>('admin/mfa');
      setStatus(result);
      setFactorId(result.factors[0]?.id ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t load admin security.');
    } finally {
      setBusy(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const run = async (verify: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const session = await getStoredSession();
      if (!session?.refreshToken) throw new Error('Sign in again to verify your authenticator.');
      if (verify) {
        const tokens = await apiClient.post<SessionTokens>('admin/mfa/verify', { factorId, code, refreshToken: session.refreshToken });
        await setStoredSession(tokens);
        setCode('');
        setEnrollment(null);
        await refresh();
      } else {
        const result = await apiClient.post<Enrollment>('admin/mfa/enroll', { refreshToken: session.refreshToken });
        setEnrollment(result);
        setFactorId(result.factorId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t verify the authenticator.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthScreenLayout title="Admin security" showLogo={false}>
      <NLBBCard>
        <View style={{ gap: 14 }}>
          <Text style={{ color: palette.textPrimary }}>
            {status?.verified ? 'Authenticator verified for this session.' : 'Verify your authenticator before changing admin records.'}
          </Text>
          {error ? <Text accessibilityRole="alert" style={{ color: palette.error }}>{error}</Text> : null}
          {!status ? <NLBBButton label="Try again" loading={busy} onPress={() => void refresh()} /> : null}
          {status && !status.verified && !factorId ? <NLBBButton label="Set up authenticator" loading={busy} onPress={() => void run(false)} /> : null}
          {enrollment && !status?.verified ? (
            <Text selectable style={{ color: palette.textPrimary }}>Add this setup key in your authenticator app and select time-based codes. {enrollment.secret}</Text>
          ) : null}
          {!status?.verified && factorId ? (
            <>
              {status && status.factors.length > 1 ? status.factors.map((factor, index) => (
                <NLBBButton key={factor.id} label={factor.name ?? `Authenticator ${index + 1}`} variant={factorId === factor.id ? 'primary' : 'secondary'} onPress={() => setFactorId(factor.id)} />
              )) : null}
              <NLBBInput label="Six-digit code" keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} value={code} onChangeText={setCode} />
              <NLBBButton label="Verify authenticator" loading={busy} disabled={!/^\d{6}$/.test(code)} onPress={() => void run(true)} />
            </>
          ) : null}
        </View>
      </NLBBCard>
    </AuthScreenLayout>
  );
}
