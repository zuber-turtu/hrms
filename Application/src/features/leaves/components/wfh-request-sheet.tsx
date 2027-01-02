import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Alert,
  type TextInput as RNTextInput,
} from 'react-native';
import {
  Sheet,
  Button,
  TextInput,
  Badge,
  SegmentedControl,
  AlertBanner,
  DatePickerModal,
} from '@/components/ui';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Icon } from '@/icons';
import { getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import { useApplyWfhMutation } from '../services/leaves-api';
import type { LeaveApplication, WfhRequest } from '../types';
import { findLeaveWfhConflict } from '../utils/date-conflicts';

export interface WfhRequestSheetProps {
  visible: boolean;
  onClose: () => void;
  existingLeaves?: LeaveApplication[];
  existingWfh?: WfhRequest[];
  onSuccess?: () => void;
}

function formatDayCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
}

function parseIsoDay(iso: string): Date | null {
  const trimmed = iso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function WfhRequestSheet({
  visible,
  onClose,
  existingLeaves = [],
  existingWfh = [],
  onSuccess,
}: WfhRequestSheetProps) {
  const { tokens } = useTheme();
  const reasonRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const [applyWfhMutation, { isLoading }] = useApplyWfhMutation();
  const todayStr = getLocalIsoDate();

  const [startDate, setStartDate] = useState(() => getLocalIsoDate());
  const [endDate, setEndDate] = useState(() => getLocalIsoDate());
  const [activeDatePicker, setActiveDatePicker] = useState<'start' | 'end' | null>(null);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySession, setHalfDaySession] = useState<'first_half' | 'second_half'>('first_half');
  const [reason, setReason] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const today = getLocalIsoDate();
      setStartDate(today);
      setEndDate(today);
      setErrorMessage(null);
    }
  }, [visible]);

  const durationCalc = useMemo(() => {
    const d1 = parseIsoDay(startDate);
    const effectiveEnd = isHalfDay ? startDate : endDate;
    const d2 = parseIsoDay(effectiveEnd);

    if (!d1 || !d2) {
      return {
        isValidDates: false,
        isInvalidRange: false,
        calendarDays: 0,
        requestedDays: 0,
      };
    }

    if (d2.getTime() < d1.getTime()) {
      return {
        isValidDates: true,
        isInvalidRange: true,
        calendarDays: 0,
        requestedDays: 0,
      };
    }

    const diffMs = d2.getTime() - d1.getTime();
    const calendarDays = Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
    const requestedDays = isHalfDay ? 0.5 : calendarDays;

    return {
      isValidDates: true,
      isInvalidRange: false,
      calendarDays,
      requestedDays,
    };
  }, [startDate, endDate, isHalfDay]);

  const isPastDate = Boolean(startDate.trim() && startDate.trim() < getLocalIsoDate());

  const dateConflict = useMemo(
    () =>
      findLeaveWfhConflict({
        requestKind: 'wfh',
        startDate,
        endDate,
        isHalfDay,
        halfDaySession,
        existingLeaves,
        existingWfh,
      }),
    [startDate, endDate, isHalfDay, halfDaySession, existingLeaves, existingWfh]
  );

  const isSubmitDisabled =
    isPastDate || durationCalc.isInvalidRange || Boolean(dateConflict);

  const handleClose = () => {
    setReason('');
    setIsHalfDay(false);
    setErrorMessage(null);
    onClose();
  };

  const handleSubmit = async () => {
    setErrorMessage(null);

    if (!startDate.trim() || (!isHalfDay && !endDate.trim())) {
      setErrorMessage('Please select both start and end dates.');
      return;
    }
    if (isPastDate) {
      setErrorMessage('Past dates cannot be selected. Start date must be today or later.');
      return;
    }
    if (durationCalc.isInvalidRange) {
      setErrorMessage('End date cannot be earlier than start date.');
      return;
    }
    if (dateConflict) {
      setErrorMessage(dateConflict.message);
      return;
    }
    if (!reason.trim()) {
      setErrorMessage('Please describe your planned remote objectives or tasks.');
      return;
    }

    try {
      await applyWfhMutation({
        startDate: startDate.trim(),
        endDate: isHalfDay ? startDate.trim() : endDate.trim(),
        reason: reason.trim(),
        isHalfDay,
        halfDaySession: isHalfDay ? halfDaySession : undefined,
      }).unwrap();

      Alert.alert(
        'WFH Request Submitted',
        'Your Work From Home request has been submitted for approval. Geofencing will be waived once approved.',
        [
          {
            text: 'OK',
            onPress: () => {
              handleClose();
              onSuccess?.();
            },
          },
        ]
      );
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      setErrorMessage(
        error.data?.detail || error.message || 'Failed to submit WFH request.'
      );
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={handleClose}
      title="Request Work From Home"
      footer={
        <Row gap="sm">
          <Button
            title="Cancel"
            variant="outline"
            size="md"
            onPress={handleClose}
            style={{ flex: 1 }}
          />
          <Button
            title="Submit"
            icon="check"
            variant="primary"
            size="md"
            onPress={handleSubmit}
            isLoading={isLoading}
            disabled={isSubmitDisabled}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
          Apply for remote days with automatic geofence bypass upon approval.
        </ThemedText>

        {/* Date Ranges */}
        <Row gap="sm">
          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              {isHalfDay ? 'WFH Date' : 'Start Date'}{' '}
              <ThemedText style={{ color: tokens.colors.error }}>*</ThemedText>
            </ThemedText>
            <Pressable
              onPress={() => setActiveDatePicker('start')}
              accessibilityRole="button"
              accessibilityLabel="Select start date"
              style={[
                styles.datePickerTrigger,
                {
                  borderColor: tokens.colors.border,
                  backgroundColor: tokens.colors.surfaceSubtle,
                  borderRadius: tokens.radii.md,
                },
              ]}
            >
              <ThemedText variant="body" style={{ fontWeight: '500' }}>
                {startDate}
              </ThemedText>
              <Icon name="event_note" size={18} color={tokens.colors.primary} />
            </Pressable>
          </Stack>

          {!isHalfDay ? (
            <Stack style={{ flex: 1 }} gap="xs">
              <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
                End Date <ThemedText style={{ color: tokens.colors.error }}>*</ThemedText>
              </ThemedText>
              <Pressable
                onPress={() => setActiveDatePicker('end')}
                accessibilityRole="button"
                accessibilityLabel="Select end date"
                style={[
                  styles.datePickerTrigger,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: tokens.colors.surfaceSubtle,
                    borderRadius: tokens.radii.md,
                  },
                ]}
              >
                <ThemedText variant="body" style={{ fontWeight: '500' }}>
                  {endDate}
                </ThemedText>
                <Icon name="event_note" size={18} color={tokens.colors.primary} />
              </Pressable>
            </Stack>
          ) : null}
        </Row>

        {/* Half-Day Session Card */}
        <View
          style={[
            styles.halfDayCard,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.borderLight,
              borderRadius: tokens.radii.md,
            },
          ]}
        >
          <Pressable
            onPress={() =>
              setIsHalfDay((prev) => {
                const next = !prev;
                if (next) {
                  setEndDate(startDate);
                }
                return next;
              })
            }
            style={styles.halfDayRow}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: isHalfDay ? tokens.colors.primary : tokens.colors.border,
                  backgroundColor: isHalfDay ? tokens.colors.primary : 'transparent',
                },
              ]}
            >
              {isHalfDay ? <Icon name="check" size={14} color={tokens.colors.onPrimary} /> : null}
            </View>
            <ThemedText variant="body" style={{ fontWeight: '600' }}>
              Half-Day Session (0.5 Day)
            </ThemedText>
          </Pressable>

          {isHalfDay ? (
            <SegmentedControl<'first_half' | 'second_half'>
              value={halfDaySession}
              onChange={setHalfDaySession}
              options={[
                { value: 'first_half', label: 'First Half (Morning)' },
                { value: 'second_half', label: 'Second Half (Afternoon)' },
              ]}
            />
          ) : null}
        </View>

        {/* Real-Time Duration Banner */}
        {isPastDate ? (
          <AlertBanner
            variant="error"
            icon="warning"
            title="Past Date Not Allowed"
            message="Past dates cannot be selected. Please choose today or a future date."
          />
        ) : durationCalc.isInvalidRange ? (
          <AlertBanner
            variant="error"
            icon="warning"
            title="Invalid Date Range"
            message="End date cannot be earlier than start date."
          />
        ) : dateConflict ? (
          <AlertBanner
            variant="error"
            icon="warning"
            title={dateConflict.title}
            message={dateConflict.message}
          />
        ) : durationCalc.isValidDates ? (
          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: tokens.colors.primaryLight,
                borderColor: tokens.colors.primaryBorder,
                borderRadius: tokens.radii.md,
              },
            ]}
          >
            <Stack gap="xs">
              <Row align="center" justify="space-between" gap="xs">
                <Row align="center" gap="xs" style={{ flex: 1 }}>
                  <Icon name="calendar_today" size={16} color={tokens.colors.primaryDark} />
                  <ThemedText
                    variant="caption"
                    style={{ color: tokens.colors.primaryDark, fontWeight: '700' }}
                  >
                    Duration: {formatDayCount(durationCalc.requestedDays)} Day(s) (
                    {isHalfDay
                      ? 'Half-Day'
                      : durationCalc.calendarDays === 1
                        ? 'Single Day'
                        : `${durationCalc.calendarDays} Days`}
                    )
                  </ThemedText>
                </Row>
                <Badge
                  label={`${formatDayCount(durationCalc.requestedDays)}d`}
                  variant="info"
                />
              </Row>
              
            </Stack>
          </View>
        ) : null}

        <TextInput
          ref={reasonRef}
          label="Planned Remote Objectives & Tasks *"
          placeholder="Describe key tasks, projects, or deliverables planned during your remote days..."
          value={reason}
          onChangeText={setReason}
          multiline
          numberOfLines={3}
          style={{ minHeight: 72, textAlignVertical: 'top' }}
        />

       

        {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
      </Stack>

      <DatePickerModal
        visible={activeDatePicker !== null}
        title={activeDatePicker === 'start' ? 'Select Start Date' : 'Select End Date'}
        value={activeDatePicker === 'start' ? startDate : endDate}
        minDate={
          activeDatePicker === 'end' && startDate > todayStr ? startDate : todayStr
        }
        onSelect={(date) => {
          if (activeDatePicker === 'start') {
            setStartDate(date);
            if (date > endDate) {
              setEndDate(date);
            }
          } else if (activeDatePicker === 'end') {
            if (date < startDate) {
              setStartDate(date);
            }
            setEndDate(date);
          }
          setActiveDatePicker(null);
        }}
        onClose={() => setActiveDatePicker(null)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  datePickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  halfDayCard: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    gap: 10,
  },
  halfDayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
});
