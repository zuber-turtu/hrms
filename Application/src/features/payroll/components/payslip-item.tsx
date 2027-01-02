import React from 'react';
import { Pressable } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { formatCurrency } from '@/lib';
import { useTheme } from '@/theme';
import type { Payslip } from '../types';

export interface PayslipItemProps {
  payslip: Payslip;
  onPress?: (payslip: Payslip) => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function PayslipItem({ payslip, onPress }: PayslipItemProps) {
  const { tokens } = useTheme();
  const badgeVariants: Record<string, 'warning' | 'info' | 'success' | 'default'> = {
    draft: 'warning',
    finalized: 'info',
    paid: 'success',
  };

  const status = (payslip.status || 'draft').toLowerCase();
  const monthLabel = `${MONTH_NAMES[payslip.month - 1] ?? payslip.month} ${payslip.year}`;
  const daysWorked = payslip.days_worked ?? payslip.daysWorked ?? 0;
  const netSalary = payslip.net_salary ?? payslip.netSalary ?? 0;

  return (
    <Pressable
      onPress={() => onPress?.(payslip)}
      disabled={!onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <Card variant="elevated" padding="md">
        <Stack gap="xs">
          <Row justify="space-between" align="center" gap="sm">
            <Stack gap="none" style={{ flex: 1 }}>
              <ThemedText variant="header" style={{ fontSize: 16 }}>
                {monthLabel}
              </ThemedText>
              {payslip.employee_name ? (
                <ThemedText variant="caption" numberOfLines={1}>
                  {payslip.employee_name}
                  {payslip.department_name ? ` • ${payslip.department_name}` : ''}
                </ThemedText>
              ) : null}
            </Stack>
            <Badge label={status} variant={badgeVariants[status] ?? 'default'} showDot />
          </Row>

          <Row justify="space-between" align="center" style={{ marginTop: 2 }}>
            <ThemedText variant="muted" style={{ fontSize: 13 }}>
              Paid Days: {daysWorked}
            </ThemedText>
            <ThemedText
              variant="header"
              style={{
                fontSize: 18,
                color: tokens.colors.primaryDark,
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatCurrency(netSalary)}
            </ThemedText>
          </Row>

          <ThemedText
            variant="caption"
            style={{ color: tokens.colors.primary, fontWeight: '700', marginTop: 2 }}
          >
            Tap for itemized breakdown & PDF →
          </ThemedText>
        </Stack>
      </Card>
    </Pressable>
  );
}
