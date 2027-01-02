import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { formatRoleLabel } from '@/features/auth/store/selectors';

export interface WelcomeBannerProps {
  userName?: string;
  role?: string;
  onPressProfile?: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function WelcomeBanner({
  userName = 'Team Member',
  role = 'employee',
  onPressProfile,
}: WelcomeBannerProps) {
  const { tokens } = useTheme();
  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(new Date());

  const firstName = userName.trim().split(' ')[0] || userName;
  const roleLabel = formatRoleLabel(role);

  const content = (
    <Card
      variant="elevated"
      padding="lg"
      style={[
        styles.heroCard,
        {
          backgroundColor: tokens.colors.primaryDark,
          borderColor: tokens.colors.primaryMid,
        },
      ]}
    >
      <Stack gap="sm">
        <Row justify="space-between" align="center">
          <ThemedText
            variant="caption"
            style={[styles.dateText, { color: tokens.colors.onDarkSubtle }]}
          >
            {todayFormatted.toUpperCase()}
          </ThemedText>
          <Badge
            label={roleLabel}
            variant="success"
            showDot
            style={{
              backgroundColor: tokens.colors.onDarkBadgeSuccessBg,
              borderColor: tokens.colors.onDarkBadgeSuccessBorder,
            }}
          />
        </Row>

        <Row justify="space-between" align="center" gap="sm">
          <View style={styles.greetingBlock}>
            <ThemedText
              variant="muted"
              style={[styles.greetingLabel, { color: tokens.colors.onDarkMuted }]}
            >
              {getGreeting()},
            </ThemedText>
            <ThemedText
              variant="title"
              style={[styles.userName, { color: tokens.colors.onDark }]}
              numberOfLines={1}
            >
              {firstName}
            </ThemedText>
          </View>
          {onPressProfile ? (
            <View style={[styles.profileHint, { backgroundColor: tokens.colors.onDarkSurfaceStrong }]}>
              <Icon name="person" size={18} color={tokens.colors.onDarkMuted} />
            </View>
          ) : null}
        </Row>

        <ThemedText variant="caption" style={[styles.subtext, { color: tokens.colors.onDarkMeta }]}>
          Workforce operations, shift tracking & approvals synced in real time.
        </ThemedText>
      </Stack>
    </Card>
  );

  if (onPressProfile) {
    return (
      <Pressable
        onPress={onPressProfile}
        style={({ pressed }) => ({ opacity: pressed ? 0.92 : 1 })}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 22,
  },
  dateText: {
    letterSpacing: 1,
    fontWeight: '700',
  },
  greetingBlock: {
    marginTop: 2,
    flex: 1,
  },
  greetingLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  userName: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  profileHint: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
  },
  subtext: {
    fontSize: 12,
    lineHeight: 17,
  },
});
