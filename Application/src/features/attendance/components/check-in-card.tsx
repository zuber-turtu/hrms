import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Button, Badge, AlertBanner } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import type { AttendanceStatus } from '../types';

export interface CheckInCardProps {
  status?: AttendanceStatus;
  isPunching: boolean;
  isLocating?: boolean;
  isWfhAssigned?: boolean;
  isGeofenceExempt?: boolean;
  isExemptFromGps?: boolean;
  liveTimeStr?: string;
  punchError?: string | null;
  onPunch: () => void;
}

export function CheckInCard({
  status,
  isPunching,
  isLocating,
  isWfhAssigned,
  isGeofenceExempt,
  isExemptFromGps,
  liveTimeStr,
  punchError,
  onPunch,
}: CheckInCardProps) {
  const { tokens } = useTheme();
  const isCheckedIn = Boolean(status?.isCheckedIn ?? status?.is_checked_in);
  const displayTime =
    liveTimeStr ||
    status?.accumulatedTimeStr ||
    status?.accumulated_time_str ||
    '00:00:00';

  const isApprovedWfh = Boolean(isWfhAssigned);
  const isProfileExempt = Boolean(isGeofenceExempt);
  const hasExemption = Boolean(isExemptFromGps || isApprovedWfh || isProfileExempt);

  return (
    <Card variant="elevated" padding="none" style={styles.outerCard}>
      {/* Obsidian Teal Digital Clock Header */}
      <View style={[styles.clockHero, { backgroundColor: tokens.colors.primaryDark }]}>
        <Row justify="space-between" align="center" style={{ width: '100%' }}>
          <Row align="center" gap="xs">
            <Icon name="schedule" size={14} color={tokens.colors.onDarkSubtle} />
            <ThemedText
              variant="caption"
              style={[styles.heroEyebrow, { color: tokens.colors.onDarkSubtle }]}
            >
              LIVE SHIFT TRACKER (IST)
            </ThemedText>
          </Row>
          <Row align="center" gap="xs">
            {isApprovedWfh ? (
              <Badge
                label="WFH"
                variant="info"
                style={{
                  backgroundColor: tokens.colors.primaryLight,
                  borderColor: tokens.colors.primaryBorder,
                }}
              />
            ) : isProfileExempt ? (
              <Badge
                label="Remote"
                variant="info"
                style={{
                  backgroundColor: tokens.colors.primaryLight,
                  borderColor: tokens.colors.primaryBorder,
                }}
              />
            ) : null}
            <Badge
              label={isCheckedIn ? 'On Duty' : 'Off Duty'}
              variant={isCheckedIn ? 'success' : 'default'}
              showDot
              style={
                isCheckedIn
                  ? {
                      backgroundColor: tokens.colors.onDarkBadgeSuccessBg,
                      borderColor: tokens.colors.onDarkBadgeSuccessBorder,
                    }
                  : {
                      backgroundColor: tokens.colors.onDarkSurfaceStrong,
                      borderColor: tokens.colors.onDarkBorder,
                    }
              }
            />
          </Row>
        </Row>

        <View style={styles.timerContainer}>
          <ThemedText
            variant="title"
            style={[
              styles.timerText,
              { color: isCheckedIn ? tokens.colors.onDarkAccent : tokens.colors.onDark },
            ]}
          >
            {displayTime}
          </ThemedText>
          <ThemedText
            variant="caption"
            style={[styles.timerSubtext, { color: tokens.colors.onDarkMuted }]}
          >
            {isCheckedIn ? 'Accumulated active work duration today' : 'Ready to start your shift'}
          </ThemedText>
        </View>
      </View>

      {/* Controls Surface */}
      <View style={styles.controlsBody}>
        <Stack gap="md">
          {punchError ? <AlertBanner variant="error" message={punchError} /> : null}

          <Button
            title={
              isLocating
                ? 'Acquiring GPS...'
                : isCheckedIn
                ? 'Punch Out & End Shift'
                : 'Punch In & Start Shift'
            }
            icon={isCheckedIn ? 'logout' : 'login'}
            variant={isCheckedIn ? 'danger' : 'primary'}
            onPress={() => onPunch()}
            isLoading={isPunching}
            size="lg"
          />
        </Stack>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  outerCard: {
    overflow: 'hidden',
    borderRadius: 20,
  },
  clockHero: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
  },
  heroEyebrow: {
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  timerContainer: {
    alignItems: 'center',
    paddingTop: 16,
    gap: 4,
  },
  timerText: {
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  timerSubtext: {
    fontSize: 12,
  },
  controlsBody: {
    padding: 16,
  },
});
