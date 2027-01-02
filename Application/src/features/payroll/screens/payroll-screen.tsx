import React, { useState, useMemo, useEffect, useRef } from 'react';
import { RefreshControl, Pressable, View, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { useSelector } from 'react-redux';
import { Screen, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import {
  Button,
  Badge,
  TextInput,
  Skeleton,
  EmptyState,
  ErrorState,
  SegmentedControl,
  Sheet,
} from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { selectAuthUser, selectIsHrOrAdmin, selectIsSuperAdmin } from '@/features/auth/store/selectors';
import { PayslipItem } from '../components/payslip-item';
import { PayslipDetailSheet } from '../components/payslip-detail-sheet';
import { PayrollHeroCard } from '../components/payroll-hero-card';
import { useGetPayslipsPageQuery, type GetPayslipsPageParams } from '../services/payroll-api';
import type { Payslip } from '../types';

const PAGE_SIZE = 20;
const MONTH_ABBRS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];
const MONTH_LABELS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function PayrollScreen() {
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);

  const [viewScope, setViewScope] = useState<'my' | 'team'>(isSuperAdmin ? 'team' : 'my');
  const effectiveScope: 'my' | 'team' = isSuperAdmin ? 'team' : isHrOrAdmin ? viewScope : 'my';

  const now = new Date();
  const currentYear = now.getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(0);
  const [isYearSheetOpen, setIsYearSheetOpen] = useState(false);
  const [isMonthSheetOpen, setIsMonthSheetOpen] = useState(false);

  const availableYears = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear; y >= currentYear - 4; y--) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'finalized' | 'paid'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedPayslip, setSelectedPayslip] = useState<Payslip | null>(null);
  const [page, setPage] = useState<number>(1);
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [effectiveScope, selectedYear, selectedMonth, statusFilter]);

  const queryParams = useMemo<GetPayslipsPageParams>(() => {
    const p: GetPayslipsPageParams = {
      scope: effectiveScope,
      year: selectedYear,
      page,
      limit: PAGE_SIZE,
    };
    if (effectiveScope === 'team') {
      if (selectedMonth > 0) p.month = selectedMonth;
      if (statusFilter !== 'all') p.status = statusFilter;
      if (debouncedSearch.trim()) p.q = debouncedSearch.trim();
    } else if (authUser?.id) {
      p.employee_id = authUser.id;
    }
    return p;
  }, [selectedYear, selectedMonth, effectiveScope, statusFilter, debouncedSearch, page, authUser?.id]);

  const {
    data: pagedData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetPayslipsPageQuery(queryParams);

  const payslips = pagedData?.items ?? [];
  const totalCount = pagedData?.totalCount ?? payslips.length;
  const hasNext = pagedData?.hasNext ?? false;
  const tabCounts = pagedData?.counts ?? { all: 0, draft: 0, finalized: 0, paid: 0 };

  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshAll = async () => {
    if (page !== 1) {
      setPage(1);
    } else {
      await refetch();
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await handleRefreshAll();
    setRefreshing(false);
  };

  const latestOwnSlip =
    effectiveScope === 'my' && payslips.length > 0 ? payslips[0] : null;

  return (
    <Screen
      scrollable
      scrollViewRef={scrollViewRef}
      onScroll={(e) => {
        const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
        const offsetY = contentOffset.y;
        if (offsetY > 320 && !showScrollTop) {
          setShowScrollTop(true);
        } else if (offsetY <= 320 && showScrollTop) {
          setShowScrollTop(false);
        }
        if (
          offsetY + layoutMeasurement.height >= contentSize.height - 140 &&
          hasNext &&
          !isFetching &&
          !isLoading
        ) {
          setPage((prev) => prev + 1);
        }
      }}
      scrollEventThrottle={100}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      overlay={
        showScrollTop ? (
          <Pressable
            onPress={() => scrollViewRef.current?.scrollTo({ y: 0, animated: true })}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top"
            style={({ pressed }) => [
              styles.scrollTopBtn,
              {
                backgroundColor: tokens.colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon
              name="arrow_back"
              size={20}
              color="#FFFFFF"
              style={{ transform: [{ rotate: '90deg' }] }}
            />
          </Pressable>
        ) : null
      }
    >
      <Stack gap="md">
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="title" style={{ flex: 1 }}>
            Payroll
          </ThemedText>
          {isHrOrAdmin && effectiveScope === 'my' ? (
            <Badge label="Personal Mode" variant="default" showDot />
          ) : null}
        </Row>

        {isHrOrAdmin && !isSuperAdmin ? (
          <SegmentedControl<'my' | 'team'>
            value={viewScope}
            onChange={(val) => {
              setViewScope(val);
              setSearchQuery('');
            }}
            options={[
              { value: 'my', label: 'My Payslips' },
              { value: 'team', label: 'Team Payroll' },
            ]}
          />
        ) : null}

        {latestOwnSlip ? (
          <PayrollHeroCard
            latestPayslip={latestOwnSlip}
            onViewDetails={setSelectedPayslip}
          />
        ) : null}

        {isHrOrAdmin && effectiveScope === 'team' ? (
          <Stack gap="sm">
            <TextInput
              placeholder="Search employee, department, or month (e.g. Dec, 12/2026)..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              leftIcon="search"
              clearable
            />
            <SegmentedControl<'all' | 'draft' | 'finalized' | 'paid'>
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'draft', label: `Draft (${tabCounts.draft})` },
                { value: 'finalized', label: `Final (${tabCounts.finalized})` },
                { value: 'paid', label: `Paid (${tabCounts.paid})` },
              ]}
            />
          </Stack>
        ) : null}

        <Stack gap="sm">
          <Row justify="space-between" align="center" gap="sm">
            <ThemedText variant="header" style={{ fontSize: 18, flex: 1 }}>
              {effectiveScope === 'team'
                ? 'Payslip Register'
                : `Salary Slips (${totalCount})`}
            </ThemedText>
            <Row align="center" gap="xs">
              {effectiveScope === 'team' ? (
                <Pressable
                  onPress={() => setIsMonthSheetOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Select payroll month"
                  android_ripple={{ color: `${tokens.colors.primary}20` }}
                  style={(state) => {
                    const { pressed, hovered } = state as { pressed: boolean; hovered?: boolean };
                    return [
                      styles.yearDropdownBtn,
                      {
                        backgroundColor: pressed
                          ? `${tokens.colors.primary}20`
                          : hovered || isMonthSheetOpen
                            ? `${tokens.colors.primary}12`
                            : tokens.colors.card,
                        borderColor:
                          pressed || hovered || isMonthSheetOpen
                            ? tokens.colors.primary
                            : tokens.colors.border,
                      },
                    ];
                  }}
                >
                  <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>
                    {selectedMonth > 0 ? MONTH_ABBRS[selectedMonth - 1].toUpperCase() : 'All Months'}
                  </ThemedText>
                  <Icon
                    name="chevron_right"
                    size={16}
                    color={tokens.colors.textMuted}
                    style={{ transform: [{ rotate: '90deg' }] }}
                  />
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setIsYearSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Select payroll year"
                android_ripple={{ color: `${tokens.colors.primary}20` }}
                style={(state) => {
                  const { pressed, hovered } = state as { pressed: boolean; hovered?: boolean };
                  return [
                    styles.yearDropdownBtn,
                    {
                      backgroundColor: pressed
                        ? `${tokens.colors.primary}20`
                        : hovered || isYearSheetOpen
                          ? `${tokens.colors.primary}12`
                          : tokens.colors.card,
                      borderColor:
                        pressed || hovered || isYearSheetOpen
                          ? tokens.colors.primary
                          : tokens.colors.border,
                    },
                  ];
                }}
              >
                <Icon name="calendar_today" size={14} color={tokens.colors.primary} />
                <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>
                  {selectedYear}
                </ThemedText>
                <Icon
                  name="chevron_right"
                  size={16}
                  color={tokens.colors.textMuted}
                  style={{ transform: [{ rotate: '90deg' }] }}
                />
              </Pressable>
            </Row>
          </Row>

          {isError ? (
            <ErrorState title="Could not load payslips" onRetry={handleRefreshAll} />
          ) : isLoading && payslips.length === 0 ? (
            <Stack gap="sm">
              <Skeleton height={86} borderRadius={16} />
              <Skeleton height={86} borderRadius={16} />
              <Skeleton height={86} borderRadius={16} />
            </Stack>
          ) : payslips.length === 0 ? (
            <EmptyState
              title={isSuperAdmin ? 'No Payslips in View' : 'No Payslips Found'}
              description={
                effectiveScope === 'team'
                  ? 'No team payslips found for the selected period or filters.'
                  : 'Your finalized monthly salary statements will appear here once released by HR.'
              }
            />
          ) : (
            <>
              {payslips.map((slip) => (
                <PayslipItem
                  key={slip.id}
                  payslip={slip}
                  onPress={setSelectedPayslip}
                />
              ))}
              {isFetching && payslips.length > 0 && hasNext ? (
                <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                  <ActivityIndicator size="small" color={tokens.colors.primary} />
                  <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                    Loading more payslips...
                  </ThemedText>
                </Row>
              ) : hasNext || totalCount > PAGE_SIZE ? (
                <ThemedText
                  variant="caption"
                  style={{
                    textAlign: 'center',
                    color: tokens.colors.textMuted,
                    paddingVertical: 10,
                  }}
                >
                  {hasNext
                    ? `Showing ${payslips.length} of ${totalCount} — Scroll for more`
                    : `Showing all ${totalCount} payslips`}
                </ThemedText>
              ) : null}
            </>
          )}
        </Stack>
      </Stack>

      <PayslipDetailSheet
        visible={Boolean(selectedPayslip)}
        onClose={() => setSelectedPayslip(null)}
        payslip={selectedPayslip}
        onStatusChanged={handleRefreshAll}
      />

      <Sheet
        visible={isYearSheetOpen}
        onClose={() => setIsYearSheetOpen(false)}
        title="Select Payroll Year"
      >
        <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
          <Stack gap="xs">
            {availableYears.map((yr) => {
              const isSelected = selectedYear === yr;
              return (
                <Pressable
                  key={yr}
                  onPress={() => {
                    setSelectedYear(yr);
                    setIsYearSheetOpen(false);
                  }}
                  android_ripple={{ color: `${tokens.colors.primary}20` }}
                  style={(state) => {
                    const { pressed, hovered } = state as { pressed: boolean; hovered?: boolean };
                    return [
                      styles.yearOptionRow,
                      {
                        backgroundColor: pressed
                          ? `${tokens.colors.primary}25`
                          : isSelected || hovered
                            ? `${tokens.colors.primary}14`
                            : tokens.colors.card,
                        borderColor:
                          isSelected || pressed || hovered
                            ? tokens.colors.primary
                            : tokens.colors.border,
                      },
                    ];
                  }}
                >
                  <ThemedText
                    variant="body"
                    style={{
                      fontWeight: isSelected ? '700' : '500',
                      color: isSelected ? tokens.colors.primary : tokens.colors.text,
                    }}
                  >
                    {yr}
                  </ThemedText>
                  {isSelected ? (
                    <Icon name="check_circle" size={20} color={tokens.colors.primary} />
                  ) : null}
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => {
                setSelectedYear(0);
                setIsYearSheetOpen(false);
              }}
              style={({ pressed }) => [
                styles.yearOptionRow,
                {
                  backgroundColor: selectedYear === 0 ? `${tokens.colors.primary}15` : tokens.colors.card,
                  borderColor: selectedYear === 0 ? tokens.colors.primary : tokens.colors.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <ThemedText
                variant="body"
                style={{
                  fontWeight: selectedYear === 0 ? '700' : '500',
                  color: selectedYear === 0 ? tokens.colors.primary : tokens.colors.text,
                }}
              >
                All Years
              </ThemedText>
              {selectedYear === 0 ? (
                <Icon name="check_circle" size={20} color={tokens.colors.primary} />
              ) : null}
            </Pressable>
          </Stack>
        </ScrollView>
      </Sheet>

      <Sheet
        visible={isMonthSheetOpen}
        onClose={() => setIsMonthSheetOpen(false)}
        title="Select Payroll Month"
      >
        <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
          <Stack gap="xs">
            <Pressable
              onPress={() => {
                setSelectedMonth(0);
                setIsMonthSheetOpen(false);
              }}
              android_ripple={{ color: `${tokens.colors.primary}20` }}
              style={(state) => {
                const { pressed, hovered } = state as { pressed: boolean; hovered?: boolean };
                const isSelected = selectedMonth === 0;
                return [
                  styles.yearOptionRow,
                  {
                    backgroundColor: pressed
                      ? `${tokens.colors.primary}25`
                      : isSelected || hovered
                        ? `${tokens.colors.primary}14`
                        : tokens.colors.card,
                    borderColor:
                      isSelected || pressed || hovered
                        ? tokens.colors.primary
                        : tokens.colors.border,
                  },
                ];
              }}
            >
              <ThemedText
                variant="body"
                style={{
                  fontWeight: selectedMonth === 0 ? '700' : '500',
                  color: selectedMonth === 0 ? tokens.colors.primary : tokens.colors.text,
                }}
              >
                All Months
              </ThemedText>
              {selectedMonth === 0 ? (
                <Icon name="check_circle" size={20} color={tokens.colors.primary} />
              ) : null}
            </Pressable>
            <View style={styles.monthGrid}>
              {MONTH_ABBRS.map((abbr, idx) => {
                const mNum = idx + 1;
                const isSelected = selectedMonth === mNum;
                return (
                  <Pressable
                    key={mNum}
                    onPress={() => {
                      setSelectedMonth(mNum);
                      setIsMonthSheetOpen(false);
                    }}
                    android_ripple={{ color: `${tokens.colors.primary}20` }}
                    style={(state) => {
                      const { pressed, hovered } = state as { pressed: boolean; hovered?: boolean };
                      return [
                        styles.monthGridCell,
                        {
                          backgroundColor: pressed
                            ? `${tokens.colors.primary}25`
                            : isSelected || hovered
                              ? `${tokens.colors.primary}14`
                              : tokens.colors.card,
                          borderColor:
                            isSelected || pressed || hovered
                              ? tokens.colors.primary
                              : tokens.colors.border,
                        },
                      ];
                    }}
                  >
                    <ThemedText
                      variant="body"
                      style={{
                        fontWeight: isSelected ? '700' : '600',
                        color: isSelected ? tokens.colors.primary : tokens.colors.text,
                      }}
                    >
                      {abbr.toUpperCase()}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </Stack>
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  yearDropdownBtn: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  yearOptionRow: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  monthGridCell: {
    width: '23%',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollTopBtn: {
    position: 'absolute',
    right: 18,
    bottom: 22,
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
});
