import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Sheet, Button, SegmentedControl, Chip } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import {
  useGetEmployeesQuery,
  useGetDepartmentsQuery,
} from '@/features/company/services/company-api';
import {
  useBulkGeneratePayrollMutation,
  useGenerateDraftPayslipMutation,
} from '../services/payroll-api';

export interface GeneratePayrollSheetProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const MONTHS = [
  { num: 1, label: 'Jan' },
  { num: 2, label: 'Feb' },
  { num: 3, label: 'Mar' },
  { num: 4, label: 'Apr' },
  { num: 5, label: 'May' },
  { num: 6, label: 'Jun' },
  { num: 7, label: 'Jul' },
  { num: 8, label: 'Aug' },
  { num: 9, label: 'Sep' },
  { num: 10, label: 'Oct' },
  { num: 11, label: 'Nov' },
  { num: 12, label: 'Dec' },
];

export function GeneratePayrollSheet({
  visible,
  onClose,
  onSuccess,
}: GeneratePayrollSheetProps) {
  const { tokens } = useTheme();
  const now = new Date();

  const [mode, setMode] = useState<'bulk' | 'single'>('bulk');
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(null);
  const [selectedDeptId, setSelectedDeptId] = useState<number | undefined>(undefined);

  const { data: employees = [] } = useGetEmployeesQuery(undefined, { skip: !visible });
  const { data: departments = [] } = useGetDepartmentsQuery(undefined, { skip: !visible });

  const [bulkGenerate, { isLoading: isBulkLoading }] = useBulkGeneratePayrollMutation();
  const [singleGenerate, { isLoading: isSingleLoading }] = useGenerateDraftPayslipMutation();

  const handleRun = async () => {
    try {
      if (mode === 'bulk') {
        const res = await bulkGenerate({
          month: selectedMonth,
          year: selectedYear,
          department_id: selectedDeptId,
          overwrite_drafts: false,
        }).unwrap();

        Alert.alert(
          'Bulk Payroll Complete',
          `Created ${res.created} draft payslips (${res.skipped_existing} existing skipped, ${res.skipped_finalized} finalized protected).`
        );
      } else {
        if (!selectedEmpId) {
          Alert.alert('Select Staff', 'Choose an employee to generate a draft payslip.');
          return;
        }
        await singleGenerate({
          employee_id: selectedEmpId,
          month: selectedMonth,
          year: selectedYear,
        }).unwrap();
        Alert.alert('Draft Generated', 'Single employee payslip draft has been computed.');
      }

      onClose();
      onSuccess?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Payroll Run Failed', error.data?.detail || 'Unable to generate payslips.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Run Payroll Cycle"
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title={mode === 'bulk' ? 'Generate Bulk' : 'Create Draft'}
            icon="layers"
            variant="primary"
            onPress={handleRun}
            isLoading={isBulkLoading || isSingleLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <SegmentedControl<'bulk' | 'single'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'bulk', label: 'Run Bulk Payroll' },
            { value: 'single', label: 'Single Draft' },
          ]}
        />

        {/* Interactive Payroll Period Selector */}
        <Stack gap="xs">
          <Row justify="space-between" align="center">
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              PAYROLL PERIOD
            </ThemedText>
            <Row align="center" gap="xs">
              <Pressable
                onPress={() => setSelectedYear((y) => y - 1)}
                style={[styles.yearArrow, { borderColor: tokens.colors.border }]}
              >
                <Icon name="arrow_back" size={13} color={tokens.colors.text} />
              </Pressable>
              <ThemedText variant="body" style={{ fontWeight: '700', minWidth: 46, textAlign: 'center' }}>
                {selectedYear}
              </ThemedText>
              <Pressable
                onPress={() => setSelectedYear((y) => Math.min(now.getFullYear() + 1, y + 1))}
                style={[styles.yearArrow, { borderColor: tokens.colors.border }]}
              >
                <Icon name="arrow_forward" size={13} color={tokens.colors.text} />
              </Pressable>
            </Row>
          </Row>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {MONTHS.map((m) => (
              <Chip
                key={m.num}
                label={m.label}
                selected={selectedMonth === m.num}
                onPress={() => setSelectedMonth(m.num)}
              />
            ))}
          </ScrollView>
        </Stack>

        {mode === 'bulk' ? (
          <Stack gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              DEPARTMENT SCOPE (OPTIONAL)
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Chip
                label="All Departments"
                selected={!selectedDeptId}
                onPress={() => setSelectedDeptId(undefined)}
              />
              {departments.map((d) => (
                <Chip
                  key={d.id}
                  label={d.name}
                  selected={selectedDeptId === d.id}
                  onPress={() => setSelectedDeptId(d.id)}
                />
              ))}
            </ScrollView>
          </Stack>
        ) : (
          <Stack gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              SELECT EMPLOYEE
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {employees
                .filter((e) => e.role !== 'super_admin')
                .slice(0, 30)
                .map((emp) => (
                  <Chip
                    key={emp.id}
                    label={emp.name}
                    selected={selectedEmpId === emp.id}
                    onPress={() => setSelectedEmpId(emp.id)}
                  />
                ))}
            </ScrollView>
          </Stack>
        )}
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  yearArrow: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
