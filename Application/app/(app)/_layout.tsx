import React from 'react';
import { Stack, Redirect } from 'expo-router';
import { useSelector } from 'react-redux';
import { useTheme } from '@/theme';
import { ROUTES } from '@/constants';
import { selectIsAuthenticated } from '@/features/auth/store/selectors';

export default function AppLayout() {
  const { tokens } = useTheme();
  const isAuthenticated = useSelector(selectIsAuthenticated);

  if (!isAuthenticated) {
    return <Redirect href={ROUTES.AUTH.LOGIN} />;
  }

  const headerOptions = {
    headerShown: true,
    headerStyle: { backgroundColor: tokens.colors.primaryDark },
    headerTintColor: tokens.colors.onDark,
    headerTitleStyle: { fontWeight: '700' as const, fontSize: 17 },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal' as const,
    gestureEnabled: true,
    fullScreenGestureEnabled: true,
    statusBarStyle: 'light' as const,
  };

  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: true, statusBarStyle: 'dark' }}>
      <Stack.Screen name="(tabs)" options={{ title: '', statusBarStyle: 'dark' }} />
      <Stack.Screen
        name="documents"
        options={{
          ...headerOptions,
          title: 'Compliance & KYC',
        }}
      />
      <Stack.Screen
        name="company"
        options={{
          ...headerOptions,
          title: 'Organization & Directory',
        }}
      />
      <Stack.Screen
        name="audit"
        options={{
          ...headerOptions,
          title: 'Security Audit Trail',
        }}
      />
      <Stack.Screen
        name="add-employee"
        options={{
          ...headerOptions,
          title: 'Onboard Staff',
        }}
      />
      <Stack.Screen
        name="edit-employee"
        options={{
          ...headerOptions,
          title: 'Edit Profile',
        }}
      />
      <Stack.Screen
        name="notifications"
        options={{
          ...headerOptions,
          title: 'Notifications',
        }}
      />
    </Stack>
  );
}
