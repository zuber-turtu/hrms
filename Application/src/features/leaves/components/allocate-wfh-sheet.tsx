import React, { useState, useMemo, useRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  Pressable,
  View,
  type TextInput as RNTextInput,
} from 'react-native';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import {
  Sheet,
  TextInput,
  Button,
  Chip,
  Badge,
  AlertBanner,
  DatePickerModal,
  showAppAlert,
} from '@/components/ui';
import { Icon } from '@/icons';
import { getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import {
  useGetTeamQuotasQuery,
  useAllocateWfhMutation,
} from '../services/leaves-api';

export interface AllocateWfhSheetProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function AllocateWfhSheet({ visible, onClose, onSuccess }: AllocateWfhSheetProps) {
  const { tokens } = useTheme();
  const reasonRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const todayStr = getLocalIsoDate();

  const [selectedEmpIds, setSelectedEmpIds] = useState<number[]>([]);
  const [empSearch, setEmpSearch] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activeDatePicker, setActiveDatePicker] = useState<'start' | 'end' | null>(null);
  const [reason, setReason] = useState('');
  const [isSubmittingBulk, setIsSubmittingBulk] = useState(false);

  // /leaves/balances/team returns the exact jurisdiction-filtered subordinate list
  const { data: teamMembers = [], isLoading: isTeamLoading } = useGetTeamQuotasQuery(
    undefined,
    { skip: !visible }
  );
  const [allocateWfh] = useAllocateWfhMutation();

  const filteredMembers = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return teamMembers;
    return teamMembers.filter(
      (m) =>
        m.employee_name.toLowerCase().includes(q) ||
        (m.employee_code || '').toLowerCase().includes(q) ||
        (m.department_name || '').toLowerCase().includes(q)
    );
  }, [teamMembers, empSearch]);

  const toggleEmployee = (empId: number) => {
    setSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleSelectAllFiltered = () => {
    const filteredIds = filteredMembers.map((m) => m.employee_id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedEmpIds.includes(id));

    if (allSelected) {
      setSelectedEmpIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedEmpIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const durationCalc = useMemo(() => {
    const s = startDate.trim();
    const e = endDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) {
      return { isValidDates: false, isInvalidRange: false, calendarDays: 0 };
    }
    const d1 = new Date(`${s}T00:00:00`);
    const d2 = new Date(`${e}T00:00:00`);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) {
      return { isValidDates: false, isInvalidRange: false, calendarDays: 0 };
    }
    if (d2.getTime() < d1.getTime()) {
      return { isValidDates: true, isInvalidRange: true, calendarDays: 0 };
    }
    const calendarDays = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return { isValidDates: true, isInvalidRange: false, calendarDays };
  }, [startDate, endDate]);

  const isPastDate = Boolean(startDate.trim() && startDate.trim() < todayStr);
  const isSubmitDisabled = isPastDate || durationCalc.isInvalidRange;

  const handleSubmit = async () => {
    if (selectedEmpIds.length === 0) {
      showAppAlert('Select Team Member', 'Choose at least one subordinate team member to allocate WFH.');
      return;
    }
    if (!startDate.trim() || !endDate.trim() || !reason.trim()) {
      showAppAlert('Missing Details', 'Provide valid start date, end date, and allocation reason.');
      return;
    }
    if (isPastDate) {
      showAppAlert('Past Date Not Allowed', 'Start date must be today or a future date.');
      return;
    }
    if (durationCalc.isInvalidRange) {
      showAppAlert('Invalid Date Range', 'End date cannot be earlier than start date.');
      return;
    }

    setIsSubmittingBulk(true);
    try {
      const results = await Promise.allSettled(
        selectedEmpIds.map((empId) =>
          allocateWfh({
            employee_id: empId,
            start_date: startDate.trim(),
            end_date: endDate.trim(),
            reason: reason.trim(),
          }).unwrap()
        )
      );

      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;

      if (succeeded > 0 && failed === 0) {
        showAppAlert(
          'WFH Allocated',
          `Approved Work From Home granted to ${succeeded} team member${succeeded > 1 ? 's' : ''}. Geofencing is exempted for those dates.`
        );
        setReason('');
        setSelectedEmpIds([]);
        setEmpSearch('');
        onClose();
        onSuccess?.();
      } else if (succeeded > 0 && failed > 0) {
        showAppAlert(
          'Partial Allocation',
          `Granted WFH to ${succeeded} employee(s), but ${failed} failed due to permissions or invalid dates.`
        );
        onSuccess?.();
      } else {
        const firstErr = results[0] as PromiseRejectedResult;
        const detail = firstErr?.reason?.data?.detail;
        showAppAlert('Allocation Failed', detail || 'Could not allocate WFH for selected employees.');
      }
    } finally {
      setIsSubmittingBulk(false);
    }
  };

  const allFilteredSelected =
    filteredMembers.length > 0 &&
    filteredMembers.every((m) => selectedEmpIds.includes(m.employee_id));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Direct WFH Allocation"
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title={
              selectedEmpIds.length > 1
                ? `Grant WFH (${selectedEmpIds.length})`
                : 'Grant WFH'
            }
            icon="check"
            variant="primary"
            onPress={handleSubmit}
            isLoading={isSubmittingBulk}
            disabled={isSubmitDisabled}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="caption">
          Directly authorize Work From Home for one or more team members without prior application. Geofencing is automatically exempted on allocated dates.
        </ThemedText>

        <Stack gap="xs">
          <Row justify="space-between" align="center">
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              TEAM MEMBERS ({selectedEmpIds.length} SELECTED)
            </ThemedText>
            {filteredMembers.length > 0 ? (
              <Pressable onPress={handleSelectAllFiltered} hitSlop={6}>
                <ThemedText
                  variant="caption"
                  style={{ color: tokens.colors.primaryDark, fontWeight: '700', fontSize: 11 }}
                >
                  {allFilteredSelected ? 'Deselect All' : `Select All (${filteredMembers.length})`}
                </ThemedText>
              </Pressable>
            ) : null}
          </Row>

          <TextInput
            placeholder="Search team member by name, code, or dept..."
            value={empSearch}
            onChangeText={setEmpSearch}
            leftIcon="search"
            clearable
            autoCorrect={false}
            autoCapitalize="none"
          />

          {isTeamLoading && teamMembers.length === 0 ? (
            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
              Loading authorized team members...
            </ThemedText>
          ) : filteredMembers.length === 0 ? (
            <View
              style={[
                styles.emptyListBox,
                { backgroundColor: tokens.colors.surfaceSubtle, borderColor: tokens.colors.borderLight },
              ]}
            >
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                No authorized team members match "{empSearch}".
              </ThemedText>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.empRow}
            >
              {filteredMembers.map((emp) => (
                <Chip
                  key={emp.employee_id}
                  label={emp.employee_name}
                  selected={selectedEmpIds.includes(emp.employee_id)}
                  onPress={() => toggleEmployee(emp.employee_id)}
                />
              ))}
            </ScrollView>
          )}
        </Stack>

        <Row gap="sm">
          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              Start Date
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

          <Stack style={{ flex: 1 }} gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '600', color: tokens.colors.text }}>
              End Date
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
        </Row>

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
        ) : durationCalc.isValidDates ? (
          <View
            style={[
              styles.durationBanner,
              {
                backgroundColor: tokens.colors.primaryLight,
                borderColor: tokens.colors.primaryBorder,
                borderRadius: tokens.radii.md,
              },
            ]}
          >
            <Row align="center" justify="space-between" gap="xs">
              <Row align="center" gap="xs" style={{ flex: 1 }}>
                <Icon name="calendar_today" size={16} color={tokens.colors.primaryDark} />
                <ThemedText
                  variant="caption"
                  style={{ color: tokens.colors.primaryDark, fontWeight: '700' }}
                >
                  Duration: {durationCalc.calendarDays}{' '}
                  {durationCalc.calendarDays === 1 ? 'Day (Single Day)' : 'Days'}
                </ThemedText>
              </Row>
              <Badge label={`${durationCalc.calendarDays}d`} variant="info" />
            </Row>
          </View>
        ) : null}

        <TextInput
          ref={reasonRef}
          label="Allocation Reason"
          placeholder="e.g., Remote sprint coverage / weather advisory"
          value={reason}
          onChangeText={setReason}
          multiline
          numberOfLines={3}
          style={{ minHeight: 68, textAlignVertical: 'top' }}
        />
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
  empRow: {
    gap: 8,
    paddingVertical: 2,
  },
  emptyListBox: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  datePickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  durationBanner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
});
