import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Pressable, type TextInput as RNTextInput } from 'react-native';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Sheet, TextInput, Button, TimePickerModal, showAppAlert } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import { useOverrideAttendanceMutation } from '../services/attendance-api';
import type { AttendanceLog } from '../types';

export interface OverrideAttendanceSheetProps {
  visible: boolean;
  log: AttendanceLog | null;
  onClose: () => void;
  onSuccess?: () => void;
}

function formatDisplayTime(time24: string): string {
  if (!time24 || !time24.includes(':')) return time24 || '--:--';
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  let h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function OverrideAttendanceSheet({
  visible,
  log,
  onClose,
  onSuccess,
}: OverrideAttendanceSheetProps) {
  const { tokens } = useTheme();
  const reasonRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const [checkInTime, setCheckInTime] = useState('09:30');
  const [checkOutTime, setCheckOutTime] = useState('18:30');
  const [activePicker, setActivePicker] = useState<'in' | 'out' | null>(null);
  const [reason, setReason] = useState('');
  const [overrideMutation, { isLoading }] = useOverrideAttendanceMutation();

  useEffect(() => {
    if (visible && log) {
      setCheckInTime(
        log.check_in
          ? new Date(log.check_in).toTimeString().slice(0, 5)
          : '09:30'
      );
      setCheckOutTime(
        log.check_out
          ? new Date(log.check_out).toTimeString().slice(0, 5)
          : '18:30'
      );
      setReason('');
      setActivePicker(null);
    }
  }, [visible, log]);

  if (!log) return null;

  const handleSave = async () => {
    if (!reason.trim()) {
      showAppAlert('Reason Required', 'Provide an audit reason for adjusting this attendance punch.');
      return;
    }

    try {
      await overrideMutation({
        logId: log.id,
        check_in_time: checkInTime.trim() || undefined,
        check_out_time: checkOutTime.trim() || undefined,
        reason: reason.trim(),
      }).unwrap();

      showAppAlert('Punch Regularized', 'Attendance record has been adjusted and logged in audit trail.');
      onClose();
      onSuccess?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      showAppAlert('Adjustment Blocked', error.data?.detail || 'Unable to override this attendance record.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Regularize Attendance Punch"
      footer={
        <Row gap="sm">
          <Button
            title="Cancel"
            variant="outline"
            onPress={onClose}
            style={{ flex: 1 }}
          />
          <Button
            title="Save Adjustment"
            icon="check"
            variant="primary"
            onPress={handleSave}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <Stack gap="xs">
          <ThemedText variant="body" style={{ fontWeight: '700' }}>
            {log.employee_name || 'Employee'} • {formatDate(log.date)}
          </ThemedText>
          <ThemedText variant="caption">
            Select accurate punch times below. Every adjustment is immutably logged in the Security Audit Ledger.
          </ThemedText>
        </Stack>

        <Row gap="sm">
          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              Check-In Time
            </ThemedText>
            <Pressable
              onPress={() => setActivePicker('in')}
              accessibilityRole="button"
              accessibilityLabel="Select check-in time"
              style={[
                styles.timePickerTrigger,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceSubtle,
                  borderRadius: tokens.radii.md,
                },
              ]}
            >
              <ThemedText variant="body" style={{ fontWeight: '600' }}>
                {formatDisplayTime(checkInTime)}
              </ThemedText>
              <Icon name="schedule" size={18} color={tokens.colors.primary} />
            </Pressable>
          </Stack>

          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              Check-Out Time
            </ThemedText>
            <Pressable
              onPress={() => setActivePicker('out')}
              accessibilityRole="button"
              accessibilityLabel="Select check-out time"
              style={[
                styles.timePickerTrigger,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceSubtle,
                  borderRadius: tokens.radii.md,
                },
              ]}
            >
              <ThemedText variant="body" style={{ fontWeight: '600' }}>
                {formatDisplayTime(checkOutTime)}
              </ThemedText>
              <Icon name="schedule" size={18} color={tokens.colors.primary} />
            </Pressable>
          </Stack>
        </Row>

        <TextInput
          ref={reasonRef}
          label="Audit Reason"
          placeholder="e.g., Forgot to punch out after client meeting"
          value={reason}
          onChangeText={setReason}
          multiline
          numberOfLines={3}
          style={{ minHeight: 68, textAlignVertical: 'top' }}
        />
      </Stack>

      <TimePickerModal
        visible={activePicker !== null}
        title={activePicker === 'in' ? 'Select Check-In Time' : 'Select Check-Out Time'}
        value={activePicker === 'in' ? checkInTime : checkOutTime}
        onSelect={(time24) => {
          if (activePicker === 'in') {
            setCheckInTime(time24);
          } else {
            setCheckOutTime(time24);
          }
          setActivePicker(null);
        }}
        onClose={() => setActivePicker(null)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  timePickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
});
