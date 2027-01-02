import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshControl, View, Pressable, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import { useSelector } from 'react-redux';
import { Screen, Stack, Card, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import {
  Skeleton,
  EmptyState,
  ErrorState,
  SegmentedControl,
  Badge,
  TextInput,
  DatePickerModal,
} from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import {
  selectAuthUser,
  selectIsAdmin,
  selectIsManagerOrAdmin,
  selectIsSuperAdmin,
  selectRoleRank,
  getRoleRank,
} from '@/features/auth/store/selectors';
import { CheckInCard } from '../components/check-in-card';
import { AttendanceLogItem } from '../components/attendance-log-item';
import { OverrideAttendanceSheet } from '../components/override-attendance-sheet';
import { AttendanceCalendarModal } from '../components/attendance-calendar-modal';
import { AttendanceDetailModal } from '../components/attendance-detail-modal';
import { MonthNavigator } from '../components/month-navigator';
import { useAttendance } from '../hooks/use-attendance';
import type { AttendanceLog } from '../types';

export function AttendanceScreen() {
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isAdmin = useSelector(selectIsAdmin);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const myRank = useSelector(selectRoleRank);

  const [statusFilter, setStatusFilter] = useState<'all' | 'missed' | 'overridden'>('all');
  const [selectedOverrideLog, setSelectedOverrideLog] = useState<AttendanceLog | null>(null);
  const [selectedDetailLog, setSelectedDetailLog] = useState<AttendanceLog | null>(null);
  const [calendarTarget, setCalendarTarget] = useState<{ employeeId: number; employeeName?: string } | null>(null);

  const [rawViewScope, setViewScope] = useState<'my' | 'team'>(isAdmin ? 'team' : 'my');
  const viewScope: 'my' | 'team' = isAdmin ? 'team' : rawViewScope;

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);

  const [page, setPage] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState<boolean>(false);
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);
  const flatListRef = useRef<FlatList<AttendanceLog>>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const {
    status,
    logs,
    totalCount,
    hasNext,
    liveTimeStr,
    isLogsLoading,
    isLogsFetching,
    isLogsError,
    isLocating,
    isPunching,
    isWfhAssigned,
    isGeofenceExempt,
    isExemptFromGps,
    weekOffDays,
    punchError,
    handlePunch,
    handleRefresh,
  } = useAttendance(statusFilter, {
    month: selectedMonth,
    year: selectedYear,
    date: viewScope === 'team' ? selectedDateFilter || undefined : undefined,
    q: viewScope === 'team' ? debouncedSearch.trim() || undefined : undefined,
    employeeId: viewScope === 'my' ? authUser?.id : undefined,
    page,
    limit: 20,
  });

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    setPage(1);
    await handleRefresh();
    setRefreshing(false);
  };

  const hasMore = hasNext;

  const handleLoadMore = useCallback(() => {
    if (hasMore && !isLogsFetching && !isLogsLoading) {
      setPage((prev) => prev + 1);
    }
  }, [hasMore, isLogsFetching, isLogsLoading]);

  const canOverrideRecord = (log: AttendanceLog): boolean => {
    if (!isManager) return false;
    if (log.employee_id && authUser?.id && log.employee_id === authUser.id) return false;
    // Lower roles (manager, hr, hr_admin) cannot re-override an already-overridden record
    if (log.is_overridden && !isAdmin) return false;
    if (isSuperAdmin) return true;
    const targetRank = getRoleRank(log.employee_role);
    return myRank > targetRank;
  };

  const renderHeader = () => (
    <Stack gap="md" style={{ marginBottom: tokens.spacing.md }}>
      <Row justify="space-between" align="center" gap="sm">
        <ThemedText variant="title" style={{ flex: 1, includeFontPadding: false }}>
          Attendance
        </ThemedText>

        {isManager ? (
          <View style={{ flexShrink: 0, justifyContent: 'center' }}>
            <Badge
              label={viewScope === 'team' ? 'Team Mode' : 'Personal Mode'}
              variant={viewScope === 'team' ? 'info' : 'default'}
              showDot
            />
          </View>
        ) : null}
      </Row>

      {/* Mode Switcher for Managers & HR (Admin / Super Admin are Team Oversight only) */}
      {isManager && !isAdmin ? (
        <SegmentedControl<'my' | 'team'>
          value={viewScope}
          onChange={(val) => {
            setViewScope(val);
            setSelectedDateFilter(null);
            setPage(1);
          }}
          options={[
            { value: 'my', label: 'My Attendance' },
            { value: 'team', label: 'Team Oversight' },
          ]}
        />
      ) : null}

      {/* Personal Punch Card (Only shown in Personal Mode for non-admin roles) */}
      {!isAdmin && viewScope === 'my' ? (
        <CheckInCard
          status={status}
          liveTimeStr={liveTimeStr}
          isPunching={isPunching}
          isLocating={isLocating}
          isWfhAssigned={isWfhAssigned}
          isGeofenceExempt={isGeofenceExempt}
          isExemptFromGps={isExemptFromGps}
          punchError={punchError}
          onPunch={() => handlePunch()}
        />
      ) : null}

      {/* Month & Year Pay-Cycle Navigator */}
      <MonthNavigator
        year={selectedYear}
        month={selectedMonth}
        onChange={(newYear, newMonth) => {
          const curNow = new Date();
          const curY = curNow.getFullYear();
          const curM = curNow.getMonth() + 1;
          if (newYear > curY || (newYear === curY && newMonth > curM)) {
            return;
          }
          setSelectedYear(newYear);
          setSelectedMonth(newMonth);
          setSelectedDateFilter(null);
          setPage(1);
        }}
      />

      {/* Manager Search Bar & Specific Date Filter (Only shown in Team Oversight mode) */}
      {isManager && viewScope === 'team' ? (
        <Stack gap="xs">
          <Row gap="xs" align="center">
            <View style={{ flex: 1 }}>
              <TextInput
                placeholder="Search employee by name or ID..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                leftIcon="search"
                clearable
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
              />
            </View>

            <Pressable
              onPress={() => setIsDatePickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Filter by specific date"
              style={({ pressed }) => [
                styles.dateFilterBtn,
                selectedDateFilter
                  ? {
                      backgroundColor: tokens.colors.primary,
                      borderColor: tokens.colors.primary,
                    }
                  : {
                      backgroundColor: tokens.colors.card,
                      borderColor: tokens.colors.border,
                    },
                { opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <Row align="center" gap="xs">
                <Icon
                  name="event_note"
                  size={16}
                  color={selectedDateFilter ? '#FFFFFF' : tokens.colors.primaryDark}
                />
                <ThemedText
                  variant="caption"
                  style={{
                    fontWeight: '700',
                    fontSize: 12,
                    color: selectedDateFilter ? '#FFFFFF' : tokens.colors.text,
                  }}
                >
                  Date
                </ThemedText>
              </Row>
            </Pressable>
          </Row>

          {selectedDateFilter ? (
            <Row justify="space-between" align="center" style={[styles.activeDateBar, { backgroundColor: tokens.colors.primaryLight, borderColor: tokens.colors.primaryBorder }]}>
              <Row align="center" gap="xs">
                <Icon name="calendar_today" size={13} color={tokens.colors.primaryDark} />
                <ThemedText variant="caption" style={{ color: tokens.colors.primaryDark, fontWeight: '700' }}>
                  Date Filter: {formatDate(selectedDateFilter)}
                </ThemedText>
              </Row>
              <Pressable
                onPress={() => {
                  setSelectedDateFilter(null);
                  setPage(1);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear date filter"
              >
                <Icon name="close" size={16} color={tokens.colors.primaryDark} />
              </Pressable>
            </Row>
          ) : null}
        </Stack>
      ) : null}

      <Stack gap="sm">
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="header" style={{ fontSize: 18, flex: 1 }}>
            {isManager && viewScope === 'team' ? 'Team Workforce Ledger' : 'My Punch History'}
          </ThemedText>

          <Row align="center" gap="xs">
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: tokens.colors.primaryLight,
                  borderColor: tokens.colors.primaryBorder,
                },
              ]}
            >
              <ThemedText
                variant="caption"
                style={{ color: tokens.colors.primaryDark, fontWeight: '700', fontSize: 12 }}
              >
                {totalCount} {totalCount === 1 ? 'Record' : 'Records'}
              </ThemedText>
            </View>

            {viewScope === 'my' && !isAdmin ? (
              <Pressable
                onPress={() => {
                  if (authUser?.id) {
                    setCalendarTarget({
                      employeeId: authUser.id,
                      employeeName: authUser.name,
                    });
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="View my attendance calendar"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.historyCalendarBtn,
                  {
                    backgroundColor: tokens.colors.surfaceSubtle,
                    borderColor: tokens.colors.border,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Icon name="calendar_today" size={16} color={tokens.colors.primaryDark} />
              </Pressable>
            ) : null}
          </Row>
        </Row>

        <SegmentedControl<'all' | 'missed' | 'overridden'>
          value={statusFilter}
          onChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'All Logs' },
            { value: 'missed', label: 'Missed Out' },
            { value: 'overridden', label: 'Adjusted' },
          ]}
        />
      </Stack>
    </Stack>
  );

  return (
    <Screen scrollable={false}>
      <FlatList<AttendanceLog>
        ref={flatListRef}
        data={logs}
        keyExtractor={(item) => `${item.id}-${item.date}`}
        onScroll={(e) => {
          const offsetY = e.nativeEvent.contentOffset.y;
          if (offsetY > 320 && !showScrollTop) {
            setShowScrollTop(true);
          } else if (offsetY <= 320 && showScrollTop) {
            setShowScrollTop(false);
          }
        }}
        scrollEventThrottle={100}
        renderItem={({ item }) => (
          <AttendanceLogItem
            log={item}
            showEmployee={true}
            canOverride={viewScope === 'team' && canOverrideRecord(item)}
            onOverridePress={(l) => setSelectedOverrideLog(l)}
            onEmployeePress={
              viewScope === 'team' && item.employee_id
                ? (l) =>
                    setCalendarTarget({
                      employeeId: l.employee_id!,
                      employeeName: l.employee_name,
                    })
                : undefined
            }
            onDetailPress={(l) => setSelectedDetailLog(l)}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
        ListHeaderComponent={renderHeader()}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          isLogsError ? (
            <ErrorState title="Could not load attendance logs" onRetry={handleRefresh} />
          ) : isLogsLoading && logs.length === 0 ? (
            <Stack gap="sm">
              <Skeleton height={88} borderRadius={16} />
              <Skeleton height={88} borderRadius={16} />
              <Skeleton height={88} borderRadius={16} />
            </Stack>
          ) : (
            <EmptyState
              title={statusFilter === 'all' ? 'No Attendance Logs' : `No ${statusFilter} records`}
              description={
                statusFilter === 'all'
                  ? 'Daily punch records and verified shift sessions will appear here.'
                  : 'Switch back to All Logs to inspect complete attendance history.'
              }
              actionTitle={statusFilter !== 'all' ? 'View All Logs' : undefined}
              onAction={
                statusFilter !== 'all'
                  ? () => {
                    setStatusFilter('all');
                    setPage(1);
                  }
                  : undefined
              }
            />
          )
        }
        ListFooterComponent={
          isLogsFetching && logs.length > 0 ? (
            <Row justify="center" align="center" gap="xs" style={{ paddingVertical: tokens.spacing.md }}>
              <ActivityIndicator size="small" color={tokens.colors.primary} />
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                Loading more records...
              </ThemedText>
            </Row>
          ) : (
            <View style={{ height: tokens.spacing.xl }} />
          )
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.3}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: tokens.spacing.xxl }}
        showsVerticalScrollIndicator={false}
      />

      <OverrideAttendanceSheet
        visible={Boolean(selectedOverrideLog)}
        log={selectedOverrideLog}
        onClose={() => setSelectedOverrideLog(null)}
        onSuccess={handleRefresh}
      />

      <AttendanceCalendarModal
        visible={Boolean(calendarTarget)}
        onClose={() => setCalendarTarget(null)}
        employeeId={calendarTarget?.employeeId}
        employeeName={calendarTarget?.employeeName}
        initialYear={selectedYear}
        initialMonth={selectedMonth}
        weekOffDays={weekOffDays}
      />

      <AttendanceDetailModal
        visible={Boolean(selectedDetailLog)}
        log={selectedDetailLog}
        onClose={() => setSelectedDetailLog(null)}
      />

      <DatePickerModal
        visible={isDatePickerOpen}
        title="Filter Team Attendance by Date"
        value={selectedDateFilter || getLocalIsoDate()}
        onSelect={(dateStr) => {
          const [yStr, mStr] = dateStr.split('-');
          const parsedY = parseInt(yStr, 10);
          const parsedM = parseInt(mStr, 10);
          if (!Number.isNaN(parsedY) && !Number.isNaN(parsedM)) {
            setSelectedYear(parsedY);
            setSelectedMonth(parsedM);
          }
          setSelectedDateFilter(dateStr);
          setPage(1);
          setIsDatePickerOpen(false);
        }}
        onClose={() => setIsDatePickerOpen(false)}
      />

      {showScrollTop ? (
        <Pressable
          onPress={() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true })}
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
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  historyCalendarBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateFilterBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDateBar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  scrollTopBtn: {
    position: 'absolute',
    right: 16,
    bottom: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
  },
});
