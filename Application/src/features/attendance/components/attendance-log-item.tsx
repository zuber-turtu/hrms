import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { AttendanceLog } from '../types';

export interface AttendanceLogItemProps {
  log: AttendanceLog;
  showEmployee?: boolean;
  canOverride?: boolean;
  onOverridePress?: (log: AttendanceLog) => void;
  onEmployeePress?: (log: AttendanceLog) => void;
  onDetailPress?: (log: AttendanceLog) => void;
}

export function AttendanceLogItem({
  log,
  canOverride = false,
  onOverridePress,
  onEmployeePress,
  onDetailPress,
}: AttendanceLogItemProps) {
  const { tokens } = useTheme();

  const inTime = log.check_in
    ? new Date(log.check_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : log.checkIn ?? '--';

  const outTime = log.check_out
    ? new Date(log.check_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : log.checkOut ?? '--';

  const activeTime =
    log.total_active ||
    (typeof log.totalHours === 'number' ? `${log.totalHours.toFixed(1)} hrs` : log.sessions ?? '--');

  const statusBadge = log.is_missed
    ? { label: 'Missed Out', variant: 'warning' as const }
    : log.is_overridden
      ? { label: 'Adjusted', variant: 'info' as const }
      : { label: log.work_mode || log.workMode || 'Verified', variant: 'success' as const };

  return (
    <Card variant="elevated" padding="md">
      <Stack gap="sm">
        {/* Header: Tapping Employee Name opens Monthly Calendar */}
        <Pressable
          disabled={!onEmployeePress}
          onPress={() => onEmployeePress?.(log)}
          style={({ pressed }) => ({ opacity: onEmployeePress && pressed ? 0.75 : 1 })}
        >
          <Row justify="space-between" align="center" gap="sm">
            <Row align="center" gap="xs" style={{ flex: 1 }}>
              <View
                style={[
                  styles.avatarCircle,
                  { backgroundColor: tokens.colors.primaryLight, borderColor: tokens.colors.primaryBorder },
                ]}
              >
                <ThemedText variant="caption" style={[styles.avatarText, { color: tokens.colors.primaryDark }]}>
                  {log.employee_name ? log.employee_name.trim().charAt(0).toUpperCase() : 'U'}
                </ThemedText>
              </View>
              <Stack gap="none" style={{ flex: 1 }}>
                <ThemedText variant="body" style={{ fontWeight: '700' }} numberOfLines={1}>
                  {log.employee_name || 'My Punch Record'}
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  {formatDate(log.date)}
                  {log.department_name ? ` • ${log.department_name}` : ''}
                </ThemedText>
              </Stack>
            </Row>
            <Row gap="xs" align="center">
              {log.has_leave_conflict ? (
                <Badge label="On Leave" variant="warning" />
              ) : null}
              <Badge label={statusBadge.label} variant={statusBadge.variant} showDot />
            </Row>
          </Row>
        </Pressable>

        {/* Timing Strip: Tapping Timing opens Full Attendance & Override Detail Modal */}
        <Pressable
          disabled={!onDetailPress}
          onPress={() => onDetailPress?.(log)}
          style={({ pressed }) => [
            styles.timesStrip,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.borderLight,
              opacity: onDetailPress && pressed ? 0.8 : 1,
            },
          ]}
        >
          <Row justify="space-between" align="center">
            <ThemedText variant="muted" style={styles.timeText} numberOfLines={1}>
              {log.sessions ? log.sessions : `In: ${inTime}  •  Out: ${outTime}`}
            </ThemedText>
            <ThemedText
              variant="caption"
              style={[styles.durationText, { color: tokens.colors.primaryDark }]}
            >
              {activeTime}
            </ThemedText>
          </Row>
        </Pressable>

        {/* One-Row Footer: Location/Remote on Left + Override Note & Adjust Button on Right */}
        <Row justify="space-between" align="center" gap="xs">
          {typeof log.distance_m === 'number' || log.is_exempt ? (
            <Row align="center" gap="xs" style={{ flex: 1, minWidth: 0 }}>
              <Icon
                name={typeof log.distance_m === 'number' ? 'pin_drop' : 'location_off'}
                size={14}
                color={
                  typeof log.distance_m === 'number'
                    ? log.in_range === false
                      ? tokens.colors.warningDark
                      : tokens.colors.successDark
                    : tokens.colors.infoDark
                }
              />
              <ThemedText variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                {typeof log.distance_m === 'number'
                  ? log.in_range === false
                    ? `Outside (${Math.round(log.distance_m)}m)`
                    : `Office (${Math.round(log.distance_m)}m)`
                  : 'Remote / Exempt'}
              </ThemedText>
            </Row>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          <Row align="center" gap="xs" style={{ flexShrink: 0 }}>
            {log.is_overridden && log.override_reason ? (
              <Pressable
                onPress={() => onDetailPress?.(log)}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.overridePill,
                  {
                    backgroundColor: tokens.colors.infoLight,
                    borderColor: tokens.colors.infoBorder,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Row align="center" gap="xs">
                  <Icon name="edit" size={11} color={tokens.colors.infoDark} />
                  <ThemedText
                    variant="caption"
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.infoDark,
                      fontWeight: '600',
                      fontSize: 11,
                      maxWidth: canOverride && onOverridePress ? 95 : 135,
                    }}
                  >
                    {log.override_reason}
                  </ThemedText>
                </Row>
              </Pressable>
            ) : null}

            {canOverride && onOverridePress ? (
              <Button
                title="Adjust"
                icon="edit"
                variant="secondary"
                size="sm"
                onPress={() => onOverridePress(log)}
              />
            ) : null}
          </Row>
        </Row>
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontWeight: '800',
    fontSize: 13,
  },
  timesStrip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  timeText: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    flex: 1,
    marginRight: 8,
  },
  durationText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  overridePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
});
