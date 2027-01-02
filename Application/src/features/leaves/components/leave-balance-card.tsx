import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { useTheme } from '@/theme';
import type { LeaveBalance } from '../types';

export interface LeaveBalanceCardProps {
  balance: LeaveBalance;
}

export function LeaveBalanceCard({ balance }: LeaveBalanceCardProps) {
  const { tokens } = useTheme();
  const code = balance.leave_type_code ?? balance.leaveTypeCode ?? 'LV';
  const name = balance.leave_type_name ?? balance.leaveTypeName ?? 'Leave';
  const remaining = balance.remaining_days ?? balance.remainingDays ?? 0;
  const allocated = balance.total_allocated ?? balance.totalAllocated ?? 0;
  const used = balance.used_days ?? balance.usedDays ?? 0;
  const pending = balance.pending_days ?? 0;
  const accent = (balance as { color_code?: string }).color_code || tokens.colors.primary;

  const pct = allocated > 0 ? Math.min(100, Math.round((remaining / allocated) * 100)) : 100;

  return (
    <Card
      variant="elevated"
      padding="md"
      style={[
        styles.card,
        { borderTopColor: accent, borderTopWidth: 3 },
      ]}
    >
      <Stack gap="xs">
        <Row justify="space-between" align="center">
          <ThemedText variant="caption" style={[styles.codeText, { color: accent }]}>
            {code}
          </ThemedText>
          <Badge
            label={remaining > 0 ? `${remaining} left` : 'Exhausted'}
            variant={remaining > 0 ? 'success' : 'default'}
          />
        </Row>

        <Row align="flex-end" gap="xs">
          <ThemedText variant="header" style={styles.bigNum}>
            {remaining}
          </ThemedText>
          {allocated > 0 ? (
            <ThemedText variant="caption">/ {allocated} days</ThemedText>
          ) : null}
        </Row>

        <ThemedText variant="body" style={styles.nameText} numberOfLines={1}>
          {name}
        </ThemedText>

        {allocated > 0 ? (
          <View style={[styles.track, { backgroundColor: tokens.colors.surface }]}>
            <View
              style={[
                styles.fill,
                { width: `${pct}%`, backgroundColor: accent },
              ]}
            />
          </View>
        ) : null}

        <ThemedText variant="caption" style={{ fontSize: 10 }}>
          Used: {used} {pending > 0 ? `• Pending: ${pending}` : ''}
        </ThemedText>
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '48.2%',
    flexGrow: 1,
    minWidth: 148,
  },
  codeText: {
    fontWeight: '800',
    letterSpacing: 0.7,
    fontSize: 11,
  },
  bigNum: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  nameText: {
    fontSize: 13,
    fontWeight: '600',
  },
  track: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 2,
  },
  fill: {
    height: '100%',
    borderRadius: 3,
  },
});
