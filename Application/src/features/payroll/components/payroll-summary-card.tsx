import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { formatCurrency } from '@/lib';
import { useTheme } from '@/theme';
import type { PayrollSummary } from '../types';

export interface PayrollSummaryCardProps {
  summary?: PayrollSummary;
}

export function PayrollSummaryCard({ summary }: PayrollSummaryCardProps) {
  const { tokens } = useTheme();
  if (!summary) return null;

  return (
    <Card
      variant="elevated"
      padding="md"
      style={{ borderColor: tokens.colors.primaryBorder, backgroundColor: tokens.colors.card }}
    >
      <Stack gap="sm">
        <Row justify="space-between" align="center">
          <Row align="center" gap="xs">
            <Icon name="payments" size={16} color={tokens.colors.primary} />
            <ThemedText variant="caption" style={[styles.eyebrow, { color: tokens.colors.primaryMid }]}>
              PAYROLL OVERVIEW
            </ThemedText>
          </Row>
          <Badge label={`${summary.total_records} Slips`} variant="info" showDot />
        </Row>

        <View
          style={[
            styles.totalBox,
            { backgroundColor: tokens.colors.primaryLight, borderColor: tokens.colors.primaryBorder },
          ]}
        >
          <ThemedText variant="caption" style={{ color: tokens.colors.primaryMid, fontWeight: '600' }}>
            Total Net Payroll Volume
          </ThemedText>
          <ThemedText
            variant="title"
            style={[styles.totalNum, { color: tokens.colors.primaryDark }]}
          >
            {formatCurrency(summary.total_net)}
          </ThemedText>
        </View>

        <Row gap="xs">
          <View style={[styles.kpiTile, { backgroundColor: tokens.colors.successLight }]}>
            <ThemedText variant="caption" style={{ color: tokens.colors.successDark, fontWeight: '600' }}>
              Finalized / Paid
            </ThemedText>
            <ThemedText variant="header" style={[styles.kpiVal, { color: tokens.colors.successDark }]}>
              {summary.finalized_count}
            </ThemedText>
          </View>

          <View style={[styles.kpiTile, { backgroundColor: tokens.colors.warningLight }]}>
            <ThemedText variant="caption" style={{ color: tokens.colors.warningDark, fontWeight: '600' }}>
              Draft Review
            </ThemedText>
            <ThemedText variant="header" style={[styles.kpiVal, { color: tokens.colors.warningDark }]}>
              {summary.draft_count}
            </ThemedText>
          </View>
        </Row>
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  totalBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  totalNum: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  kpiTile: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  kpiVal: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
