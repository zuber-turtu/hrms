import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { formatDate, getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication } from '../types';
import { TruncatedReason } from './truncated-reason';

export interface LeaveApplicationItemProps {
  application: LeaveApplication;
  onCancel?: (id: number) => void;
  isCancelling?: boolean;
  onShowDetail?: (application: LeaveApplication) => void;
}

export function LeaveApplicationItem({
  application,
  onCancel,
  isCancelling,
  onShowDetail,
}: LeaveApplicationItemProps) {
  const { tokens } = useTheme();
  const badgeVariants: Record<string, 'warning' | 'success' | 'error' | 'info' | 'default'> = {
    pending: 'warning',
    approved: 'success',
    rejected: 'error',
    lapsed: 'default',
    cancelled: 'default',
  };

  const status = (application.status || 'pending').toLowerCase();
  const typeName = application.leave_type_name ?? application.leaveTypeName ?? 'Leave Request';
  const startDate = application.start_date ?? application.startDate;
  const endDate = application.end_date ?? application.endDate;
  const totalDays = application.total_days ?? application.totalDays ?? 1;
  const isHalfDay = Boolean((application as { is_half_day?: boolean }).is_half_day);
  const rejectionReason = (application as { rejection_reason?: string | null }).rejection_reason;
  const todayStr = getLocalIsoDate();
  const isPast = Boolean(startDate && startDate < todayStr);

  return (
    <Pressable
      disabled={!onShowDetail}
      onPress={() => onShowDetail?.(application)}
      style={({ pressed }) => ({ opacity: onShowDetail && pressed ? 0.9 : 1 })}
    >
      <Card variant="elevated" padding="md">
      <Stack gap="xs">
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="body" style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
            {typeName}
          </ThemedText>
          <Badge
            label={status}
            variant={badgeVariants[status] ?? 'default'}
            showDot
          />
        </Row>

        <Row justify="space-between" align="center">
          <ThemedText variant="muted" style={{ fontSize: 13 }}>
            {formatDate(startDate)} → {formatDate(endDate)}
          </ThemedText>
          <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.primaryDark }}>
            {totalDays} {totalDays === 1 ? 'day' : 'days'}
            {isHalfDay ? ' (Half)' : ''}
          </ThemedText>
        </Row>

        {application.reason ? (
          <TruncatedReason
            reason={application.reason}
            maxChars={68}
            onPressMore={() => onShowDetail?.(application)}
          />
        ) : null}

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

        {(status === 'pending' || status === 'approved') && !isPast && onCancel ? (
          <Row justify="flex-end" style={{ marginTop: 6 }}>
            <Button
              title="Cancel Request"
              size="sm"
              variant="outline"
              icon="close"
              isLoading={isCancelling}
              onPress={() => {
                if (application.id) onCancel(application.id);
              }}
            />
          </Row>
        ) : null}
      </Stack>
    </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  remarkBox: {
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
