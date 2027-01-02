import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Sheet, Button, EmptyState, Skeleton } from '@/components/ui';
import { useTheme } from '@/theme';
import { LeaveBalanceCard } from './leave-balance-card';
import type { LeaveBalance } from '../types';

export interface LeaveBalancesSheetProps {
  visible: boolean;
  balances: LeaveBalance[];
  isLoading?: boolean;
  onClose: () => void;
  onApplyPress?: () => void;
}

export function LeaveBalancesSheet({
  visible,
  balances,
  isLoading = false,
  onClose,
  onApplyPress,
}: LeaveBalancesSheetProps) {
  const { tokens } = useTheme();

  const totalAllocated = balances.reduce(
    (sum, b) => sum + (b.total_allocated ?? b.totalAllocated ?? 0),
    0
  );
  const totalRemaining = balances.reduce(
    (sum, b) => sum + (b.remaining_days ?? b.remainingDays ?? 0),
    0
  );
  const totalUsed = balances.reduce(
    (sum, b) => sum + (b.used_days ?? b.usedDays ?? 0),
    0
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Annual Leave Balances"
      footer={
        <Row gap="sm">
          <Button
            title="Close"
            variant="outline"
            onPress={onClose}
            style={{ flex: 1 }}
          />
          {onApplyPress ? (
            <Button
              title="Apply for Leave"
              icon="add"
              variant="primary"
              onPress={() => {
                onClose();
                onApplyPress();
              }}
              style={{ flex: 1.4 }}
            />
          ) : null}
        </Row>
      }
    >
      <Stack gap="md">
        {/* Summary Card */}
        <View
          style={[
            styles.summaryCard,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <Row justify="space-between" align="center">
            <View style={{ alignItems: 'center', flex: 1 }}>
              <ThemedText variant="caption" style={styles.summaryLabel}>
                TOTAL ALLOCATED
              </ThemedText>
              <ThemedText variant="header" style={styles.summaryNumber}>
                {totalAllocated}
              </ThemedText>
              <ThemedText variant="caption" style={styles.summarySub}>
                days / year
              </ThemedText>
            </View>

            <View style={[styles.divider, { backgroundColor: tokens.colors.border }]} />

            <View style={{ alignItems: 'center', flex: 1 }}>
              <ThemedText variant="caption" style={[styles.summaryLabel, { color: tokens.colors.successDark }]}>
                AVAILABLE
              </ThemedText>
              <ThemedText variant="header" style={[styles.summaryNumber, { color: tokens.colors.successDark }]}>
                {totalRemaining}
              </ThemedText>
              <ThemedText variant="caption" style={styles.summarySub}>
                days remaining
              </ThemedText>
            </View>

            <View style={[styles.divider, { backgroundColor: tokens.colors.border }]} />

            <View style={{ alignItems: 'center', flex: 1 }}>
              <ThemedText variant="caption" style={styles.summaryLabel}>
                USED
              </ThemedText>
              <ThemedText variant="header" style={styles.summaryNumber}>
                {totalUsed}
              </ThemedText>
              <ThemedText variant="caption" style={styles.summarySub}>
                days consumed
              </ThemedText>
            </View>
          </Row>
        </View>

        {/* Categories Grid */}
        <ThemedText variant="caption" style={{ fontWeight: '700' }}>
          LEAVE CATEGORIES BREAKDOWN
        </ThemedText>

        {isLoading && balances.length === 0 ? (
          <Row gap="sm">
            <Skeleton width="48%" height={110} borderRadius={16} />
            <Skeleton width="48%" height={110} borderRadius={16} />
          </Row>
        ) : balances.length === 0 ? (
          <EmptyState
            title="No Quotas Synced"
            description="Your annual leave balances will appear here once initialized by HR."
          />
        ) : (
          <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
            <Row gap="sm" style={{ flexWrap: 'wrap', paddingBottom: 8 }}>
              {balances.map((balance, index) => (
                <LeaveBalanceCard
                  key={balance.leave_type_id ?? balance.leaveTypeId ?? balance.id ?? index}
                  balance={balance}
                />
              ))}
            </Row>
          </ScrollView>
        )}
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  summaryNumber: {
    fontSize: 22,
    fontWeight: '800',
    marginVertical: 2,
    fontVariant: ['tabular-nums'],
  },
  summarySub: {
    fontSize: 10,
  },
  divider: {
    width: 1,
    height: 36,
  },
});
