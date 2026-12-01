import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthScreenLayout, NLBBButton } from '../../components/ui';
import { ColorPalette, Fonts, Radius } from '../../constants/theme';
import { useThemedColors } from '../../hooks/useThemedColors';
import type { RootStackParamList } from '../../types';

const options = [
  {
    route: 'Signup',
    icon: 'user',
    title: 'Register as a Client',
    description: 'Find and book beauty, grooming, and wellness services.',
  },
  {
    route: 'ProviderSignup',
    icon: 'briefcase',
    title: 'Register as a Service Provider',
    description: 'List your services, receive bookings, and manage appointments.',
  },
] as const;

export default function AccountTypeScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'AccountType'>) {
  const palette = useThemedColors();
  const styles = useMemo(() => createStyles(palette), [palette]);

  return (
    <AuthScreenLayout title="How will you use NLBB?">
      <View style={styles.content}>
        {options.map(({ route, icon, title, description }) => (
          <Pressable
            key={route}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={description}
            onPress={() => navigation.navigate(route)}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
          >
            <View style={styles.icon}>
              <Feather name={icon} size={21} color={palette.goldText} />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.description}>{description}</Text>
            </View>
            <Feather name="chevron-right" size={20} color={palette.textSecondary} />
          </Pressable>
        ))}
        <NLBBButton label="Back" variant="ghost" onPress={navigation.goBack} />
      </View>
    </AuthScreenLayout>
  );
}

function createStyles(p: ColorPalette) {
  return StyleSheet.create({
    content: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 12 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: p.goldBorder,
      borderRadius: Radius.lg,
      backgroundColor: p.card,
    },
    optionPressed: { backgroundColor: p.goldDim },
    icon: {
      width: 42,
      height: 42,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.goldDim,
    },
    optionCopy: { flex: 1, gap: 4 },
    title: { color: p.textPrimary, fontFamily: Fonts.sansBold, fontSize: 16 },
    description: { color: p.textSecondary, fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20 },
  });
}
