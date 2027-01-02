import React from 'react';
import {
  View,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import type { LeaveBalance, WfhRequest } from '../types';

export interface ExecutiveBalanceHeroProps {
  balances: LeaveBalance[];
  totalRemainingDays: number;
  totalUsedDays: number;
  myPendingCount: number;
  personalWfhRequests: WfhRequest[];
  onViewAllBalances: () => void;
  onApplyLeave: () => void;
  onRequestWfh: () => void;
  onOpenCalendar: () => void;
}

export function ExecutiveBalanceHero({
  balances,
  totalRemainingDays,
  totalUsedDays,
  myPendingCount,
  personalWfhRequests,
  onViewAllBalances,
  onApplyLeave,
  onRequestWfh,
  onOpenCalendar,
}: ExecutiveBalanceHeroProps) {
  const { tokens } = useTheme();

  const totalAllocated = balances.reduce(
    (sum, b) => sum + (b.total_allocated ?? b.totalAllocated ?? 0),
    0
  );

  const totalCapacity = totalAllocated > 0 ? totalAllocated : totalRemainingDays + totalUsedDays;
  const utilizationPct =
    totalCapacity > 0
      ? Math.min(100, Math.round((totalUsedDays / totalCapacity) * 100))
      : 0;

  // WFH metrics this month
  const now = new Date();
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const wfhThisMonth = personalWfhRequests.filter((w) => {
    const s = w.start_date ?? w.startDate ?? '';
    return s.startsWith(currentMonthStr) && w.status === 'approved';
  }).length;

  return (
    <Stack gap="sm">
      {/* Executive Hero Card */}
      <Card
        variant="elevated"
        padding="md"
        style={[
          styles.heroCard,
          {
            backgroundColor: tokens.colors.card,
            borderColor: tokens.colors.border,
          },
        ]}
      >
        <Stack gap="md">
          {/* Card Header: Title & View All Balances Link */}
          <Row justify="space-between" align="center">
            <Row align="center" gap="xs">
              <View
                style={[
                  styles.headerIconCircle,
                  {
                    backgroundColor: tokens.colors.primaryLight,
                    borderColor: tokens.colors.primaryBorder,
                  },
                ]}
              >
                <Icon name="event_note" size={15} color={tokens.colors.primaryDark} />
              </View>
              <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 14 }}>
                Leave & Time-Off Quota
              </ThemedText>
            </Row>

            <Pressable
              onPress={onViewAllBalances}
              accessibilityRole="button"
              accessibilityLabel="View annual leave balance breakdown"
              hitSlop={8}
              style={({ pressed }) => [
                styles.detailsLink,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <ThemedText
                variant="caption"
                style={{ color: tokens.colors.primary, fontWeight: '700', fontSize: 12 }}
              >
                Ledger ({balances.length})
              </ThemedText>
              <Icon name="chevron_right" size={14} color={tokens.colors.primary} />
            </Pressable>
          </Row>

          {/* Primary Balance Metrics Row */}
          <Row justify="space-between" align="flex-end" style={styles.metricsRow}>
            {/* Big Hero Number: Available Days */}
            <Stack gap="none" style={{ flex: 1.2 }}>
              <ThemedText
                variant="caption"
                style={{
                  color: tokens.colors.textMuted,
                  fontSize: 11,
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                Available Balance
              </ThemedText>
              <Row align="flex-end" gap="xs">
                <ThemedText
                  variant="header"
                  style={[styles.heroBigNumber, { color: tokens.colors.primaryDark }]}
                >
                  {totalRemainingDays}
                </ThemedText>
                <ThemedText
                  variant="body"
                  style={{ color: tokens.colors.textMuted, fontWeight: '600', fontSize: 14 }}
                >
                  days
                </ThemedText>
              </Row>
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                of {totalCapacity} total allotted this year
              </ThemedText>
            </Stack>

            {/* Right Mini Metrics Badges */}
            <Stack gap="xs" style={{ alignItems: 'flex-end', flex: 1 }}>
              <View
                style={[
                  styles.metricPill,
                  {
                    backgroundColor: tokens.colors.surfaceSubtle,
                    borderColor: tokens.colors.borderLight,
                  },
                ]}
              >
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                  Consumed: <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>{totalUsedDays}d</ThemedText>
                </ThemedText>
              </View>

              {myPendingCount > 0 ? (
                <View
                  style={[
                    styles.metricPill,
                    {
                      backgroundColor: tokens.colors.warningLight,
                      borderColor: tokens.colors.warningBorder,
                    },
                  ]}
                >
                  <ThemedText variant="caption" style={{ color: tokens.colors.warningDark, fontSize: 11, fontWeight: '700' }}>
                    ⏳ {myPendingCount} Pending Review
                  </ThemedText>
                </View>
              ) : null}

              <View
                style={[
                  styles.metricPill,
                  {
                    backgroundColor: tokens.colors.infoLight,
                    borderColor: tokens.colors.infoBorder,
                  },
                ]}
              >
                <ThemedText variant="caption" style={{ color: tokens.colors.infoDark, fontSize: 11 }}>
                  WFH: <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.infoDark }}>{wfhThisMonth}d</ThemedText> this month
                </ThemedText>
              </View>
            </Stack>
          </Row>

          {/* Quota Utilization Progress Meter */}
          <Stack gap="xs">
            <Row justify="space-between" align="center">
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 10, fontWeight: '600' }}>
                ANNUAL UTILIZATION
              </ThemedText>
              <ThemedText variant="caption" style={{ color: tokens.colors.primaryDark, fontSize: 10, fontWeight: '700' }}>
                {utilizationPct}% Consumed
              </ThemedText>
            </Row>

            <View style={[styles.progressTrack, { backgroundColor: tokens.colors.surface }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${utilizationPct}%`,
                    backgroundColor:
                      utilizationPct > 80
                        ? tokens.colors.warning
                        : tokens.colors.primary,
                  },
                ]}
              />
            </View>
          </Stack>

          {/* Category Balances Carousel */}
          {balances.length > 0 ? (
            <Stack gap="xs" style={{ marginTop: 2 }}>
              <ThemedText
                variant="caption"
                style={{
                  color: tokens.colors.textMuted,
                  fontSize: 10,
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                }}
              >
                CATEGORY BREAKDOWN
              </ThemedText>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryScroll}
              >
                {balances.map((b) => {
                  const code = b.leave_type_code ?? b.leaveTypeCode ?? 'LV';
                  const name = b.leave_type_name ?? b.leaveTypeName ?? 'Leave';
                  const rem = b.remaining_days ?? b.remainingDays ?? 0;
                  const alloc = b.total_allocated ?? b.totalAllocated ?? 0;

                  return (
                    <Pressable
                      key={`cat-balance-${b.id || code}`}
                      onPress={onViewAllBalances}
                      style={({ pressed }) => [
                        styles.categoryCard,
                        {
                          backgroundColor: tokens.colors.surfaceSubtle,
                          borderColor: tokens.colors.borderLight,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Row justify="space-between" align="center">
                        <ThemedText
                          variant="caption"
                          style={{
                            fontWeight: '800',
                            fontSize: 11,
                            color: tokens.colors.primaryDark,
                          }}
                        >
                          {code}
                        </ThemedText>
                        <Badge
                          label={`${rem}d`}
                          variant={rem > 0 ? 'success' : 'default'}
                        />
                      </Row>

                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: tokens.colors.text,
                          marginTop: 4,
                        }}
                      >
                        {name}
                      </ThemedText>

                      <ThemedText
                        variant="caption"
                        style={{
                          fontSize: 10,
                          color: tokens.colors.textMuted,
                          marginTop: 1,
                        }}
                      >
                        {alloc > 0 ? `${alloc - rem}/${alloc} used` : 'Quota-free'}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Stack>
          ) : null}
        </Stack>
      </Card>

      {/* Primary Action Dock: Apply Leave & Request WFH + Calendar Button */}
      <Row gap="xs" style={styles.actionDock}>
        <Button
          title="Apply Leave"
          icon="add"
          variant="primary"
          size="md"
          onPress={onApplyLeave}
          style={{ flex: 1.2 }}
        />

        <Button
          title="Request WFH"
          icon="home"
          variant="secondary"
          size="md"
          onPress={onRequestWfh}
          style={{ flex: 1.1 }}
        />

        <Pressable
          onPress={onOpenCalendar}
          accessibilityRole="button"
          accessibilityLabel="Open Time-off and WFH calendar"
          style={({ pressed }) => [
            styles.calendarIconButton,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.border,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <Icon name="calendar_today" size={18} color={tokens.colors.primaryDark} />
        </Pressable>
      </Row>
    </Stack>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  headerIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  metricsRow: {
    marginTop: 2,
  },
  heroBigNumber: {
    fontSize: 34,
    fontWeight: '900',
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
  },
  metricPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  categoryScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  categoryCard: {
    minWidth: 105,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  actionDock: {
    marginTop: 4,
  },
  calendarIconButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

