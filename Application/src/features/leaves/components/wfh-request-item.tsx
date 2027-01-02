import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import type { WfhRequest } from '../types';
import { TruncatedReason } from './truncated-reason';

export interface WfhRequestItemProps {
  request: WfhRequest;
  onCancel?: (id: number) => void;
  isCancelling?: boolean;
  onShowDetail?: (request: WfhRequest) => void;
}

export function WfhRequestItem({
  request,
  onCancel,
  isCancelling,
  onShowDetail,
}: WfhRequestItemProps) {
  const { tokens } = useTheme();
  const badgeVariants: Record<string, 'warning' | 'success' | 'error' | 'info' | 'default'> = {
    pending: 'warning',
    approved: 'success',
    rejected: 'error',
    lapsed: 'default',
    cancelled: 'default',
  };

  const status = (request.status || 'pending').toLowerCase();
  const startDate = request.start_date ?? request.startDate;
  const endDate = request.end_date ?? request.endDate;
  const totalDays = request.total_days ?? request.totalDays ?? 1;
  const isHalfDay = Boolean(request.is_half_day ?? request.isHalfDay);
  const halfSession = request.half_day_session ?? request.halfDaySession;
  const isDirect = Boolean(request.is_direct_allocation ?? request.isDirectAllocation);
  const rejectionReason = request.rejection_reason;
  const todayStr = getLocalIsoDate();
  const isPast = Boolean(startDate && startDate < todayStr);

  return (
    <Pressable
      disabled={!onShowDetail}
      onPress={() => onShowDetail?.(request)}
      style={({ pressed }) => ({ opacity: onShowDetail && pressed ? 0.9 : 1 })}
    >
      <Card variant="elevated" padding="md">
      <Stack gap="xs">
        <Row justify="space-between" align="center" gap="sm">
          <Row align="center" gap="xs" style={{ flex: 1 }}>
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: tokens.colors.primaryLight, borderColor: tokens.colors.primaryBorder },
              ]}
            >
              <Icon name="home" size={14} color={tokens.colors.primaryDark} />
            </View>
            <ThemedText variant="body" style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
              {isDirect ? 'WFH Allocation' : 'Work From Home'}
            </ThemedText>
          </Row>
          <Badge
            label={isDirect && status === 'approved' ? 'Allocated' : status}
            variant={badgeVariants[status] ?? 'default'}
            showDot
          />
        </Row>

        <Row justify="space-between" align="center">
          <ThemedText variant="muted" style={{ fontSize: 13 }}>
            {formatDate(startDate)} → {formatDate(endDate)}
          </ThemedText>
          <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.primaryDark }}>
            {isHalfDay
              ? `0.5 day (${halfSession === 'second_half' ? '2nd Half' : '1st Half'})`
              : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`}
          </ThemedText>
        </Row>

        {request.reason ? (
          <TruncatedReason
            reason={request.reason}
            maxChars={68}
            onPressMore={() => onShowDetail?.(request)}
          />
        ) : null}

        {status === 'approved' ? (
          <Row
            align="center"
            gap="xs"
            style={[
              styles.geofenceBox,
              {
                backgroundColor: tokens.colors.successLight,
                borderColor: tokens.colors.successBorder,
              },
            ]}
          >
            <Icon name="verified_user" size={13} color={tokens.colors.successDark} />
            <ThemedText variant="caption" style={{ color: tokens.colors.successDark, fontWeight: '600', fontSize: 11 }}>
              Geofence perimeter waived on scheduled dates
            </ThemedText>
          </Row>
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
                if (request.id) onCancel(request.id);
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
  iconCircle: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  geofenceBox: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
  remarkBox: {
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
});
