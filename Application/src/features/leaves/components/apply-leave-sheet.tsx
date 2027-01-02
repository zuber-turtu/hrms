import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  ScrollView,
  Modal,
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
import type { LeaveType, LeaveBalance, LeaveApplication, WfhRequest } from '../types';
import { findLeaveWfhConflict } from '../utils/date-conflicts';
import { usePreviewLeaveDaysQuery } from '../services/leaves-api';

export interface ApplyLeaveSheetProps {
  visible: boolean;
  onClose: () => void;
  leaveTypes: LeaveType[];
  balances: LeaveBalance[];
  existingLeaves?: LeaveApplication[];
  existingWfh?: WfhRequest[];
  isSubmitting: boolean;
  onSubmit: (payload: {
    leaveTypeId: number;
    startDate: string;
    endDate: string;
    reason: string;
    isHalfDay: boolean;
    halfDaySession?: 'first_half' | 'second_half';
  }) => Promise<{ ok: boolean; error?: string }>;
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

export function ApplyLeaveSheet({
  visible,
  onClose,
  leaveTypes,
  balances,
  existingLeaves = [],
  existingWfh = [],
  isSubmitting,
  onSubmit,
}: ApplyLeaveSheetProps) {
  const { tokens } = useTheme();
  const reasonRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const todayStr = getLocalIsoDate();

  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(
    leaveTypes[0]?.id ?? null
  );
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activeDatePicker, setActiveDatePicker] = useState<'start' | 'end' | null>(null);
  const [isCategoryPickerOpen, setIsCategoryPickerOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySession, setHalfDaySession] = useState<'first_half' | 'second_half'>('first_half');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const today = getLocalIsoDate();
      setStartDate(today);
      setEndDate(today);
      setErrorMessage(null);
      setIsCategoryPickerOpen(false);
      if (!selectedTypeId && leaveTypes[0]?.id) {
        setSelectedTypeId(leaveTypes[0].id);
      }
    }
  }, [visible, leaveTypes, selectedTypeId]);

  const activeTypeId = selectedTypeId ?? leaveTypes[0]?.id ?? null;
  const activeType = useMemo(
    () => leaveTypes.find((lt) => lt.id === activeTypeId) ?? leaveTypes[0] ?? null,
    [leaveTypes, activeTypeId]
  );

  const getTypeQuotaInfo = (lt: LeaveType | null) => {
    if (!lt) {
      return {
        balance: undefined as LeaveBalance | undefined,
        remaining: 0,
        totalAllocated: 0,
        usedDays: 0,
        pendingDays: 0,
        isPaid: true,
        code: '',
        name: 'Select Category',
      };
    }
    const balance = balances.find((b) => (b.leave_type_id ?? b.leaveTypeId) === lt.id);
    const defaultDays = lt.default_days_per_year ?? lt.defaultDaysPerYear ?? 0;
    const remaining = balance
      ? (balance.remaining_days ?? balance.remainingDays ?? 0)
      : defaultDays;
    const totalAllocated = balance
      ? (balance.total_allocated ?? balance.totalAllocated ?? defaultDays)
      : defaultDays;
    const usedDays = balance ? (balance.used_days ?? balance.usedDays ?? 0) : 0;
    const pendingDays = balance?.pending_days ?? 0;
    const isPaid = lt.is_paid ?? lt.isPaid ?? balance?.is_paid ?? true;
    return {
      balance,
      remaining,
      totalAllocated,
      usedDays,
      pendingDays,
      isPaid,
      code: lt.code ?? '',
      name: lt.name,
    };
  };

  const activeQuota = getTypeQuotaInfo(activeType);
  const isLwp = activeQuota.code.toUpperCase() === 'LWP';

  const effectiveEndDate = isHalfDay ? startDate.trim() : endDate.trim();
  const isBasicRangeValid =
    Boolean(startDate.trim() && effectiveEndDate && effectiveEndDate >= startDate.trim());

  const { data: previewData } = usePreviewLeaveDaysQuery(
    {
      start_date: startDate.trim(),
      end_date: effectiveEndDate,
      is_half_day: isHalfDay,
    },
    { skip: !visible || !isBasicRangeValid }
  );

  // Live Duration & Balance Guard calculation (excluding company week-offs & holidays)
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
        weekOffCount: 0,
        holidayCount: 0,
        isZeroWorkingDays: false,
        isInsufficientBalance: false,
      };
    }

    if (d2.getTime() < d1.getTime()) {
      return {
        isValidDates: true,
        isInvalidRange: true,
        calendarDays: 0,
        requestedDays: 0,
        weekOffCount: 0,
        holidayCount: 0,
        isZeroWorkingDays: false,
        isInsufficientBalance: false,
      };
    }

    const diffMs = d2.getTime() - d1.getTime();
    const calendarDays = Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
    const fallbackDays = isHalfDay ? 0.5 : calendarDays;
    const requestedDays =
      previewData && typeof previewData.working_days === 'number'
        ? previewData.working_days
        : fallbackDays;
    const weekOffCount = previewData?.week_off_count ?? 0;
    const holidayCount = previewData?.holiday_count ?? 0;
    const isZeroWorkingDays = requestedDays <= 0;
    const isInsufficientBalance = !isLwp && requestedDays > activeQuota.remaining;

    return {
      isValidDates: true,
      isInvalidRange: false,
      calendarDays,
      requestedDays,
      weekOffCount,
      holidayCount,
      isZeroWorkingDays,
      isInsufficientBalance,
    };
  }, [startDate, endDate, isHalfDay, isLwp, activeQuota.remaining, previewData]);

  const isPastDate = Boolean(startDate.trim() && startDate.trim() < getLocalIsoDate());

  const dateConflict = useMemo(
    () =>
      findLeaveWfhConflict({
        requestKind: 'leave',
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
    !activeTypeId ||
    isPastDate ||
    Boolean(dateConflict) ||
    durationCalc.isInvalidRange ||
    durationCalc.isZeroWorkingDays ||
    durationCalc.isInsufficientBalance;

  const handleSubmit = async () => {
    setErrorMessage(null);
    if (!activeTypeId) {
      setErrorMessage('Please select a leave category.');
      return;
    }
    if (!startDate.trim() || (!isHalfDay && !endDate.trim())) {
      setErrorMessage('Please select both start and end dates.');
      return;
    }
    if (isPastDate) {
      setErrorMessage('Past dates cannot be selected. Start date must be today or later.');
      return;
    }
    if (dateConflict) {
      setErrorMessage(dateConflict.message);
      return;
    }
    if (durationCalc.isInvalidRange) {
      setErrorMessage('End date cannot be earlier than start date.');
      return;
    }
    if (durationCalc.isInsufficientBalance) {
      setErrorMessage(
        `Insufficient balance: You requested ${formatDayCount(durationCalc.requestedDays)} day(s), but only have ${formatDayCount(activeQuota.remaining)} day(s) available for ${activeQuota.name}.`
      );
      return;
    }
    if (!reason.trim()) {
      setErrorMessage('Please provide specific details or context for your time-off request.');
      return;
    }

    const res = await onSubmit({
      leaveTypeId: activeTypeId,
      startDate: startDate.trim(),
      endDate: isHalfDay ? startDate.trim() : endDate.trim(),
      reason: reason.trim(),
      isHalfDay,
      halfDaySession: isHalfDay ? halfDaySession : undefined,
    });

    if (res.ok) {
      setReason('');
      setIsHalfDay(false);
      onClose();
    } else {
      setErrorMessage(res.error || 'Could not submit leave request.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Leave Application"
      footer={
        <Row gap="sm">
          <Button
            title="Cancel"
            variant="outline"
            size="md"
            onPress={onClose}
            style={{ flex: 1 }}
          />
          <Button
            title="Submit"
            icon="check"
            variant="primary"
            size="md"
            onPress={handleSubmit}
            isLoading={isSubmitting}
            disabled={isSubmitDisabled}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
          Select category and dates to apply for time-off.
        </ThemedText>

        {/* Category Selector Dropdown + Live Quota Hint (matching Web) */}
        <Stack gap="xs">
          <ThemedText variant="caption" style={{ fontWeight: '700' }}>
            LEAVE CATEGORY <ThemedText style={{ color: tokens.colors.error }}>*</ThemedText>
          </ThemedText>

          <Pressable
            onPress={() => setIsCategoryPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Select leave category"
            style={({ pressed }) => [
              styles.categoryTrigger,
              {
                borderColor: tokens.colors.border,
                backgroundColor: tokens.colors.card,
                borderRadius: tokens.radii.md,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Row align="center" gap="sm" style={{ flex: 1, minWidth: 0 }}>
              <View
                style={[
                  styles.categoryAvatar,
                  { backgroundColor: tokens.colors.primary },
                ]}
              >
                <ThemedText
                  variant="caption"
                  style={{ color: tokens.colors.onPrimary, fontWeight: '800', fontSize: 13 }}
                >
                  {activeQuota.name[0]?.toUpperCase() ?? 'L'}
                </ThemedText>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText
                  variant="body"
                  numberOfLines={1}
                  style={{ fontWeight: '700', color: tokens.colors.text }}
                >
                  {activeQuota.name}
                  {activeQuota.code ? (
                    <ThemedText
                      variant="caption"
                      style={{ color: tokens.colors.textMuted, fontWeight: '500' }}
                    >
                      {' '}
                      ({activeQuota.code})
                    </ThemedText>
                  ) : null}
                </ThemedText>
              </View>
            </Row>

            <Row align="center" gap="xs" style={{ marginLeft: 8 }}>
              {activeType ? (
                <Badge
                  label={`${formatDayCount(activeQuota.remaining)}d Available`}
                  variant={activeQuota.remaining > 0 || isLwp ? 'info' : 'error'}
                />
              ) : null}
              <Icon
                name="chevron_right"
                size={16}
                color={tokens.colors.textMuted}
                style={{ transform: [{ rotate: '90deg' }] }}
              />
            </Row>
          </Pressable>

          {/* Dynamic Quota Hint Banner (LWP / Exhausted / Available) */}
          {activeType ? (
            <View
              style={[
                styles.quotaHintBox,
                isLwp
                  ? {
                      backgroundColor: tokens.colors.warningSurface,
                      borderColor: tokens.colors.warningBorder,
                    }
                  : activeQuota.remaining <= 0
                    ? {
                        backgroundColor: tokens.colors.errorLight,
                        borderColor: tokens.colors.errorBorder,
                      }
                    : {
                        backgroundColor: tokens.colors.primaryLight,
                        borderColor: tokens.colors.primaryBorder,
                      },
              ]}
            >
              <Row align="center" gap="xs">
                <Icon
                  name={
                    isLwp
                      ? 'warning'
                      : activeQuota.remaining <= 0
                        ? 'error'
                        : 'info'
                  }
                  size={15}
                  color={
                    isLwp
                      ? tokens.colors.warning
                      : activeQuota.remaining <= 0
                        ? tokens.colors.error
                        : tokens.colors.primary
                  }
                />
                <ThemedText
                  variant="caption"
                  style={{
                    flex: 1,
                    fontWeight: '600',
                    color: isLwp
                      ? tokens.colors.warningDark
                      : activeQuota.remaining <= 0
                        ? tokens.colors.errorDark
                        : tokens.colors.primaryDark,
                  }}
                >
                  {isLwp
                    ? 'Unpaid Leave (Loss of Pay) • Salary deductions apply.'
                    : activeQuota.remaining <= 0
                      ? `Quota Exhausted: 0 days remaining for ${activeQuota.name}.`
                      : `Available balance for ${activeQuota.name}: ${formatDayCount(activeQuota.remaining)} day(s) (${activeQuota.isPaid ? 'Paid Leave' : 'Unpaid'}).`}
                </ThemedText>
              </Row>

              {activeQuota.balance ? (
                <Stack gap="xs" style={{ marginTop: 6, paddingLeft: 21 }}>
                  <Row justify="space-between" align="center">
                    <ThemedText
                      variant="caption"
                      style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                    >
                      Total: {formatDayCount(activeQuota.totalAllocated)}d
                    </ThemedText>
                    <ThemedText
                      variant="caption"
                      style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                    >
                      Used: {formatDayCount(activeQuota.usedDays)}d • Pending:{' '}
                      {formatDayCount(activeQuota.pendingDays)}d
                    </ThemedText>
                  </Row>
                  {!isLwp && activeQuota.totalAllocated > 0 ? (
                    <View
                      style={[
                        styles.quotaTrack,
                        { backgroundColor: tokens.colors.card },
                      ]}
                    >
                      <View
                        style={[
                          styles.quotaFill,
                          {
                            width: `${Math.min(
                              100,
                              ((activeQuota.usedDays + activeQuota.pendingDays) /
                                activeQuota.totalAllocated) *
                                100
                            )}%`,
                            backgroundColor:
                              activeQuota.remaining <= 0
                                ? tokens.colors.error
                                : tokens.colors.primary,
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                </Stack>
              ) : null}
            </View>
          ) : null}
        </Stack>

        {/* Date Ranges */}
        <Row gap="sm">
          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              {isHalfDay ? 'Leave Date' : 'Start Date'}{' '}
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

        {/* Half-Day Session Selector (matching Web) */}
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

        {/* Real-Time Duration & Balance Guard Banner (matching Web #leave-calc-banner) */}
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
        ) : durationCalc.isInsufficientBalance ? (
          <AlertBanner
            variant="error"
            icon="error"
            title="Insufficient Balance"
            message={`You requested ${formatDayCount(durationCalc.requestedDays)} day(s), but have ${formatDayCount(activeQuota.remaining)} day(s) available for ${activeQuota.name}.`}
          />
        ) : durationCalc.isValidDates ? (
          <View
            style={[
              styles.calcBanner,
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
                    Duration: {formatDayCount(durationCalc.requestedDays)} Working Day(s) (
                    {isHalfDay
                      ? 'Half-Day'
                      : durationCalc.requestedDays === 1
                        ? 'Single Day'
                        : `${formatDayCount(durationCalc.requestedDays)} Days`}
                    )
                    {durationCalc.holidayCount > 0 || durationCalc.weekOffCount > 0
                      ? ` • Excluded: ${[
                          durationCalc.holidayCount > 0 ? `${durationCalc.holidayCount} Holiday` : '',
                          durationCalc.weekOffCount > 0 ? `${durationCalc.weekOffCount} Week-Off` : '',
                        ]
                          .filter(Boolean)
                          .join(', ')}`
                      : ''}
                  </ThemedText>
                </Row>
                <Badge
                  label={`-${formatDayCount(durationCalc.requestedDays)}d`}
                  variant="info"
                />
              </Row>
              <ThemedText
                variant="caption"
                style={{
                  color: tokens.colors.primaryDark,
                  fontSize: 11,
                  paddingLeft: 22,
                }}
              >
                {isLwp
                  ? 'Unpaid LWP • No paid leave quota deducted'
                  : `Balance impact: ${formatDayCount(activeQuota.remaining)}d → ${formatDayCount(
                      Math.max(0, activeQuota.remaining - durationCalc.requestedDays)
                    )}d remaining after request`}
              </ThemedText>
            </Stack>
          </View>
        ) : null}

        <TextInput
          ref={reasonRef}
          label="Reason for Leave *"
          placeholder="Please provide specific details or context for your time-off request..."
          value={reason}
          onChangeText={setReason}
          multiline
          numberOfLines={3}
          style={{ minHeight: 72, textAlignVertical: 'top' }}
        />

        {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
      </Stack>

      {/* Date Picker Modal */}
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

      {/* Leave Category Picker Modal */}
      <Modal
        visible={isCategoryPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCategoryPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setIsCategoryPickerOpen(false)}
        >
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: tokens.colors.card, borderColor: tokens.colors.border },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <Stack gap="sm">
              <Row justify="space-between" align="center">
                <ThemedText variant="header" style={{ fontSize: 16 }}>
                  Select Leave Category
                </ThemedText>
                <Pressable onPress={() => setIsCategoryPickerOpen(false)} hitSlop={8}>
                  <Icon name="close" size={18} color={tokens.colors.textMuted} />
                </Pressable>
              </Row>

              <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                <Stack gap="xs">
                  {leaveTypes.map((lt) => {
                    const info = getTypeQuotaInfo(lt);
                    const isSelected = activeTypeId === lt.id;
                    const isTypeLwp = info.code.toUpperCase() === 'LWP';
                    return (
                      <Pressable
                        key={lt.id}
                        onPress={() => {
                          setSelectedTypeId(lt.id);
                          setIsCategoryPickerOpen(false);
                        }}
                        style={({ pressed }) => [
                          styles.categoryOptionRow,
                          {
                            backgroundColor: isSelected
                              ? tokens.colors.primaryLight
                              : tokens.colors.surfaceSubtle,
                            borderColor: isSelected
                              ? tokens.colors.primaryBorder
                              : tokens.colors.borderLight,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Row align="center" gap="sm" style={{ flex: 1, minWidth: 0 }}>
                          <View
                            style={[
                              styles.categoryAvatar,
                              { backgroundColor: tokens.colors.primary },
                            ]}
                          >
                            <ThemedText
                              variant="caption"
                              style={{
                                color: tokens.colors.onPrimary,
                                fontWeight: '800',
                                fontSize: 13,
                              }}
                            >
                              {lt.name[0]?.toUpperCase() ?? 'L'}
                            </ThemedText>
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <ThemedText
                              variant="body"
                              numberOfLines={1}
                              style={{ fontWeight: '700', color: tokens.colors.text }}
                            >
                              {lt.name}
                            </ThemedText>
                            <ThemedText
                              variant="caption"
                              style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                            >
                              {info.code} • {info.isPaid ? 'Paid Leave' : 'Unpaid'}
                            </ThemedText>
                          </View>
                        </Row>

                        <Row align="center" gap="xs" style={{ marginLeft: 8 }}>
                          <Badge
                            label={`${formatDayCount(info.remaining)}d Left`}
                            variant={info.remaining > 0 || isTypeLwp ? 'info' : 'error'}
                          />
                          {isSelected ? (
                            <Icon name="check" size={16} color={tokens.colors.primaryDark} />
                          ) : null}
                        </Row>
                      </Pressable>
                    );
                  })}
                </Stack>
              </ScrollView>
            </Stack>
          </Pressable>
        </Pressable>
      </Modal>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  categoryTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  categoryAvatar: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quotaHintBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  quotaTrack: {
    height: 5,
    borderRadius: 999,
    overflow: 'hidden',
  },
  quotaFill: {
    height: '100%',
    borderRadius: 999,
  },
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
  calcBanner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  categoryOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
});
