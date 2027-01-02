import React from 'react';
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication, WfhRequest } from '../types';

export interface LeaveDetailModalProps {
  visible: boolean;
  onClose: () => void;
  item:
    | { kind: 'leave'; data: LeaveApplication }
    | { kind: 'wfh'; data: WfhRequest }
    | null;
}

export function LeaveDetailModal({ visible, onClose, item }: LeaveDetailModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  if (!visible || !item) return null;

  const isLeave = item.kind === 'leave';
  const data = item.data;

  const employeeName = data.employee_name || 'My Application';
  const initials = (() => {
    const parts = employeeName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  })();
  const status = (data.status || 'pending').toLowerCase();
  const startDate = data.start_date ?? data.startDate;
  const endDate = data.end_date ?? data.endDate;
  const totalDays = data.total_days ?? data.totalDays ?? 1;
  const isHalfDay = Boolean((data as { is_half_day?: boolean }).is_half_day);
  const halfSession = (data as { half_day_session?: string | null }).half_day_session;
  const reason = data.reason || 'No description provided.';
  const rejectionReason = (data as { rejection_reason?: string | null }).rejection_reason;
  const reviewedByName = (data as { reviewed_by_name?: string | null }).reviewed_by_name;
  const reviewedAt = (data as { reviewed_at?: string | null }).reviewed_at;
  const isDirectAllocation = Boolean((data as { is_direct_allocation?: boolean }).is_direct_allocation);

  const typeName = isLeave
    ? (data as LeaveApplication).leave_type_name ??
      (data as LeaveApplication).leaveTypeName ??
      'Leave'
    : isDirectAllocation
      ? 'Direct WFH Allocation'
      : 'Work From Home';

  const badgeVariants: Record<string, 'warning' | 'success' | 'error' | 'info' | 'default'> = {
    pending: 'warning',
    approved: 'success',
    rejected: 'error',
    lapsed: 'default',
    cancelled: 'default',
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.modalCard,
            {
              backgroundColor: tokens.colors.card,
              borderColor: tokens.colors.border,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          {/* Header */}
          <Row justify="space-between" align="center" style={styles.headerRow}>
            <Row align="center" gap="sm" style={{ flex: 1 }}>
              <View
                style={[
                  styles.avatarCircle,
                  {
                    backgroundColor: isLeave ? tokens.colors.primary : tokens.colors.info,
                  },
                ]}
              >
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
                  style={{ fontSize: 18, fontWeight: '800', color: tokens.colors.text }}
                  numberOfLines={1}
                >
                  {employeeName}
                </ThemedText>
                <ThemedText
                  variant="caption"
                  style={{
                    fontWeight: '700',
                    color: isLeave ? tokens.colors.primaryDark : tokens.colors.infoDark,
                    marginTop: 2,
                  }}
                  numberOfLines={1}
                >
                  {typeName}
                </ThemedText>
              </Stack>
            </Row>

            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={[styles.closeBtn, { backgroundColor: tokens.colors.surfaceSubtle }]}
            >
              <Icon name="close" size={16} color={tokens.colors.textMuted} />
            </Pressable>
          </Row>

          <ScrollView style={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <Stack gap="md" style={{ paddingVertical: 4 }}>
              {/* Status and Type Pills */}
              <Row justify="space-between" align="center" style={styles.summaryBar}>
                <Row gap="xs" align="center">
                  <Badge
                    label={status}
                    variant={badgeVariants[status] ?? 'default'}
                    showDot
                  />
                  {isHalfDay ? (
                    <Badge
                      label={`0.5 Day (${halfSession === 'second_half' ? '2nd' : '1st'} Half)`}
                      variant="default"
                    />
                  ) : null}
                </Row>
                <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.primaryDark }}>
                  {isHalfDay ? 'Half-Day' : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`}
                </ThemedText>
              </Row>

              {/* Date Interval Banner */}
              <Card variant="outlined" padding="sm" style={{ backgroundColor: tokens.colors.surfaceSubtle }}>
                <Row align="center" gap="sm">
                  <Icon name="calendar_today" size={16} color={tokens.colors.primary} />
                  <Stack gap="none" style={{ flex: 1 }}>
                    <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                      SCHEDULED PERIOD
                    </ThemedText>
                    <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 14 }}>
                      {formatDate(startDate)} → {formatDate(endDate)}
                    </ThemedText>
                  </Stack>
                </Row>
              </Card>

              {/* Full Description / Reason Box */}
              <Stack gap="xs">
                <ThemedText
                  variant="caption"
                  style={{ color: tokens.colors.textMuted, fontWeight: '700', textTransform: 'uppercase' }}
                >
                  FULL REASON & PURPOSE
                </ThemedText>
                <View
                  style={[
                    styles.fullReasonBox,
                    {
                      backgroundColor: tokens.colors.card,
                      borderColor: tokens.colors.borderLight,
                    },
                  ]}
                >
                  <ThemedText variant="body" style={styles.fullReasonText}>
                    {reason}
                  </ThemedText>
                </View>
              </Stack>

              {/* Rejection / Note remarks if present */}
              {rejectionReason ? (
                <Stack gap="xs">
                  <ThemedText
                    variant="caption"
                    style={{ color: tokens.colors.errorDark, fontWeight: '700', textTransform: 'uppercase' }}
                  >
                    ADMINISTRATIVE REMARKS / REJECTION NOTE
                  </ThemedText>
                  <View
                    style={[
                      styles.remarkBox,
                      {
                        backgroundColor: tokens.colors.errorLight,
                        borderColor: tokens.colors.errorBorder,
                      },
                    ]}
                  >
                    <ThemedText variant="body" style={{ color: tokens.colors.errorDark, fontSize: 13, lineHeight: 18 }}>
                      {rejectionReason}
                    </ThemedText>
                  </View>
                </Stack>
              ) : null}

              {/* Review Audit Stamp */}
              {reviewedByName ? (
                <Row align="center" gap="xs" style={styles.auditRow}>
                  <Icon name="check_circle" size={14} color={tokens.colors.successDark} />
                  <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 12 }}>
                    {status === 'approved' ? 'Approved' : 'Reviewed'} by <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>{reviewedByName}</ThemedText>
                    {reviewedAt ? ` on ${formatDate(reviewedAt)}` : ''}
                  </ThemedText>
                </Row>
              ) : null}
            </Stack>
          </ScrollView>

          {/* Action Row */}
          <Button
            title="Done"
            variant="primary"
            size="md"
            onPress={onClose}
            style={{ marginTop: 12 }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 8,
  },
  headerRow: {
    marginBottom: 12,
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
  scrollContent: {
    maxHeight: 380,
  },
  summaryBar: {
    paddingVertical: 2,
  },
  fullReasonBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  fullReasonText: {
    fontSize: 14,
    lineHeight: 21,
    color: '#1E293B',
  },
  remarkBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  auditRow: {
    paddingTop: 4,
  },
});

