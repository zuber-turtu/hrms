import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Card, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { useTheme } from '@/theme';
import { useGetPublicCompanyInfoQuery } from '@/features/company/services/company-api';
import { LoginForm } from '../components/login-form';
import { ForgotPasswordSheet } from '../components/forgot-password-sheet';
import { useLogin } from '../hooks/use-login';

const DEFAULT_BRAND_LOGO = require('../../../../assets/logo.png');

export function LoginScreen() {
  const { tokens } = useTheme();
  const { handleLogin, isLoading, errorMessage } = useLogin();
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Dynamic organization branding (white-label support for any company)
  const { data: orgInfo } = useGetPublicCompanyInfoQuery();
  const orgName = orgInfo?.name?.trim() || 'HRMS Portal';
  const orgTagline = orgInfo?.tagline?.trim();
  const orgLogo = orgInfo?.logo_url?.trim();
  const supportEmail = orgInfo?.support_email?.trim();
  const currentYear = new Date().getFullYear();

  // Active keyboard tracking to prevent form clipping / hiding behind keyboard
  const [isKeyboardActive, setIsKeyboardActive] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardActive(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardActive(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Forgot password sheet state
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [forgotInitialEmail, setForgotInitialEmail] = useState('');

  const handleOpenForgot = (email: string) => {
    setForgotInitialEmail(email);
    setIsForgotOpen(true);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.colors.background }]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            isKeyboardActive ? styles.scrollContentActive : styles.scrollContentCentered,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.centerContainer}>
            {/* Dynamic Organization Branding Header */}
            <View style={[styles.brandHeader, isKeyboardActive && styles.brandHeaderCompact]}>
              <Image
                source={orgLogo ? { uri: orgLogo } : DEFAULT_BRAND_LOGO}
                style={isKeyboardActive ? styles.brandLogoCompact : styles.brandLogo}
                resizeMode="contain"
              />

              <ThemedText
                variant="title"
                style={[styles.brandTitle, isKeyboardActive && styles.brandTitleCompact]}
                numberOfLines={1}
              >
                {orgName}
              </ThemedText>

              {orgTagline && !isKeyboardActive ? (
                <ThemedText variant="muted" style={styles.brandSubtitle} numberOfLines={1}>
                  {orgTagline}
                </ThemedText>
              ) : null}
            </View>

            {/* Elevated Sign-In Card */}
            <Card
              variant="elevated"
              padding="md"
              style={[
                styles.card,
                {
                  backgroundColor: tokens.colors.card,
                  borderColor: tokens.colors.borderLight,
                },
              ]}
            >
              <Stack gap="md">
                <View
                  style={[
                    styles.cardHeader,
                    { borderBottomColor: tokens.colors.borderLight },
                  ]}
                >
                  <ThemedText variant="header" style={styles.cardTitle}>
                    Sign In
                  </ThemedText>
                </View>

                <LoginForm
                  onSubmit={handleLogin}
                  onForgotPassword={handleOpenForgot}
                  isLoading={isLoading}
                  errorMessage={errorMessage}
                />
              </Stack>
            </Card>

            {/* Assistance & Copyright Footer (Hidden when keyboard is active to maximize viewport) */}
            {!isKeyboardActive ? (
              <View style={styles.footer}>
                <ThemedText variant="caption" style={styles.footerNote}>
                  {supportEmail
                    ? `Need assistance? Contact ${supportEmail}`
                    : 'Need assistance? Contact your HR administrator.'}
                </ThemedText>
                <ThemedText variant="caption" style={styles.footerCopyright}>
                  © {currentYear} {orgName}. All rights reserved.
                </ThemedText>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Forgot Password Reset Sheet */}
      <ForgotPasswordSheet
        visible={isForgotOpen}
        initialEmail={forgotInitialEmail}
        onClose={() => setIsForgotOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
  },
  scrollContentCentered: {
    justifyContent: 'center',
    paddingVertical: 20,
  },
  scrollContentActive: {
    justifyContent: 'flex-start',
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 40 : 120,
  },
  centerContainer: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  brandHeaderCompact: {
    marginBottom: 10,
  },
  brandLogo: {
    width: 140,
    height: 60,
    marginBottom: 10,
  },
  brandLogoCompact: {
    width: 95,
    height: 42,
    marginBottom: 6,
  },
  brandTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  brandTitleCompact: {
    fontSize: 18,
    letterSpacing: -0.3,
  },
  brandSubtitle: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
    textAlign: 'center',
  },
  card: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  cardHeader: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 10,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  footer: {
    alignItems: 'center',
    marginTop: 18,
    gap: 3,
  },
  footerNote: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  footerCopyright: {
    fontSize: 10,
    opacity: 0.65,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});
