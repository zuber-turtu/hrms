import React, { useState } from 'react';
import { StyleSheet, Alert, Pressable } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Button, Badge, TextInput } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { WfhRequest } from '../types';
import { useReviewWfhRequestMutation } from '../services/leaves-api';
import { TruncatedReason } from './truncated-reason';

export interface WfhApprovalCardProps {
  request: WfhRequest;
  onReviewed?: () => void;
  onShowDetail?: (request: WfhRequest) => void;
  onEmployeePress?: (employeeId: number, employeeName?: string) => void;
}

export function WfhApprovalCard({ request, onReviewed, onShowDetail, onEmployeePress }: WfhApprovalCardProps) {
  const { tokens } = useTheme();
  const [reviewMutation, { isLoading }] = useReviewWfhRequestMutation();
  const [isRejecting, setIsRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const employeeId = request.employee_id ?? request.employeeId;
  const employeeName = request.employee_name || 'Team Member';
  const startDate = request.start_date ?? request.startDate;
  const endDate = request.end_date ?? request.endDate;
  const totalDays = request.total_days ?? request.totalDays ?? 1;
  const isHalfDay = Boolean(request.is_half_day ?? request.isHalfDay);
  const halfSession = request.half_day_session ?? request.halfDaySession;

  const handleApprove = async () => {
    try {
      await reviewMutation({
        requestId: request.id,
        status: 'approved',
      }).unwrap();
      Alert.alert('Approved', `Work From Home request for ${employeeName} has been approved.`);
      onReviewed?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      Alert.alert('Error', error.data?.detail || 'Failed to approve WFH request.');
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectionReason.trim()) {
      Alert.alert('Required', 'Please enter a rejection reason.');
      return;
    }
    try {
      await reviewMutation({
        requestId: request.id,
        status: 'rejected',
        rejection_reason: rejectionReason.trim(),
      }).unwrap();
      setIsRejecting(false);
      Alert.alert('Rejected', `Work From Home request for ${employeeName} has been declined.`);
      onReviewed?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      Alert.alert('Error', error.data?.detail || 'Failed to decline WFH request.');
    }
  };

  return (
    <Pressable
      disabled={!onShowDetail}
      onPress={() => onShowDetail?.(request)}
      style={({ pressed }) => ({ opacity: onShowDetail && pressed ? 0.9 : 1 })}
    >
      <Card variant="elevated" padding="md">
      <Stack gap="sm">
        <Row justify="space-between" align="center" gap="sm">
          <Pressable
            disabled={!onEmployeePress || !employeeId}
            onPress={() => employeeId && onEmployeePress?.(employeeId, employeeName)}
            style={({ pressed }) => ({ flex: 1, opacity: onEmployeePress && pressed ? 0.75 : 1 })}
          >
            <ThemedText variant="header" style={{ fontSize: 16 }} numberOfLines={1}>
              {employeeName}
            </ThemedText>
          </Pressable>
          <Badge label="WFH Request" variant="info" />
        </Row>

        <Row align="center" gap="xs">
          <Icon name="home" size={14} color={tokens.colors.primary} />
          <ThemedText variant="muted" style={{ fontSize: 13 }}>
            {formatDate(startDate)} → {formatDate(endDate)} ({isHalfDay ? `0.5 day (${halfSession === 'second_half' ? '2nd Half' : '1st Half'})` : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`})
          </ThemedText>
        </Row>

        {request.reason ? (
          <TruncatedReason
            reason={request.reason}
            maxChars={75}
            onPressMore={() => onShowDetail?.(request)}
          />
        ) : null}

        {isRejecting ? (
          <Stack gap="xs" style={[styles.rejectionBox, { backgroundColor: tokens.colors.errorLight }]}>
            <ThemedText variant="caption" style={{ color: tokens.colors.errorDark, fontWeight: '700' }}>
              REJECTION REMARKS
            </ThemedText>
            <TextInput
              placeholder="State reason for declining WFH..."
              value={rejectionReason}
              onChangeText={setRejectionReason}
              multiline
            />
            <Row gap="xs" style={{ marginTop: 4 }}>
              <Button
                title="Cancel"
                variant="outline"
                size="sm"
                onPress={() => setIsRejecting(false)}
                style={{ flex: 1 }}
              />
              <Button
                title="Confirm Reject"
                variant="danger"
                size="sm"
                onPress={handleRejectConfirm}
                isLoading={isLoading}
                style={{ flex: 1 }}
              />
            </Row>
          </Stack>
        ) : (
          <Row gap="sm" style={{ marginTop: 4 }}>
            <Button
              title="Decline"
              variant="outline"
              size="sm"
              icon="close"
              onPress={() => setIsRejecting(true)}
              style={{ flex: 1 }}
            />
            <Button
              title="Approve WFH"
              variant="primary"
              size="sm"
              icon="check"
              onPress={handleApprove}
              isLoading={isLoading}
              style={{ flex: 1 }}
            />
          </Row>
        )}
      </Stack>
    </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  reasonText: {
    fontStyle: 'italic',
    fontSize: 13,
    lineHeight: 18,
    opacity: 0.9,
  },
  rejectionBox: {
    padding: 10,
    borderRadius: 10,
    marginTop: 4,
  },
});
