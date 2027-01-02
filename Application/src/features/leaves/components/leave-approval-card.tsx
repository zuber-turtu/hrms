import React, { useState } from 'react';
import { StyleSheet, Alert, Pressable } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Button, Badge, TextInput } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication } from '../types';
import { useReviewLeaveApplicationMutation } from '../services/leaves-api';
import { TruncatedReason } from './truncated-reason';

export interface LeaveApprovalCardProps {
  application: LeaveApplication;
  onReviewed?: () => void;
  onShowDetail?: (application: LeaveApplication) => void;
  onEmployeePress?: (employeeId: number, employeeName?: string) => void;
}

export function LeaveApprovalCard({ application, onReviewed, onShowDetail, onEmployeePress }: LeaveApprovalCardProps) {
  const { tokens } = useTheme();
  const [reviewMutation, { isLoading }] = useReviewLeaveApplicationMutation();
  const [isRejecting, setIsRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const employeeId = application.employee_id ?? application.employeeId;
  const employeeName = application.employee_name || 'Team Member';
  const typeName = application.leave_type_name ?? application.leaveTypeName ?? 'Leave';
  const startDate = application.start_date ?? application.startDate;
  const endDate = application.end_date ?? application.endDate;
  const totalDays = application.total_days ?? application.totalDays ?? 1;

  const handleApprove = async () => {
    try {
      await reviewMutation({
        applicationId: application.id,
        status: 'approved',
      }).unwrap();
      Alert.alert('Approved', `Leave request for ${employeeName} has been approved.`);
      onReviewed?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      Alert.alert('Error', error.data?.detail || 'Failed to approve application.');
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectionReason.trim()) {
      Alert.alert('Required', 'Please enter a rejection reason.');
      return;
    }
    try {
      await reviewMutation({
        applicationId: application.id,
        status: 'rejected',
        rejection_reason: rejectionReason.trim(),
      }).unwrap();
      setIsRejecting(false);
      Alert.alert('Rejected', `Leave request for ${employeeName} has been rejected.`);
      onReviewed?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      Alert.alert('Error', error.data?.detail || 'Failed to reject application.');
    }
  };

  return (
    <Pressable
      disabled={!onShowDetail}
      onPress={() => onShowDetail?.(application)}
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
          <Badge label={typeName} variant="info" />
        </Row>

        <Row align="center" gap="xs">
          <Icon name="calendar_today" size={14} color={tokens.colors.primary} />
          <ThemedText variant="muted" style={{ fontSize: 13 }}>
            {formatDate(startDate)} → {formatDate(endDate)} ({totalDays}{' '}
            {totalDays === 1 ? 'day' : 'days'})
          </ThemedText>
        </Row>

        {application.reason ? (
          <TruncatedReason
            reason={application.reason}
            maxChars={75}
            onPressMore={() => onShowDetail?.(application)}
          />
        ) : null}

        {isRejecting ? (
          <Stack gap="xs" style={[styles.rejectionBox, { backgroundColor: tokens.colors.errorLight }]}>
            <ThemedText variant="caption" style={{ color: tokens.colors.errorDark, fontWeight: '700' }}>
              REJECTION REMARKS
            </ThemedText>
            <TextInput
              placeholder="State reason for rejecting request..."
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
                icon="close"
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
              title="Reject"
              icon="close"
              variant="outline"
              size="sm"
              onPress={() => setIsRejecting(true)}
              style={{ flex: 1 }}
            />
            <Button
              title="Approve"
              icon="check"
              variant="primary"
              size="sm"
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
    paddingVertical: 2,
  },
  rejectionBox: {
    padding: 10,
    borderRadius: 10,
  },
});
