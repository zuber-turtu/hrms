import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { formatCurrency } from '@/lib';
import { useTheme } from '@/theme';
import type { Payslip } from '../types';

export interface PayrollHeroCardProps {
  latestPayslip: Payslip;
  onViewDetails: (payslip: Payslip) => void;
}

const MONTH_NAMES = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function PayrollHeroCard({ latestPayslip, onViewDetails }: PayrollHeroCardProps) {
  const { tokens } = useTheme();
  const monthName = MONTH_NAMES[latestPayslip.month] || `Month ${latestPayslip.month}`;
  const status = (latestPayslip.status || 'finalized').toLowerCase();

  return (
    <Card variant="elevated" padding="none" style={styles.card}>
      <View style={[styles.heroTop, { backgroundColor: tokens.colors.primaryDark }]}>
        <Row justify="space-between" align="center">
          <View>
            <ThemedText
              variant="caption"
              style={[styles.subtitle, { color: tokens.colors.onDarkSubtle }]}
            >
              LATEST PAY STATEMENT
            </ThemedText>
            <ThemedText
              variant="header"
              style={[styles.title, { color: tokens.colors.onDark }]}
            >
              {monthName} {latestPayslip.year}
            </ThemedText>
          </View>
          <Badge
            label={status === 'paid' ? 'Paid' : status === 'draft' ? 'Draft' : 'Finalized'}
            variant={status === 'draft' ? 'warning' : 'success'}
            showDot
            style={{
              backgroundColor: tokens.colors.onDarkBadgeSuccessBg,
              borderColor: tokens.colors.onDarkBadgeSuccessBorder,
            }}
          />
        </Row>

        <View
          style={[
            styles.amountBox,
            {
              backgroundColor: tokens.colors.onDarkSurface,
              borderColor: tokens.colors.onDarkBorder,
            },
          ]}
        >
          <ThemedText
            variant="caption"
            style={[styles.amountLabel, { color: tokens.colors.onDarkMuted }]}
          >
            Net Take-Home Salary
          </ThemedText>
          <ThemedText
            variant="title"
            style={[styles.amountValue, { color: tokens.colors.onDarkAccent }]}
          >
            {formatCurrency(latestPayslip.net_salary ?? latestPayslip.netSalary ?? 0)}
          </ThemedText>
        </View>
      </View>

      <View style={styles.cardBody}>
        <Stack gap="md">
          <Row justify="space-between" style={styles.pillsRow}>
            <View style={[styles.pill, { backgroundColor: tokens.colors.surfaceSubtle, borderColor: tokens.colors.borderLight }]}>
              <ThemedText variant="caption" style={styles.pillLabel}>
                Payable Days
              </ThemedText>
              <ThemedText variant="body" style={styles.pillValue}>
                {latestPayslip.payable_days ?? latestPayslip.payableDays ?? 0}
              </ThemedText>
            </View>
            <View style={[styles.pill, { backgroundColor: tokens.colors.surfaceSubtle, borderColor: tokens.colors.borderLight }]}>
              <ThemedText variant="caption" style={styles.pillLabel}>
                Paid Days
              </ThemedText>
              <ThemedText variant="body" style={styles.pillValue}>
                {latestPayslip.days_worked ?? latestPayslip.daysWorked ?? 0}
              </ThemedText>
            </View>
          </Row>

          <Button
            title="View Itemized Breakdown & PDF"
            variant="primary"
            size="md"
            onPress={() => onViewDetails(latestPayslip)}
          />
        </Stack>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    overflow: 'hidden',
  },
  heroTop: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
    gap: 14,
  },
  subtitle: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  title: {
    fontWeight: '800',
    fontSize: 20,
  },
  amountBox: {
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderWidth: 1,
  },
  amountLabel: {
    fontSize: 11,
    marginBottom: 4,
  },
  amountValue: {
    fontSize: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  cardBody: {
    padding: 16,
  },
  pillsRow: {
    gap: 8,
  },
  pill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  pillLabel: {
    fontSize: 10,
    marginBottom: 2,
  },
  pillValue: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
