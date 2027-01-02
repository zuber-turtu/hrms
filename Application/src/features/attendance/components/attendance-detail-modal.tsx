import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { AttendanceLog } from '../types';

export interface AttendanceDetailModalProps {
  visible: boolean;
  log: AttendanceLog | null;
  onClose: () => void;
}

export function AttendanceDetailModal({
  visible,
  log,
  onClose,
}: AttendanceDetailModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  if (!log) return null;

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

  const employeeName = log.employee_name || 'My Punch Record';
  const initials = (() => {
    const parts = employeeName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  })();

  const locationText =
    typeof log.distance_m === 'number'
      ? log.in_range === false
        ? `Outside Perimeter (${Math.round(log.distance_m)}m)`
        : `Office Verified (${Math.round(log.distance_m)}m)`
      : log.is_exempt
        ? 'Remote / Geofence Exempt'
        : 'Standard Check-in';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.card,
              borderColor: tokens.colors.border,
              marginBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Header */}
          <Row
            justify="space-between"
            align="center"
            style={[styles.header, { borderBottomColor: tokens.colors.borderLight }]}
          >
            <Row align="center" gap="sm" style={{ flex: 1, marginRight: 8 }}>
              <View style={[styles.avatarCircle, { backgroundColor: tokens.colors.primary }]}>
                <ThemedText
                  variant="caption"
                  style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}
                >
                  {initials}
                </ThemedText>
              </View>
              <Stack gap="none" style={{ flex: 1 }}>
                <ThemedText
                  variant="header"
                  style={{ fontSize: 17, fontWeight: '800', color: tokens.colors.text }}
                  numberOfLines={1}
                >
                  {employeeName}
                </ThemedText>
                <ThemedText
                  variant="caption"
                  style={{ fontWeight: '700', color: tokens.colors.primaryDark, marginTop: 2 }}
                >
                  {formatDate(log.date)}
                </ThemedText>
              </Stack>
            </Row>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={[styles.closeBtn, { backgroundColor: tokens.colors.surfaceSubtle }]}
            >
              <Icon name="close" size={18} color={tokens.colors.text} />
            </Pressable>
          </Row>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Stack gap="md">
              {/* Department & Status */}
              <Row justify="space-between" align="center" gap="sm">
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, flex: 1 }}>
                  {log.department_name || 'Attendance & Timing Details'}
                </ThemedText>
                <Badge label={statusBadge.label} variant={statusBadge.variant} showDot />
              </Row>

              {/* Timing & Sessions Box */}
              <Card variant="outlined" padding="sm" style={{ borderRadius: 12 }}>
                <Stack gap="xs">
                  <ThemedText
                    variant="caption"
                    style={{ color: tokens.colors.textMuted, fontWeight: '700', fontSize: 10 }}
                  >
                    RECORDED TIMING
                  </ThemedText>
                  <Row justify="space-between" align="center">
                    <ThemedText variant="body" style={{ fontWeight: '600', flex: 1 }}>
                      {log.sessions ? log.sessions : `In: ${inTime}  •  Out: ${outTime}`}
                    </ThemedText>
                    <ThemedText
                      variant="body"
                      style={{ fontWeight: '800', color: tokens.colors.primaryDark }}
                    >
                      {activeTime}
                    </ThemedText>
                  </Row>
                </Stack>
              </Card>

              {/* Location / Remote Info */}
              <Row align="center" gap="xs">
                <Icon
                  name={log.is_exempt ? 'location_off' : 'pin_drop'}
                  size={15}
                  color={
                    log.is_exempt
                      ? tokens.colors.infoDark
                      : log.in_range === false
                        ? tokens.colors.warningDark
                        : tokens.colors.successDark
                  }
                />
                <ThemedText variant="body" style={{ fontSize: 13 }}>
                  {locationText}
                </ThemedText>
              </Row>

              {/* Full Override Note (when overridden) */}
              {log.is_overridden ? (
                <View
                  style={[
                    styles.overrideBox,
                    {
                      backgroundColor: tokens.colors.infoLight,
                      borderColor: tokens.colors.infoBorder,
                    },
                  ]}
                >
                  <Row align="center" gap="xs" style={{ marginBottom: 4 }}>
                    <Icon name="edit" size={14} color={tokens.colors.infoDark} />
                    <ThemedText
                      variant="caption"
                      style={{ color: tokens.colors.infoDark, fontWeight: '700', fontSize: 11 }}
                    >
                      FULL OVERRIDE NOTE
                    </ThemedText>
                  </Row>
                  <ThemedText variant="body" style={{ color: tokens.colors.infoDark, fontSize: 13 }}>
                    {log.override_reason || 'Adjusted by authorized reviewer.'}
                  </ThemedText>
                </View>
              ) : null}
            </Stack>
          </ScrollView>

          <View style={styles.footer}>
            <Button title="Close" variant="outline" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 18,
  },
  overrideBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  footer: {
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
});
