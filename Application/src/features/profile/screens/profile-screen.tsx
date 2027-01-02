import React, { useState } from 'react';
import { View, StyleSheet, Pressable, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { Screen, Stack, Row, Card } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Skeleton, showAppAlert } from '@/components/ui';
import { Icon, type IconName } from '@/icons';
import { useTheme } from '@/theme';
import { ROUTES } from '@/constants/routes';
import { selectAuthUser, selectIsAdmin, selectIsManagerOrAdmin } from '@/features/auth/store/selectors';
import { ForgotPasswordSheet } from '@/features/auth/components/forgot-password-sheet';
import { ProfileCard } from '../components/profile-card';
import { ChangePasswordSheet } from '../components/change-password-sheet';
import { useProfile } from '../hooks/use-profile';

interface ProfileMenuItemProps {
  icon: IconName;
  iconColor: string;
  iconBgColor: string;
  title: string;
  subtitle?: string;
  badge?: string;
  isDestructive?: boolean;
  onPress: () => void;
}

function ProfileMenuItem({
  icon,
  iconColor,
  iconBgColor,
  title,
  subtitle,
  badge,
  isDestructive = false,
  onPress,
}: ProfileMenuItemProps) {
  const { tokens } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.menuItem,
        {
          backgroundColor: pressed ? tokens.colors.surfaceSubtle : 'transparent',
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Row align="center" justify="space-between" style={{ width: '100%' }}>
        <Row align="center" gap="md" style={{ flex: 1, paddingRight: 8 }}>
          <View style={[styles.iconBadge, { backgroundColor: iconBgColor }]}>
            <Icon name={icon} size={20} color={iconColor} />
          </View>

          <Stack gap="none" style={{ flex: 1 }}>
            <ThemedText
              variant="body"
              style={[
                styles.menuTitle,
                { color: isDestructive ? tokens.colors.error : tokens.colors.text },
              ]}
              numberOfLines={1}
            >
              {title}
            </ThemedText>
            {subtitle ? (
              <ThemedText
                variant="caption"
                style={[styles.menuSubtitle, { color: tokens.colors.textMuted }]}
                numberOfLines={1}
              >
                {subtitle}
              </ThemedText>
            ) : null}
          </Stack>
        </Row>

        <Row align="center" gap="xs">
          {badge ? <Badge label={badge} variant="default" /> : null}
          <Icon name="chevron_right" size={18} color={tokens.colors.textMuted} />
        </Row>
      </Row>
    </Pressable>
  );
}

export function ProfileScreen() {
  const router = useRouter();
  const { tokens } = useTheme();
  const isAdmin = useSelector(selectIsAdmin);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const authUser = useSelector(selectAuthUser);
  const { profile, isLoading, refetch, handleLogout, handleOpenDocuments } = useProfile();
  const [refreshing, setRefreshing] = useState(false);
  const [isPasswordSheetOpen, setIsPasswordSheetOpen] = useState(false);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);

  const loginEmail = (
    profile?.company_email?.trim() ||
    profile?.email ||
    authUser?.email ||
    ''
  ).trim();

  const onRefresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };

  const handleEditProfile = () => {
    if (!profile) return;
    router.push({
      pathname: ROUTES.APP.EDIT_EMPLOYEE,
      params: { id: profile.id },
    } as any);
  };

  const confirmLogout = () => {
    showAppAlert(
      'Sign Out',
      'Are you sure you want to sign out of your HRMS account?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: handleLogout,
        },
      ]
    );
  };

  return (
    <Screen
      scrollable
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Stack gap="md" style={styles.container}>
        {/* Page Title */}
        <Row justify="space-between" align="center">
          <ThemedText
            variant="title"
            style={[styles.headerTitle, { color: tokens.colors.text }]}
          >
            My Profile
          </ThemedText>
        </Row>

        {/* Profile Hero & Glance Card */}
        {isLoading && !profile ? (
          <Skeleton height={190} borderRadius={18} />
        ) : (
          <ProfileCard profile={profile} />
        )}

        {/* Section 1: Employee Records */}
        <Stack gap="xs">
          <ThemedText
            variant="caption"
            style={[styles.sectionHeader, { color: tokens.colors.textMuted }]}
          >
            EMPLOYEE SERVICES
          </ThemedText>
          <Card variant="elevated" padding="none" style={styles.menuCard}>
            <ProfileMenuItem
              icon="badge"
              iconColor={tokens.colors.primary}
              iconBgColor={tokens.colors.primaryLight}
              title="Full Profile Details"
              subtitle="Personal, contact, address & bank details"
              onPress={handleEditProfile}
            />
            <View
              style={[styles.menuDivider, { backgroundColor: tokens.colors.borderLight }]}
            />
            <ProfileMenuItem
              icon="description"
              iconColor={tokens.colors.info}
              iconBgColor={tokens.colors.infoLight}
              title={isAdmin ? 'Team Documents & KYC' : 'Documents & KYC Vault'}
              subtitle={
                isAdmin
                  ? 'Inspect & verify employee KYC documents'
                  : isManager
                    ? 'Personal KYC & team document review'
                    : 'Identity proofs, contracts, and certificates'
              }
              onPress={handleOpenDocuments}
            />
          </Card>
        </Stack>

        {/* Section 2: Workspace */}
        <Stack gap="xs">
          <ThemedText
            variant="caption"
            style={[styles.sectionHeader, { color: tokens.colors.textMuted }]}
          >
            ORGANIZATION
          </ThemedText>
          <Card variant="elevated" padding="none" style={styles.menuCard}>
            <ProfileMenuItem
              icon={isManager ? 'group' : 'domain'}
              iconColor={tokens.colors.primaryMid}
              iconBgColor={tokens.colors.primaryLight}
              title={isManager ? 'Staff Directory' : 'Company & Policies'}
              subtitle={
                isManager
                  ? 'Colleagues, teams, and departments'
                  : 'Office details, work hours, and policies'
              }
              onPress={() => router.push(ROUTES.APP.COMPANY as any)}
            />
            {isAdmin ? (
              <>
                <View
                  style={[styles.menuDivider, { backgroundColor: tokens.colors.borderLight }]}
                />
                <ProfileMenuItem
                  icon="shield"
                  iconColor={tokens.colors.warning}
                  iconBgColor={tokens.colors.warningLight}
                  title="Security Audit Logs"
                  subtitle="System events & administrative audit trails"
                  badge="Admin"
                  onPress={() => router.push(ROUTES.APP.AUDIT as any)}
                />
              </>
            ) : null}
          </Card>
        </Stack>

        {/* Section 3: Security & Session */}
        <Stack gap="xs">
          <ThemedText
            variant="caption"
            style={[styles.sectionHeader, { color: tokens.colors.textMuted }]}
          >
            SECURITY & ACCESS
          </ThemedText>
          <Card variant="elevated" padding="none" style={styles.menuCard}>
            <ProfileMenuItem
              icon="lock"
              iconColor={tokens.colors.success}
              iconBgColor={tokens.colors.successLight}
              title="Change Password"
              subtitle="Update your login password anytime"
              onPress={() => setIsPasswordSheetOpen(true)}
            />
            <View
              style={[styles.menuDivider, { backgroundColor: tokens.colors.borderLight }]}
            />
            <ProfileMenuItem
              icon="logout"
              iconColor={tokens.colors.error}
              iconBgColor={tokens.colors.errorLight}
              title="Sign Out"
              subtitle="End active session on this device"
              isDestructive
              onPress={confirmLogout}
            />
          </Card>
        </Stack>

        {/* App Footer */}
        <View style={styles.footerContainer}>
          <ThemedText
            variant="caption"
            style={[styles.footerText, { color: tokens.colors.textMuted }]}
          >
            HRMS Enterprise Mobile • v1.0.0
          </ThemedText>
          {profile?.email ? (
            <ThemedText
              variant="caption"
              style={[styles.footerEmail, { color: tokens.colors.textMuted }]}
            >
              Signed in as {profile.email}
            </ThemedText>
          ) : null}
        </View>
      </Stack>

      <ChangePasswordSheet
        visible={isPasswordSheetOpen}
        onClose={() => setIsPasswordSheetOpen(false)}
        onPasswordChanged={handleLogout}
        onForgotPassword={() => setIsForgotPasswordOpen(true)}
      />

      <ForgotPasswordSheet
        visible={isForgotPasswordOpen}
        initialEmail={loginEmail}
        lockEmail
        onClose={() => setIsForgotPasswordOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 24,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginLeft: 4,
    marginBottom: 4,
  },
  menuCard: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  menuItem: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  menuSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  menuDivider: {
    height: 1,
    marginLeft: 66,
  },
  footerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 4,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  footerEmail: {
    fontSize: 11,
  },
});
