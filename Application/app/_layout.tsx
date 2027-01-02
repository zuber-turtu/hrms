import React, { useState, useEffect } from 'react';
import { View, Text, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Provider } from 'react-redux';
import { useFonts } from '@expo-google-fonts/material-symbols/useFonts';
import { MaterialSymbols_400Regular } from '@expo-google-fonts/material-symbols/400Regular';
import { store } from '@/store';
import { ThemeProvider, tokens } from '@/theme';
import { DialogProvider } from '@/components/ui';
import { PushNotificationBridge } from '@/features/notifications/components/push-notification-bridge';

const SPLASH_LOGO = require('../assets/logo.png');
const SPLASH_DURATION_MS = 1500; // 1.5s polished branded launch window

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    MaterialSymbols_400Regular,
  });
  const [isTimerComplete, setIsTimerComplete] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsTimerComplete(true);
    }, SPLASH_DURATION_MS);

    return () => clearTimeout(timer);
  }, []);

  const isSplashVisible = (!fontsLoaded && !fontError) || !isTimerComplete;

  if (isSplashVisible) {
    return (
      <View style={styles.splash}>
        <StatusBar style="dark" />
        <View style={styles.splashContent}>
          <Image
            source={SPLASH_LOGO}
            style={styles.splashLogo}
            resizeMode="contain"
          />
          <Text style={styles.splashTagline}>Workforce Management Platform</Text>
          <ActivityIndicator
            size="small"
            color={tokens.colors.primary}
            style={styles.splashLoader}
          />
        </View>
        <Text style={styles.splashFooter}>Secured Enterprise Access</Text>
      </View>
    );
  }

  return (
    <Provider store={store}>
      <ThemeProvider>
        <DialogProvider>
          <PushNotificationBridge />
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(app)" />
          </Stack>
        </DialogProvider>
      </ThemeProvider>
    </Provider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: tokens.colors.background,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 60,
  },
  splashContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogo: {
    width: 220,
    height: 98,
    marginBottom: 16,
  },
  splashTagline: {
    color: tokens.colors.textMuted,
    fontSize: 13,
    letterSpacing: 0.3,
    marginBottom: 28,
  },
  splashLoader: {
    marginTop: 8,
  },
  splashFooter: {
    color: tokens.colors.textMuted,
    fontSize: 11,
    letterSpacing: 0.3,
    opacity: 0.75,
  },
});
