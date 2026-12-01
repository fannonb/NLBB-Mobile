import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  BackHandler,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FeedbackModalHost from '../../components/FeedbackModalHost';
import LegalAgreementText from '../../components/LegalAgreementText';
import KeyboardAwareScrollView from '../../components/KeyboardAwareScrollView';
import { Colors, Fonts, Radius } from '../../constants/theme';
import { DEFAULT_SERVICE_CATEGORY_NAMES } from '../../constants/serviceCategories';
import GoldButton from '../../components/GoldButton';
import InputFocusWrap from '../../components/InputFocusWrap';
import ProviderLocationPicker, { PickedProviderLocation } from '../../components/ProviderLocationPicker';
import { useModalManager } from '../../hooks/useModalManager';
import { useAuthStore } from '../../store/authStore';
import { finishProviderRegistration, storeProviderRegistration, type ProviderRegistration } from '../../lib/providerRegistration';
import { useShallow } from 'zustand/react/shallow';
import { publicConfigApi, type PublicReleaseConfig } from '../../lib/api/publicConfig';

type Field = 'business' | 'owner' | 'categories' | 'location' | 'phone' | 'email' | 'password';

const toggleCategory = (selected: string[], category: string) =>
  selected.includes(category)
    ? selected.filter((item) => item !== category)
    : [...selected, category];

export default function ProviderSignupScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(1);
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [location, setLocation] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<PickedProviderLocation | null>(null);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [validatedSteps, setValidatedSteps] = useState<number[]>([]);
  const [config, setConfig] = useState<PublicReleaseConfig | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const formTop = useRef(0);
  const fieldTops = useRef<Partial<Record<Field, number>>>({});
  const { signupProvider } = useAuthStore(useShallow((state) => ({ signupProvider: state.signupProvider })));
  const { modal, showError, hideModal } = useModalManager();

  useEffect(() => {
    let active = true;
    void publicConfigApi.getPublicConfig().then((value) => {
      if (active) setConfig(value);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const changeStep = useCallback((nextStep: number) => {
    setStep(nextStep);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);

  const handleBack = () => {
    if (loading) return;
    if (step === 2) changeStep(1);
    else navigation.goBack();
  };

  useEffect(() => {
    navigation.setOptions({ gestureEnabled: step === 1 && !loading });
  }, [navigation, step, loading]);

  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (loading) return true;
      if (step === 1) return false;
      changeStep(1);
      return true;
    });
    return () => back.remove();
  }, [changeStep, loading, step]));

  const errors: Partial<Record<Field, string>> = {
    business: businessName.trim().length < 2 ? 'Enter a business name with at least 2 characters.' : undefined,
    owner: ownerName.trim().length < 2 ? 'Enter your full name with at least 2 characters.' : undefined,
    categories: selectedCategories.length === 0 ? 'Select at least one service category.' : undefined,
    location: !selectedLocation || selectedLocation.label.trim().toLowerCase() !== location.trim().toLowerCase()
      ? 'Choose a suggested area or confirm your business location.' : undefined,
    phone: phone.replace(/\D/g, '').length < 9 ? 'Enter a valid business contact number.' : undefined,
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'Enter a valid email address.' : undefined,
    password: password.length < 8 ? 'Use at least 8 characters.' : undefined,
  };

  const trackField = (field: Field) => (event: LayoutChangeEvent) => {
    fieldTops.current[field] = event.nativeEvent.layout.y;
  };

  const showValidationErrors = (fields: Field[]) => {
    const first = fields.find((field) => errors[field]);
    if (!first) return false;
    if (!validatedSteps.includes(step)) setValidatedSteps([...validatedSteps, step]);
    scroll.current?.scrollTo({ y: Math.max(0, formTop.current + (fieldTops.current[first] ?? 0) - 16) });
    return true;
  };

  const fieldError = (field: Field) => validatedSteps.includes(step) && errors[field] ? (
    <Text accessibilityRole="alert" style={styles.fieldError}>{errors[field]}</Text>
  ) : null;

  const flags = config?.featureFlags;
  const price = config?.providerMonthlyPriceKes;
  const subscriptionNote = flags?.subscriptionsPaused
    ? 'Subscription payments are currently paused. Create your account and set up your listing now.'
    : flags && (!flags.paymentsEnabled || !flags.mpesaEnabled)
      ? 'M-Pesa payments are currently unavailable. You can create your account now and check listing activation in your dashboard.'
      : `You can create your account today. An active monthly subscription${typeof price === 'number' ? ` of KSh ${price.toLocaleString('en-KE')}` : ''} is required for listing visibility. You can manage it after signup.`;

  const handleContinue = () => {
    if (!showValidationErrors(['business', 'owner', 'categories', 'location'])) changeStep(2);
  };

  const handleSubmit = async () => {
    if (loading || showValidationErrors(['phone', 'email', 'password'])) return;

    setLoading(true);
    const result = await signupProvider({
      name: businessName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      password,
      location: location.trim(),
    });

    if (!result.success) {
      setLoading(false);
      showError('Signup Failed', result.error ?? 'Unable to create provider account.');
      return;
    }

    const registration: ProviderRegistration = {
      owner: {
        name: ownerName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role: 'provider',
        location: location.trim(),
      },
      business: {
        name: businessName.trim(),
        category: selectedCategories[0],
        categories: selectedCategories,
        location: selectedLocation?.label ?? location.trim(),
        address: selectedLocation?.address ?? location.trim(),
        phone: phone.trim(),
        coordinates: selectedLocation?.coordinates,
      },
    };

    await storeProviderRegistration(result.userId, registration);
    try {
      await finishProviderRegistration(result.userId, registration);
    } catch {
      // The dashboard offers recovery with the saved registration details.
    } finally {
      setLoading(false);
    }

    navigation.reset({ index: 0, routes: [{ name: 'ProviderApp' }] });
  };

  return (
    <View style={styles.container}>
      <KeyboardAwareScrollView
        ref={scroll}
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 16 }]}
        bottomPadding={32}
      >
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={step === 2 ? 'Back to business details' : 'Back'} onPress={handleBack} disabled={loading} style={styles.backBtn}>
          <Feather name="arrow-left" size={20} color={Colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.stepRow}>
          {[1, 2].map((s) => (
            <View key={s} style={styles.stepItem}>
              <View style={[styles.stepDot, step >= s && styles.stepDotActive]}>
                {step > s ? (
                  <Feather name="check" size={12} color={Colors.bg} />
                ) : (
                  <Text style={[styles.stepNum, step === s && styles.stepNumActive]}>{s}</Text>
                )}
              </View>
              {s < 2 && <View style={[styles.stepLine, step > s && styles.stepLineActive]} />}
            </View>
          ))}
        </View>

        <Text style={styles.heading}>{step === 1 ? 'Business Details' : 'Account Setup'}</Text>
        <Text style={styles.subheading}>
          {step === 1 ? 'Tell us about your beauty business' : 'Set up your provider account'}
        </Text>

        {step === 1 ? (
          <View style={styles.form} onLayout={(event) => { formTop.current = event.nativeEvent.layout.y; }}>
            <View style={styles.subNotice}>
              <Feather name="info" size={14} color={Colors.gold} />
              <Text style={styles.subNoticeText}>{subscriptionNote}</Text>
            </View>
            <View style={styles.field} onLayout={trackField('business')}>
              <Text style={styles.label}>Business or professional name</Text>
              <InputFocusWrap style={styles.inputWrap}>
                <Feather name="briefcase" size={16} color={Colors.textSecondary} />
                <TextInput value={businessName} onChangeText={setBusinessName} placeholder="e.g. Luxe Glow Studio" placeholderTextColor={Colors.textSecondary} style={styles.input} />
              </InputFocusWrap>
              {fieldError('business')}
            </View>

            <View style={styles.field} onLayout={trackField('owner')}>
              <Text style={styles.label}>Owner / Contact Name</Text>
              <InputFocusWrap style={styles.inputWrap}>
                <Feather name="user" size={16} color={Colors.textSecondary} />
                <TextInput value={ownerName} onChangeText={setOwnerName} placeholder="Your full name" placeholderTextColor={Colors.textSecondary} style={styles.input} />
              </InputFocusWrap>
              {fieldError('owner')}
            </View>

            <View style={styles.field} onLayout={trackField('categories')}>
              <Text style={styles.label}>Service Categories</Text>
              <View style={styles.categoryGrid}>
                {DEFAULT_SERVICE_CATEGORY_NAMES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selectedCategories.includes(c) }}
                    onPress={() => setSelectedCategories((current) => toggleCategory(current, c))}
                    style={[styles.categoryChip, selectedCategories.includes(c) && styles.categoryChipActive]}
                  >
                    <Text style={[styles.categoryText, selectedCategories.includes(c) && styles.categoryTextActive]}>{c}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {fieldError('categories')}
            </View>

            <View style={styles.field} onLayout={trackField('location')}>
              <Text style={styles.locationHint}>Customers can see the area or business address you choose on your listing.</Text>
              <ProviderLocationPicker
                label="Location / Area"
                value={location}
                selectedLocation={selectedLocation}
                onChangeText={setLocation}
                onLocationSelected={setSelectedLocation}
                placeholder="Search area or business address"
              />
              {fieldError('location')}
            </View>
          </View>
        ) : (
          <View style={styles.form} onLayout={(event) => { formTop.current = event.nativeEvent.layout.y; }}>
            <View style={styles.field} onLayout={trackField('phone')}>
              <Text style={styles.label}>Business contact number</Text>
              <InputFocusWrap style={styles.inputWrap}>
                <Feather name="phone" size={16} color={Colors.textSecondary} />
                <TextInput value={phone} onChangeText={setPhone} placeholder="+254 7XX XXX XXX" placeholderTextColor={Colors.textSecondary} keyboardType="phone-pad" style={styles.input} />
              </InputFocusWrap>
              {fieldError('phone')}
            </View>

            <View style={styles.field} onLayout={trackField('email')}>
              <Text style={styles.label}>Email</Text>
              <InputFocusWrap style={styles.inputWrap}>
                <Feather name="mail" size={16} color={Colors.textSecondary} />
                <TextInput value={email} onChangeText={setEmail} placeholder="business@email.com" placeholderTextColor={Colors.textSecondary} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
              </InputFocusWrap>
              {fieldError('email')}
            </View>

            <View style={styles.field} onLayout={trackField('password')}>
              <Text style={styles.label}>Password</Text>
              <InputFocusWrap style={styles.inputWrap}>
                <Feather name="lock" size={16} color={Colors.textSecondary} />
                <TextInput value={password} onChangeText={setPassword} placeholder="Min. 8 characters" placeholderTextColor={Colors.textSecondary} secureTextEntry style={styles.input} />
              </InputFocusWrap>
              {fieldError('password')}
            </View>
          </View>
        )}

        {step === 1 ? (
          <GoldButton label="Continue" onPress={handleContinue} style={styles.submitBtn} size="lg" />
        ) : (
          <>
            <LegalAgreementText
              prefix="By creating a provider account, you agree to NLBB's"
              navigation={navigation}
              style={styles.terms}
            />
            <GoldButton label="Create Provider Account" onPress={handleSubmit} loading={loading} style={styles.submitBtn} size="lg" />
          </>
        )}

        {step === 2 && (
          <TouchableOpacity accessibilityRole="button" onPress={handleBack} disabled={loading} style={styles.backStepBtn}>
            <Text style={styles.backStepText}>Back</Text>
          </TouchableOpacity>
        )}
        <FeedbackModalHost modal={modal} onDismiss={hideModal} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 24, flexGrow: 1 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 28 },
  stepItem: { flexDirection: 'row', alignItems: 'center' },
  stepDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  stepDotActive: { backgroundColor: Colors.gold, borderColor: Colors.gold },
  stepNum: { color: Colors.textMuted, fontFamily: Fonts.sansBold, fontSize: 13 },
  stepNumActive: { color: Colors.bg },
  stepLine: { width: 32, height: 2, backgroundColor: Colors.border, marginHorizontal: 4 },
  stepLineActive: { backgroundColor: Colors.gold },
  heading: { fontFamily: Fonts.serif, fontSize: 28, color: Colors.textPrimary, marginBottom: 8 },
  subheading: { fontFamily: Fonts.sans, fontSize: 15, color: Colors.textSecondary, marginBottom: 28 },
  form: { gap: 20, marginBottom: 28 },
  field: { gap: 8 },
  fieldError: { color: Colors.error, fontFamily: Fonts.sans, fontSize: 13, marginLeft: 4 },
  locationHint: { color: Colors.textSecondary, fontFamily: Fonts.sans, fontSize: 13, lineHeight: 20 },
  label: { color: Colors.textSecondary, fontFamily: Fonts.sansMedium, fontSize: 12, marginLeft: 4 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  input: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    color: Colors.textPrimary,
    fontFamily: Fonts.sans,
    fontSize: 14,
    padding: 0,
  },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.full,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  categoryChipActive: { backgroundColor: Colors.goldDim, borderColor: Colors.gold },
  categoryText: { color: Colors.textSecondary, fontFamily: Fonts.sansMedium, fontSize: 13 },
  categoryTextActive: { color: Colors.gold },
  subNotice: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: Colors.goldDim,
    borderRadius: Radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    alignItems: 'flex-start',
  },
  subNoticeText: { flex: 1, color: Colors.textSecondary, fontFamily: Fonts.sans, fontSize: 13, lineHeight: 20 },
  terms: {
    color: Colors.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
  },
  submitBtn: { width: '100%', marginBottom: 16 },
  backStepBtn: { alignItems: 'center', paddingVertical: 10 },
  backStepText: { color: Colors.textSecondary, fontFamily: Fonts.sansMedium, fontSize: 14 },
});
