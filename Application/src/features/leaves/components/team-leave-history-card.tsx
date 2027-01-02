import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication, WfhRequest } from '../types';
import { TruncatedReason } from './truncated-reason';

export interface TeamLeaveHistoryCardProps {
  item:
    | { kind: 'leave'; data: LeaveApplication }
    | { kind: 'wfh'; data: WfhRequest };
  onCancel?: (kind: 'leave' | 'wfh', id: number) => void;
  isCancelling?: boolean;
  canRevoke?: boolean;
  onShowDetail?: (item: TeamLeaveHistoryCardProps['item']) => void;
  onEmployeePress?: (employeeId: number, employeeName?: string) => void;
}

export function TeamLeaveHistoryCard({
  item,
  onCancel,
  isCancelling,
  canRevoke = false,
  onShowDetail,
  onEmployeePress,
}: TeamLeaveHistoryCardProps) {
  const { tokens } = useTheme();

  const isLeave = item.kind === 'leave';
  const data = item.data;

  const employeeId = data.employee_id ?? data.employeeId;
  const employeeName = data.employee_name || 'Team Member';
  const status = (data.status || 'pending').toLowerCase();
  const startDate = data.start_date ?? data.startDate;
  const endDate = data.end_date ?? data.endDate;
  const totalDays = data.total_days ?? data.totalDays ?? 1;
  const isHalfDay = Boolean((data as { is_half_day?: boolean }).is_half_day);
  const halfSession = (data as { half_day_session?: string }).half_day_session;
  const rejectionReason = (data as { rejection_reason?: string | null }).rejection_reason;
  const reviewedByName = (data as { reviewed_by_name?: string | null }).reviewed_by_name;
  const reviewedAt = (data as { reviewed_at?: string | null }).reviewed_at;
  const isDirectAllocation = Boolean((data as { is_direct_allocation?: boolean }).is_direct_allocation);

  const typeLabel = isLeave
    ? (data as LeaveApplication).leave_type_name ??
      (data as LeaveApplication).leaveTypeName ??
      'Leave'
    : isDirectAllocation
      ? 'Direct WFH'
      : 'WFH Request';

  const badgeVariants: Record<string, 'warning' | 'success' | 'error' | 'info' | 'default'> = {
    pending: 'warning',
    approved: 'success',
    rejected: 'error',
    lapsed: 'default',
    cancelled: 'default',
  };

  return (
    <Pressable
      disabled={!onShowDetail}
      onPress={() => onShowDetail?.(item)}
      style={({ pressed }) => ({ opacity: onShowDetail && pressed ? 0.9 : 1 })}
    >
      <Card variant="elevated" padding="md">
      <Stack gap="xs">
        {/* Top Header: Employee Name and Badges */}
        <Row justify="space-between" align="center" gap="sm">
          <Pressable
            disabled={!onEmployeePress || !employeeId}
            onPress={() => employeeId && onEmployeePress?.(employeeId, employeeName)}
            style={({ pressed }) => ({ flex: 1, opacity: onEmployeePress && pressed ? 0.75 : 1 })}
          >
            <Row align="center" gap="xs" style={{ flex: 1 }}>
              <View
                style={[
                  styles.avatarIcon,
                  {
                    backgroundColor: isLeave ? tokens.colors.primaryLight : tokens.colors.infoLight,
                    borderColor: isLeave ? tokens.colors.primaryBorder : tokens.colors.infoBorder,
                  },
                ]}
              >
                <Icon
                  name={isLeave ? 'event_note' : 'home'}
                  size={14}
                  color={isLeave ? tokens.colors.primaryDark : tokens.colors.infoDark}
                />
              </View>
              <ThemedText variant="body" style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
                {employeeName}
              </ThemedText>
            </Row>
          </Pressable>

          <Row gap="xs" align="center" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <Badge
              label={typeLabel}
              variant={isLeave ? 'info' : 'default'}
            />
            <Badge
              label={status}
              variant={badgeVariants[status] ?? 'default'}
              showDot
            />
            {data.has_work_conflict ? (
              <Badge label="Worked on Leave" variant="warning" />
            ) : null}
          </Row>
        </Row>

        {/* Date and Total Days */}
        <Row justify="space-between" align="center">
          <Row align="center" gap="xs">
            <Icon name="calendar_today" size={13} color={tokens.colors.primary} />
            <ThemedText variant="muted" style={{ fontSize: 13 }}>
              {formatDate(startDate)} → {formatDate(endDate)}
            </ThemedText>
          </Row>
          <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>
            {isHalfDay ? `0.5 day (${halfSession === 'second_half' ? '2nd' : '1st'} Half)` : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`}
          </ThemedText>
        </Row>

        {/* Reason / Notes */}
        {data.reason ? (
          <TruncatedReason
            reason={data.reason}
            maxChars={70}
            onPressMore={() => onShowDetail?.(item)}
          />
        ) : null}

        {/* Reviewer Audit Stamp */}
        {reviewedByName ? (
          <Row align="center" gap="xs" style={styles.auditRow}>
            <Icon name="check_circle" size={12} color={tokens.colors.successDark} />
            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
              {status === 'approved' ? 'Approved' : 'Reviewed'} by {reviewedByName}
              {reviewedAt ? ` on ${formatDate(reviewedAt)}` : ''}
            </ThemedText>
          </Row>
        ) : null}

        {/* Rejection / Lapse Note */}
        {rejectionReason ? (
          <View
            style={[
              styles.remarkBox,
              {
                backgroundColor: status === 'lapsed' ? tokens.colors.surface : tokens.colors.errorLight,
                borderColor: status === 'lapsed' ? tokens.colors.border : tokens.colors.errorBorder,
              },
            ]}
          >
            <ThemedText
              variant="caption"
              style={{
                color: status === 'lapsed' ? tokens.colors.textMuted : tokens.colors.errorDark,
                fontWeight: '600',
              }}
            >
              Note: {rejectionReason}
            </ThemedText>
          </View>
        ) : null}

        {/* Revocation Option for Admins on Approved Items */}
        {canRevoke && status === 'approved' && onCancel ? (
          <Row justify="flex-end" style={{ marginTop: 4 }}>
            <Button
              title="Revoke / Cancel"
              size="sm"
              variant="outline"
              icon="close"
              isLoading={isCancelling}
              onPress={() => onCancel(item.kind, data.id)}
            />
          </Row>
        ) : null}
      </Stack>
    </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  avatarIcon: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasonText: {
    lineHeight: 16,
    fontStyle: 'italic',
  },
  auditRow: {
    marginTop: 2,
  },
  remarkBox: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
});
