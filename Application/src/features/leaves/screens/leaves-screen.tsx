import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { RefreshControl, Pressable, View, ScrollView, Modal, ActivityIndicator, StyleSheet } from 'react-native';
import { useSelector } from 'react-redux';
import { Screen, Stack, Row, Card } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import {
  Button,
  Badge,
  Skeleton,
  EmptyState,
  ErrorState,
  SegmentedControl,
  TextInput,
  DatePickerModal,
  showAppAlert,
} from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import {
  selectAuthUser,
  selectIsManagerOrAdmin,
  selectIsHrOrAdmin,
  selectIsSuperAdmin,
} from '@/features/auth/store/selectors';
import {
  MonthNavigator,
  MONTH_NAMES,
} from '@/features/attendance/components/month-navigator';
import { LeaveBalancesSheet } from '../components/leave-balances-sheet';
import { LeaveApplicationItem } from '../components/leave-application-item';
import { LeaveApprovalCard } from '../components/leave-approval-card';
import { WfhRequestItem } from '../components/wfh-request-item';
import { WfhApprovalCard } from '../components/wfh-approval-card';
import { TeamLeaveHistoryCard } from '../components/team-leave-history-card';
import { ActiveTodayModal } from '../components/active-today-modal';
import { LeaveCalendarModal } from '../components/leave-calendar-modal';
import { LeaveDetailModal } from '../components/leave-detail-modal';
import { ApplyLeaveSheet } from '../components/apply-leave-sheet';
import { WfhRequestSheet } from '../components/wfh-request-sheet';
import { useLeaves } from '../hooks/use-leaves';
import {
  useGetTeamPendingLeavesQuery,
  useGetTeamPendingWfhQuery,
  useGetLeaveStatusCountsQuery,
  useGetLeaveApplicationsQuery,
  useGetWfhRequestsQuery,
  useCancelLeaveApplicationMutation,
  useCancelWfhRequestMutation,
} from '../services/leaves-api';
import { useGetAttendanceStatusQuery } from '@/features/attendance/services/attendance-api';
import type { LeaveApplication, WfhRequest } from '../types';

export function LeavesScreen() {
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const { data: attendanceStatus } = useGetAttendanceStatusQuery(undefined, {
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
  });
  const weekOffDays = attendanceStatus?.week_off_days ?? [5, 6];

  // Dual-mode view scope: 'my' (Personal Mode) vs 'team' (Team Oversight)
  // Super Admin is locked to Team Oversight (matching web portal)
  const [viewScope, setViewScope] = useState<'my' | 'team'>(
    isSuperAdmin ? 'team' : 'my'
  );
  const effectiveScope: 'my' | 'team' = isSuperAdmin ? 'team' : viewScope;

  // Team Oversight sub-filters
  const [teamSubTab, setTeamSubTab] = useState<'approvals' | 'records'>('approvals');
  const [teamStatusFilter, setTeamStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'rejected' | 'lapsed'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'leaves' | 'wfh'>('all');
  const [personalPage, setPersonalPage] = useState<number>(1);
  const [teamLedgerPage, setTeamLedgerPage] = useState<number>(1);
  const [approvalsLimit, setApprovalsLimit] = useState<number>(20);
  const [isActiveTodayOpen, setIsActiveTodayOpen] = useState<boolean>(false);

  // Month & Year Pay-Cycle Navigator for Team Oversight
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);

  // Subordinate Search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Modals state
  const [isBalancesOpen, setIsBalancesOpen] = useState(false);
  const [isWfhOpen, setIsWfhOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [calendarEmployee, setCalendarEmployee] = useState<{ id: number; name?: string } | null>(null);
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState<boolean>(false);
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Personal period & status filter state
  const [periodFilterMode, setPeriodFilterMode] = useState<'month' | 'all'>('month');
  const [personalStatusFilter, setPersonalStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'rejected' | 'lapsed'
  >('all');
  const [isStatusPickerOpen, setIsStatusPickerOpen] = useState<boolean>(false);
  const [statusPickerScope, setStatusPickerScope] = useState<'personal' | 'team'>('personal');

  // Description / Request Full Detail Popup Modal
  const [detailModalItem, setDetailModalItem] = useState<
    { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest } | null
  >(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);

  const handleOpenDetail = useCallback(
    (item: { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest }) => {
      setDetailModalItem(item);
      setIsDetailModalOpen(true);
    },
    []
  );

  // Mutations
  const [cancelLeave] = useCancelLeaveApplicationMutation();
  const [cancelWfh] = useCancelWfhRequestMutation();
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [cancellingWfhId, setCancellingWfhId] = useState<number | null>(null);

  // Personal leaves & balances hook (skipped for Super Admin)
  const {
    balances,
    types,
    applications,
    totalCount: personalLeavesTotalCount,
    hasNext: hasMorePersonalLeaves,
    isLoading: isLeavesLoading,
    isAppsFetching,
    isAppsError,
    isApplying,
    isSheetOpen,
    setIsSheetOpen,
    handleApplyLeave,
    handleRefresh,
  } = useLeaves({
    skip: isSuperAdmin,
    page: personalPage,
    limit: 20,
    month: periodFilterMode === 'month' ? selectedMonth : undefined,
    year: periodFilterMode === 'month' ? selectedYear : undefined,
    status: personalStatusFilter !== 'all' ? personalStatusFilter : undefined,
  });

  // Personal WFH requests (skipped for Super Admin)
  const {
    data: personalWfhData,
    isLoading: isPersonalWfhLoading,
    isFetching: isPersonalWfhFetching,
    isError: isPersonalWfhError,
    refetch: refetchPersonalWfh,
  } = useGetWfhRequestsQuery(
    authUser?.id
      ? {
          employeeId: authUser.id,
          scope: 'my',
          page: personalPage,
          limit: 20,
          month: periodFilterMode === 'month' ? selectedMonth : undefined,
          year: periodFilterMode === 'month' ? selectedYear : undefined,
          status: personalStatusFilter !== 'all' ? personalStatusFilter : undefined,
        }
      : {
          scope: 'my',
          page: personalPage,
          limit: 20,
          month: periodFilterMode === 'month' ? selectedMonth : undefined,
          year: periodFilterMode === 'month' ? selectedYear : undefined,
          status: personalStatusFilter !== 'all' ? personalStatusFilter : undefined,
        },
    { skip: isSuperAdmin }
  );

  const personalWfhRequests = personalWfhData?.items ?? [];
  const personalWfhTotalCount = personalWfhData?.totalCount ?? personalWfhRequests.length;
  const personalWfhHasNext = personalWfhData?.hasNext ?? false;

  // Team Pending Queries (for quick approval queue & live metric counters)
  const {
    data: rawPendingTeamLeaves = [],
    isLoading: isPendingLeavesLoading,
    isError: isPendingLeavesError,
    refetch: refetchPendingLeaves,
  } = useGetTeamPendingLeavesQuery(undefined, { skip: !isManager });

  const {
    data: rawPendingTeamWfh = [],
    isLoading: isPendingWfhLoading,
    isError: isPendingWfhError,
    refetch: refetchPendingWfh,
  } = useGetTeamPendingWfhQuery(undefined, { skip: !isManager });

  // Strictly exclude own pending requests from Team Approvals (zero circular self-approval)
  const pendingTeamLeaves = useMemo(
    () =>
      rawPendingTeamLeaves.filter(
        (app) => !authUser?.id || (app.employee_id ?? app.employeeId) !== authUser.id
      ),
    [rawPendingTeamLeaves, authUser?.id]
  );

  const pendingTeamWfh = useMemo(
    () =>
      rawPendingTeamWfh.filter(
        (req) => !authUser?.id || (req.employee_id ?? req.employeeId) !== authUser.id
      ),
    [rawPendingTeamWfh, authUser?.id]
  );

  const totalPendingCount = pendingTeamLeaves.length + pendingTeamWfh.length;

  // Team Historical / Month-based Ledger Query
  const shouldQueryTeamLedger = isManager && effectiveScope === 'team';
  const isLedgerTab = teamSubTab === 'records';

  const {
    data: rawTeamLeavesData,
    isLoading: isTeamLeavesLoading,
    isFetching: isTeamLeavesFetching,
    isError: isTeamLeavesError,
    refetch: refetchTeamLeaves,
  } = useGetLeaveApplicationsQuery(
    shouldQueryTeamLedger
      ? {
          scope: 'team',
          month: selectedMonth,
          year: selectedYear,
          date: isLedgerTab && selectedDateFilter ? selectedDateFilter : undefined,
          q: debouncedSearch.trim() || undefined,
          status: teamStatusFilter === 'all' ? undefined : teamStatusFilter,
          page: isLedgerTab ? teamLedgerPage : undefined,
          limit: isLedgerTab ? 20 : 200,
        }
      : undefined,
    { skip: !shouldQueryTeamLedger }
  );

  const {
    data: rawTeamWfhData,
    isLoading: isTeamWfhLoading,
    isFetching: isTeamWfhFetching,
    isError: isTeamWfhError,
    refetch: refetchTeamWfh,
  } = useGetWfhRequestsQuery(
    shouldQueryTeamLedger
      ? {
          scope: 'team',
          month: selectedMonth,
          year: selectedYear,
          date: isLedgerTab && selectedDateFilter ? selectedDateFilter : undefined,
          q: debouncedSearch.trim() || undefined,
          status: teamStatusFilter === 'all' ? undefined : teamStatusFilter,
          page: isLedgerTab ? teamLedgerPage : undefined,
          limit: isLedgerTab ? 20 : 200,
        }
      : undefined,
    { skip: !shouldQueryTeamLedger }
  );

  const rawTeamLeavesHistory = rawTeamLeavesData?.items ?? [];
  const teamLeavesTotalCount = rawTeamLeavesData?.totalCount ?? rawTeamLeavesHistory.length;
  const teamLeavesHasNext = rawTeamLeavesData?.hasNext ?? false;
  const rawTeamWfhHistory = rawTeamWfhData?.items ?? [];
  const teamWfhTotalCount = rawTeamWfhData?.totalCount ?? rawTeamWfhHistory.length;
  const teamWfhHasNext = rawTeamWfhData?.hasNext ?? false;

  // Exact SQL-aggregated status counts (accurate regardless of pagination limit)
  const { data: personalStatusCountsData, refetch: refetchPersonalStatusCounts } =
    useGetLeaveStatusCountsQuery(
      {
        scope: 'my',
        month: periodFilterMode === 'month' ? selectedMonth : undefined,
        year: periodFilterMode === 'month' ? selectedYear : undefined,
      },
      { skip: isSuperAdmin }
    );

  const { data: teamStatusCountsData, refetch: refetchTeamStatusCounts } =
    useGetLeaveStatusCountsQuery(
      {
        scope: 'team',
        month: selectedMonth,
        year: selectedYear,
        date: isLedgerTab && selectedDateFilter ? selectedDateFilter : undefined,
        q: debouncedSearch.trim() || undefined,
      },
      { skip: !shouldQueryTeamLedger }
    );

  const todayStr = getLocalIsoDate();

  // Dedicated Active Today queries (unaffected by Records pagination, month, status, or search)
  const { data: activeTodayLeavesData, refetch: refetchActiveTodayLeaves } =
    useGetLeaveApplicationsQuery(
      shouldQueryTeamLedger
        ? {
            scope: 'team',
            date: todayStr,
            status: 'approved',
            limit: 200,
          }
        : undefined,
      { skip: !shouldQueryTeamLedger }
    );

  const { data: activeTodayWfhData, refetch: refetchActiveTodayWfh } =
    useGetWfhRequestsQuery(
      shouldQueryTeamLedger
        ? {
            scope: 'team',
            date: todayStr,
            status: 'approved',
            limit: 200,
          }
        : undefined,
      { skip: !shouldQueryTeamLedger }
    );

  // Exclude own items from Team Oversight Ledger if manager
  const teamLeavesHistory = useMemo(
    () =>
      rawTeamLeavesHistory.filter(
        (app) => !authUser?.id || (app.employee_id ?? app.employeeId) !== authUser.id
      ),
    [rawTeamLeavesHistory, authUser?.id]
  );

  const teamWfhHistory = useMemo(
    () =>
      rawTeamWfhHistory.filter(
        (req) => !authUser?.id || (req.employee_id ?? req.employeeId) !== authUser.id
      ),
    [rawTeamWfhHistory, authUser?.id]
  );

  // Cancellation Handlers
  const handleCancelLeave = (appId: number) => {
    showAppAlert(
      'Cancel Leave Request',
      'Are you sure you want to cancel this leave application? Any deducted quota will be immediately restored.',
      [
        { text: 'Keep Request', style: 'cancel' },
        {
          text: 'Cancel Request',
          style: 'destructive',
          onPress: async () => {
            setCancellingId(appId);
            try {
              await cancelLeave(appId).unwrap();
              onRefresh();
            } catch (err: unknown) {
              const error = err as { data?: { detail?: string } };
              showAppAlert(
                'Cancellation Failed',
                error.data?.detail || 'Could not cancel leave application.'
              );
            } finally {
              setCancellingId(null);
            }
          },
        },
      ]
    );
  };

  const handleCancelWfh = (reqId: number) => {
    showAppAlert(
      'Cancel WFH Request',
      'Are you sure you want to cancel this Work From Home request?',
      [
        { text: 'Keep Request', style: 'cancel' },
        {
          text: 'Cancel Request',
          style: 'destructive',
          onPress: async () => {
            setCancellingWfhId(reqId);
            try {
              await cancelWfh(reqId).unwrap();
              onRefresh();
            } catch (err: unknown) {
              const error = err as { data?: { detail?: string } };
              showAppAlert(
                'Cancellation Failed',
                error.data?.detail || 'Could not cancel WFH request.'
              );
            } finally {
              setCancellingWfhId(null);
            }
          },
        },
      ]
    );
  };

  const handleRevokeTeamItem = (kind: 'leave' | 'wfh', id: number) => {
    if (kind === 'leave') {
      handleCancelLeave(id);
    } else {
      handleCancelWfh(id);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    setPersonalPage(1);
    setTeamLedgerPage(1);
    await Promise.all([
      !isSuperAdmin ? handleRefresh() : Promise.resolve(),
      !isSuperAdmin ? refetchPersonalWfh() : Promise.resolve(),
      isManager ? refetchPendingLeaves() : Promise.resolve(),
      isManager ? refetchPendingWfh() : Promise.resolve(),
      shouldQueryTeamLedger ? refetchTeamLeaves() : Promise.resolve(),
      shouldQueryTeamLedger ? refetchTeamWfh() : Promise.resolve(),
      !isSuperAdmin ? refetchPersonalStatusCounts() : Promise.resolve(),
      shouldQueryTeamLedger ? refetchTeamStatusCounts() : Promise.resolve(),
      shouldQueryTeamLedger ? refetchActiveTodayLeaves() : Promise.resolve(),
      shouldQueryTeamLedger ? refetchActiveTodayWfh() : Promise.resolve(),
    ]);
    setRefreshing(false);
  };

  // Reset pagination pages when filters change
  useEffect(() => {
    setPersonalPage(1);
  }, [selectedMonth, selectedYear, periodFilterMode, personalStatusFilter, categoryFilter]);

  useEffect(() => {
    setTeamLedgerPage(1);
  }, [selectedMonth, selectedYear, selectedDateFilter, debouncedSearch, teamStatusFilter, categoryFilter, teamSubTab]);

  useEffect(() => {
    setApprovalsLimit(20);
  }, [debouncedSearch, categoryFilter, teamSubTab]);

  // Personal Metrics
  const totalRemainingDays = useMemo(
    () => balances.reduce((sum, b) => sum + (b.remaining_days ?? b.remainingDays ?? 0), 0),
    [balances]
  );
  const totalUsedDays = useMemo(
    () => balances.reduce((sum, b) => sum + (b.used_days ?? b.usedDays ?? 0), 0),
    [balances]
  );
  const myPendingCount = useMemo(
    () =>
      applications.filter((a) => a.status === 'pending').length +
      personalWfhRequests.filter((w) => w.status === 'pending').length,
    [applications, personalWfhRequests]
  );

  // Team Live Metrics
  const activeTodayLeaves = useMemo(
    () =>
      (activeTodayLeavesData?.items ?? []).filter(
        (a) => !authUser?.id || (a.employee_id ?? a.employeeId) !== authUser.id
      ),
    [activeTodayLeavesData?.items, authUser?.id]
  );

  const activeTodayWfh = useMemo(
    () =>
      (activeTodayWfhData?.items ?? []).filter(
        (w) => !authUser?.id || (w.employee_id ?? w.employeeId) !== authUser.id
      ),
    [activeTodayWfhData?.items, authUser?.id]
  );

  const activeTodayCount = activeTodayLeaves.length + activeTodayWfh.length;

  const { takenLeaveDays, takenWfhDays, totalTakenDaysCycle } = useMemo(() => {
    if (
      typeof teamStatusCountsData?.leave_taken_days === 'number' &&
      typeof teamStatusCountsData?.wfh_taken_days === 'number'
    ) {
      const lv = teamStatusCountsData.leave_taken_days;
      const wfh = teamStatusCountsData.wfh_taken_days;
      return {
        takenLeaveDays: lv,
        takenWfhDays: wfh,
        totalTakenDaysCycle:
          typeof teamStatusCountsData.taken_days === 'number'
            ? teamStatusCountsData.taken_days
            : Math.round((lv + wfh) * 10) / 10,
      };
    }
    const leaveDays = teamLeavesHistory
      .filter((a) => a.status === 'approved')
      .reduce((sum, a) => sum + (a.total_days ?? a.totalDays ?? 1), 0);
    const wfhDays = teamWfhHistory
      .filter((w) => w.status === 'approved')
      .reduce((sum, w) => sum + (w.total_days ?? w.totalDays ?? 1), 0);
    const lvRounded = Math.round(leaveDays * 10) / 10;
    const wfhRounded = Math.round(wfhDays * 10) / 10;
    return {
      takenLeaveDays: lvRounded,
      takenWfhDays: wfhRounded,
      totalTakenDaysCycle: Math.round((lvRounded + wfhRounded) * 10) / 10,
    };
  }, [
    teamStatusCountsData?.leave_taken_days,
    teamStatusCountsData?.wfh_taken_days,
    teamStatusCountsData?.taken_days,
    teamLeavesHistory,
    teamWfhHistory,
  ]);

  // All Personal Requests (unfiltered by category/status, sorted newest first)
  const allPersonalRequests = useMemo(() => {
    const list: Array<
      | { kind: 'leave'; data: LeaveApplication; sortDate: string }
      | { kind: 'wfh'; data: WfhRequest; sortDate: string }
    > = [];

    applications.forEach((app) => {
      list.push({
        kind: 'leave',
        data: app,
        sortDate: app.created_at || app.start_date || app.startDate || '',
      });
    });

    personalWfhRequests.forEach((wfh) => {
      list.push({
        kind: 'wfh',
        data: wfh,
        sortDate: wfh.created_at || wfh.start_date || wfh.startDate || '',
      });
    });

    return list.sort((a, b) => b.sortDate.localeCompare(a.sortDate));
  }, [applications, personalWfhRequests]);

  // Period-filtered Personal Requests (by Month or All History)
  const periodFilteredPersonalRequests = useMemo(() => {
    if (periodFilterMode === 'all') return allPersonalRequests;

    const monthStr = String(selectedMonth).padStart(2, '0');
    const targetMonthPrefix = `${selectedYear}-${monthStr}`;

    return allPersonalRequests.filter((item) => {
      const s = item.data.start_date ?? item.data.startDate ?? '';
      const e = item.data.end_date ?? item.data.endDate ?? s;
      if (!s) return true;
      const startPrefix = s.slice(0, 7);
      const endPrefix = e.slice(0, 7);
      return (
        startPrefix === targetMonthPrefix ||
        endPrefix === targetMonthPrefix ||
        (s <= `${targetMonthPrefix}-31` && e >= `${targetMonthPrefix}-01`)
      );
    });
  }, [allPersonalRequests, periodFilterMode, selectedYear, selectedMonth]);

  // Status-filtered requests for the current period (used for dynamic All / Leaves / WFH chip counts)
  const periodStatusFilteredRequests = useMemo(() => {
    if (personalStatusFilter === 'all') return periodFilteredPersonalRequests;
    return periodFilteredPersonalRequests.filter(
      (item) => (item.data.status || '').toLowerCase() === personalStatusFilter
    );
  }, [periodFilteredPersonalRequests, personalStatusFilter]);

  const periodLeavesCount = personalLeavesTotalCount;
  const periodWfhCount = personalWfhTotalCount;

  // Status counts for dropdown options (scoped to selected period + category, using server totals)
  const statusOptionCounts = useMemo(() => {
    if (personalStatusCountsData) {
      if (categoryFilter === 'leaves') return personalStatusCountsData.leaves;
      if (categoryFilter === 'wfh') return personalStatusCountsData.wfh;
      return personalStatusCountsData.combined;
    }
    const base =
      categoryFilter === 'all'
        ? periodFilteredPersonalRequests
        : periodFilteredPersonalRequests.filter((i) =>
            categoryFilter === 'leaves' ? i.kind === 'leave' : i.kind === 'wfh'
          );
    const counts = { all: base.length, pending: 0, approved: 0, rejected: 0, lapsed: 0 };
    base.forEach((item) => {
      const st = (item.data.status || '').toLowerCase();
      if (st === 'pending') counts.pending += 1;
      else if (st === 'approved') counts.approved += 1;
      else if (st === 'rejected') counts.rejected += 1;
      else if (st === 'lapsed') counts.lapsed += 1;
    });
    return counts;
  }, [personalStatusCountsData, periodFilteredPersonalRequests, categoryFilter]);

  // Status counts for Team Records dropdown options (scoped to selected filters + category, using server totals)
  const teamStatusOptionCounts = useMemo(() => {
    if (teamStatusCountsData) {
      if (categoryFilter === 'leaves') return teamStatusCountsData.leaves;
      if (categoryFilter === 'wfh') return teamStatusCountsData.wfh;
      return teamStatusCountsData.combined;
    }
    const base: Array<{ status?: string }> = [];
    if (categoryFilter === 'all' || categoryFilter === 'leaves') {
      teamLeavesHistory.forEach((a) => base.push(a));
    }
    if (categoryFilter === 'all' || categoryFilter === 'wfh') {
      teamWfhHistory.forEach((w) => base.push(w));
    }
    const counts = { all: base.length, pending: 0, approved: 0, rejected: 0, lapsed: 0 };
    base.forEach((item) => {
      const st = (item.status || '').toLowerCase();
      if (st === 'pending') counts.pending += 1;
      else if (st === 'approved') counts.approved += 1;
      else if (st === 'rejected') counts.rejected += 1;
      else if (st === 'lapsed') counts.lapsed += 1;
    });
    return counts;
  }, [teamStatusCountsData, teamLeavesHistory, teamWfhHistory, categoryFilter]);

  // Final list rendered in Personal Mode (Period + Status + Category)
  const monthlyFilteredUserRequests = useMemo(() => {
    if (categoryFilter === 'all') return periodStatusFilteredRequests;
    return periodStatusFilteredRequests.filter((item) =>
      categoryFilter === 'leaves' ? item.kind === 'leave' : item.kind === 'wfh'
    );
  }, [periodStatusFilteredRequests, categoryFilter]);

  // Combined Team Requests (Pending Action)
  const combinedPendingTeamRequests = useMemo(() => {
    const list: Array<
      | { kind: 'leave'; data: LeaveApplication; sortDate: string }
      | { kind: 'wfh'; data: WfhRequest; sortDate: string }
    > = [];

    const searchLower = debouncedSearch.trim().toLowerCase();

    if (categoryFilter === 'all' || categoryFilter === 'leaves') {
      pendingTeamLeaves.forEach((app) => {
        const name = (app.employee_name || '').toLowerCase();
        const reason = (app.reason || '').toLowerCase();
        if (!searchLower || name.includes(searchLower) || reason.includes(searchLower)) {
          list.push({
            kind: 'leave',
            data: app,
            sortDate: app.created_at || app.start_date || app.startDate || '',
          });
        }
      });
    }

    if (categoryFilter === 'all' || categoryFilter === 'wfh') {
      pendingTeamWfh.forEach((wfh) => {
        const name = (wfh.employee_name || '').toLowerCase();
        const reason = (wfh.reason || '').toLowerCase();
        if (!searchLower || name.includes(searchLower) || reason.includes(searchLower)) {
          list.push({
            kind: 'wfh',
            data: wfh,
            sortDate: wfh.created_at || wfh.start_date || wfh.startDate || '',
          });
        }
      });
    }

    return list.sort((a, b) => a.sortDate.localeCompare(b.sortDate));
  }, [pendingTeamLeaves, pendingTeamWfh, categoryFilter, debouncedSearch]);

  // Combined Team History Ledger (Approved / All)
  const combinedTeamHistoryRequests = useMemo(() => {
    const list: Array<
      | { kind: 'leave'; data: LeaveApplication; sortDate: string }
      | { kind: 'wfh'; data: WfhRequest; sortDate: string }
    > = [];

    if (categoryFilter === 'all' || categoryFilter === 'leaves') {
      teamLeavesHistory.forEach((app) => {
        list.push({
          kind: 'leave',
          data: app,
          sortDate: app.start_date || app.startDate || app.created_at || '',
        });
      });
    }

    if (categoryFilter === 'all' || categoryFilter === 'wfh') {
      teamWfhHistory.forEach((wfh) => {
        list.push({
          kind: 'wfh',
          data: wfh,
          sortDate: wfh.start_date || wfh.startDate || wfh.created_at || '',
        });
      });
    }

    return list.sort((a, b) => b.sortDate.localeCompare(a.sortDate));
  }, [teamLeavesHistory, teamWfhHistory, categoryFilter]);

  const isPendingLoading = isPendingLeavesLoading || isPendingWfhLoading;
  const isHistoryLoading = isTeamLeavesLoading || isTeamWfhLoading;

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

        const isNearBottom = offsetY + layoutMeasurement.height >= contentSize.height - 140;
        if (!isNearBottom) return;

        if (effectiveScope === 'team' && isManager) {
          if (teamSubTab === 'approvals' && combinedPendingTeamRequests.length > approvalsLimit) {
            setApprovalsLimit((prev) => prev + 20);
          } else if (
            teamSubTab === 'records' &&
            (teamLeavesHasNext || teamWfhHasNext) &&
            !isTeamLeavesFetching &&
            !isTeamWfhFetching
          ) {
            setTeamLedgerPage((prev) => prev + 1);
          }
        } else if (
          (hasMorePersonalLeaves || personalWfhHasNext) &&
          !isAppsFetching &&
          !isPersonalWfhFetching
        ) {
          setPersonalPage((prev) => prev + 1);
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
      <Stack gap="md" style={{ marginBottom: tokens.spacing.xl }}>
        {/* Header Bar */}
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="title" style={{ flex: 1, includeFontPadding: false }}>
            Leaves & WFH
          </ThemedText>

          {isManager ? (
            <View style={{ flexShrink: 0, justifyContent: 'center' }}>
              <Badge
                label={effectiveScope === 'team' ? 'Team Mode' : 'Personal Mode'}
                variant={effectiveScope === 'team' ? 'info' : 'default'}
                showDot
              />
            </View>
          ) : null}
        </Row>

        {/* Mode Switcher for Higher Roles (Hidden for Super Admin, who sees Team Oversight only) */}
        {isManager && !isSuperAdmin ? (
          <SegmentedControl<'my' | 'team'>
            value={viewScope}
            onChange={(val) => {
              setViewScope(val);
              setSearchQuery('');
              setSelectedDateFilter(null);
            }}
            options={[
              { value: 'my', label: 'My Requests' },
              {
                value: 'team',
                label: 'Team Oversight',
                badgeCount: totalPendingCount > 0 ? totalPendingCount : undefined,
              },
            ]}
          />
        ) : null}

        {/* ========================================================================= */}
        {/* TEAM OVERSIGHT MODE */}
        {/* ========================================================================= */}
        {effectiveScope === 'team' && isManager ? (
          <Stack gap="md">
            {/* 3 Live Metric Cards */}
            <Row gap="xs">
              <Card variant="elevated" padding="sm" style={styles.statCard}>
                <ThemedText variant="caption" style={[styles.statLabel, { color: tokens.colors.warningDark }]}>
                  Pending Action
                </ThemedText>
                <ThemedText variant="header" style={[styles.statNum, { color: tokens.colors.warningDark }]}>
                  {totalPendingCount}
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 10 }}>
                  Requests
                </ThemedText>
              </Card>

              <Pressable
                onPress={() => setIsActiveTodayOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="View staff off or WFH today"
                style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.8 : 1 }]}
              >
                <Card variant="elevated" padding="sm" style={styles.statCard}>
                  <ThemedText variant="caption" style={[styles.statLabel, { color: tokens.colors.primaryDark }]}>
                    Active Today ▾
                  </ThemedText>
                  <ThemedText variant="header" style={[styles.statNum, { color: tokens.colors.primaryDark }]}>
                    {activeTodayCount}
                  </ThemedText>
                  <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 10 }}>
                    {activeTodayLeaves.length} LV • {activeTodayWfh.length} WFH
                  </ThemedText>
                </Card>
              </Pressable>

              <Card variant="elevated" padding="sm" style={styles.statCard}>
                <ThemedText variant="caption" style={[styles.statLabel, { color: tokens.colors.successDark }]}>
                  Taken (Days)
                </ThemedText>
                <ThemedText variant="header" style={[styles.statNum, { color: tokens.colors.successDark }]}>
                  {totalTakenDaysCycle}
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 10 }}>
                  {takenLeaveDays} LV • {takenWfhDays} WFH
                </ThemedText>
              </Card>
            </Row>

            {/* Primary Team Sub-tab Switcher (Approvals | Records) + Separated Calendar Icon */}
            <Row gap="xs" align="center">
              <View style={{ flex: 1 }}>
                <SegmentedControl<'approvals' | 'records'>
                  value={teamSubTab}
                  onChange={setTeamSubTab}
                  options={[
                    {
                      value: 'approvals',
                      label: `Approvals (${totalPendingCount})`,
                    },
                    {
                      value: 'records',
                      label: 'Records',
                    },
                  ]}
                />
              </View>
              <Pressable
                onPress={() => setIsCalendarModalOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Open team leave and WFH calendar"
                style={({ pressed }) => [
                  styles.calendarIconBtn,
                  {
                    backgroundColor: tokens.colors.card,
                    borderColor: tokens.colors.border,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Icon name="calendar_today" size={18} color={tokens.colors.primaryDark} />
              </Pressable>
            </Row>

            {/* TAB 1: PENDING APPROVALS QUEUE */}
            {teamSubTab === 'approvals' ? (
              <Stack gap="sm">
                {/* Subordinate Search Bar */}
                <TextInput
                  placeholder="Search pending by employee or reason..."
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  leftIcon="search"
                  clearable
                  returnKeyType="search"
                  autoCorrect={false}
                  autoCapitalize="none"
                />

                {/* Category Toggle Row (Leaves | WFH, tap again to show all) */}
                <Row gap="xs" align="center">
                  <Pressable
                    onPress={() =>
                      setCategoryFilter((prev) => (prev === 'leaves' ? 'all' : 'leaves'))
                    }
                    style={({ pressed }) => [
                      styles.filterChip,
                      categoryFilter === 'leaves'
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
                        size={14}
                        color={categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.primaryDark}
                      />
                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontWeight: '700',
                          fontSize: 12,
                          color: categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.text,
                        }}
                      >
                        Leaves ({pendingTeamLeaves.length})
                      </ThemedText>
                    </Row>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      setCategoryFilter((prev) => (prev === 'wfh' ? 'all' : 'wfh'))
                    }
                    style={({ pressed }) => [
                      styles.filterChip,
                      categoryFilter === 'wfh'
                        ? {
                            backgroundColor: tokens.colors.info,
                            borderColor: tokens.colors.info,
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
                        name="home"
                        size={14}
                        color={categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.infoDark}
                      />
                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontWeight: '700',
                          fontSize: 12,
                          color: categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.text,
                        }}
                      >
                        WFH ({pendingTeamWfh.length})
                      </ThemedText>
                    </Row>
                  </Pressable>
                </Row>

                {isPendingLoading && combinedPendingTeamRequests.length === 0 ? (
                  <Stack gap="sm">
                    <Skeleton height={110} borderRadius={16} />
                    <Skeleton height={110} borderRadius={16} />
                  </Stack>
                ) : combinedPendingTeamRequests.length === 0 ? (
                  <EmptyState
                    title="No Pending Requests"
                    description={
                      debouncedSearch
                        ? `No pending requests matching "${debouncedSearch}".`
                        : 'All subordinate leave and WFH applications have been reviewed.'
                    }
                  />
                ) : (
                  <Stack gap="sm">
                    {combinedPendingTeamRequests.slice(0, approvalsLimit).map((item) =>
                      item.kind === 'leave' ? (
                        <LeaveApprovalCard
                          key={`leave-pending-${item.data.id}`}
                          application={item.data}
                          onReviewed={onRefresh}
                          onShowDetail={(app) => handleOpenDetail({ kind: 'leave', data: app })}
                          onEmployeePress={(empId, empName) =>
                            setCalendarEmployee({ id: empId, name: empName })
                          }
                        />
                      ) : (
                        <WfhApprovalCard
                          key={`wfh-pending-${item.data.id}`}
                          request={item.data}
                          onReviewed={onRefresh}
                          onShowDetail={(wfh) => handleOpenDetail({ kind: 'wfh', data: wfh })}
                          onEmployeePress={(empId, empName) =>
                            setCalendarEmployee({ id: empId, name: empName })
                          }
                        />
                      )
                    )}
                  </Stack>
                )}
              </Stack>
            ) : null}

            {/* TAB 2: HISTORICAL TEAM RECORDS */}
            {teamSubTab === 'records' ? (
              <Stack gap="sm">
                {/* Month & Pay-Cycle Navigator */}
                <MonthNavigator
                  year={selectedYear}
                  month={selectedMonth}
                  allowFuture
                  onChange={(newYear, newMonth) => {
                    setSelectedYear(newYear);
                    setSelectedMonth(newMonth);
                    setSelectedDateFilter(null);
                  }}
                />

                {/* Subordinate Search Bar & Specific Date Filter */}
                <Stack gap="xs">
                  <Row gap="xs" align="center">
                    <View style={{ flex: 1 }}>
                      <TextInput
                        placeholder="Search team history by employee or reason..."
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
                      accessibilityLabel="Filter team leaves by date"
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
                    <Row
                      justify="space-between"
                      align="center"
                      style={[
                        styles.activeDateBar,
                        {
                          backgroundColor: tokens.colors.primaryLight,
                          borderColor: tokens.colors.primaryBorder,
                        },
                      ]}
                    >
                      <Row align="center" gap="xs">
                        <Icon name="calendar_today" size={13} color={tokens.colors.primaryDark} />
                        <ThemedText variant="caption" style={{ color: tokens.colors.primaryDark, fontWeight: '700' }}>
                          Date Filter: {formatDate(selectedDateFilter)}
                        </ThemedText>
                      </Row>
                      <Pressable
                        onPress={() => {
                          setSelectedDateFilter(null);
                          setTeamLedgerPage(1);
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

                {/* Single-Row Category & Status Dropdown Filter (matching My Requests) */}
                <Row gap="xs" align="center" style={styles.categoryPillRow}>
                  <Pressable
                    onPress={() =>
                      setCategoryFilter((prev) => (prev === 'leaves' ? 'all' : 'leaves'))
                    }
                    style={({ pressed }) => [
                      styles.filterChip,
                      categoryFilter === 'leaves'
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
                        size={14}
                        color={categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.primaryDark}
                      />
                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontWeight: '700',
                          fontSize: 12,
                          color: categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.text,
                        }}
                      >
                        Leaves ({teamLeavesTotalCount})
                      </ThemedText>
                    </Row>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      setCategoryFilter((prev) => (prev === 'wfh' ? 'all' : 'wfh'))
                    }
                    style={({ pressed }) => [
                      styles.filterChip,
                      categoryFilter === 'wfh'
                        ? {
                            backgroundColor: tokens.colors.info,
                            borderColor: tokens.colors.info,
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
                        name="home"
                        size={14}
                        color={categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.infoDark}
                      />
                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontWeight: '700',
                          fontSize: 12,
                          color: categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.text,
                        }}
                      >
                        WFH ({teamWfhTotalCount})
                      </ThemedText>
                    </Row>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setStatusPickerScope('team');
                      setIsStatusPickerOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Filter team records by status"
                    style={({ pressed }) => [
                      styles.statusDropdownPill,
                      teamStatusFilter !== 'all'
                        ? {
                            backgroundColor: tokens.colors.primaryLight,
                            borderColor: tokens.colors.primaryBorder,
                          }
                        : {
                            backgroundColor: tokens.colors.card,
                            borderColor: tokens.colors.border,
                          },
                      { opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <Row align="center" gap="xs">
                      <ThemedText
                        variant="caption"
                        numberOfLines={1}
                        style={{
                          fontWeight: '700',
                          fontSize: 12,
                          color:
                            teamStatusFilter !== 'all'
                              ? tokens.colors.primaryDark
                              : tokens.colors.text,
                        }}
                      >
                        {teamStatusFilter === 'all'
                          ? 'All Status'
                          : teamStatusFilter.charAt(0).toUpperCase() + teamStatusFilter.slice(1)}
                      </ThemedText>
                      <Icon
                        name="chevron_right"
                        size={14}
                        color={
                          teamStatusFilter !== 'all'
                            ? tokens.colors.primaryDark
                            : tokens.colors.textMuted
                        }
                        style={{ transform: [{ rotate: '90deg' }] }}
                      />
                    </Row>
                  </Pressable>
                </Row>

                {isHistoryLoading && combinedTeamHistoryRequests.length === 0 ? (
                  <Stack gap="sm">
                    <Skeleton height={100} borderRadius={16} />
                    <Skeleton height={100} borderRadius={16} />
                  </Stack>
                ) : isTeamLeavesError && isTeamWfhError ? (
                  <ErrorState title="Could not load team records" onRetry={onRefresh} />
                ) : combinedTeamHistoryRequests.length === 0 ? (
                  <EmptyState
                    title={teamStatusFilter === 'approved' ? 'No Leaves or WFH Taken' : 'No Records Found'}
                    description={
                      debouncedSearch
                        ? `No team records matching "${debouncedSearch}" for this period.`
                        : 'No employee leave or WFH entries recorded for this pay cycle.'
                    }
                  />
                ) : (
                  <Stack gap="sm">
                    {combinedTeamHistoryRequests.map((item) => (
                      <TeamLeaveHistoryCard
                        key={`team-history-${item.kind}-${item.data.id}`}
                        item={item}
                        onCancel={handleRevokeTeamItem}
                        isCancelling={
                          item.kind === 'leave'
                            ? cancellingId === item.data.id
                            : cancellingWfhId === item.data.id
                        }
                        canRevoke={isManager}
                        onShowDetail={(it) => handleOpenDetail(it)}
                        onEmployeePress={(empId, empName) =>
                          setCalendarEmployee({ id: empId, name: empName })
                        }
                      />
                    ))}

                    {(teamLeavesHasNext || teamWfhHasNext) &&
                    (isTeamLeavesFetching || isTeamWfhFetching) ? (
                      <View style={styles.paginationLoader}>
                        <ActivityIndicator size="small" color={tokens.colors.primary} />
                      </View>
                    ) : null}
                  </Stack>
                )}
              </Stack>
            ) : null}

          </Stack>
        ) : (
          /* ========================================================================= */
          /* PERSONAL MODE (Compact Action Dock + Dynamic Month/All & Status Filters)  */
          /* ========================================================================= */
          <Stack gap="md">
            {/* 1. Compact Primary Action Dock */}
            <Row gap="xs" align="center">
              <Button
                title="Apply Leave"
                icon="add"
                variant="primary"
                size="md"
                onPress={() => setIsSheetOpen(true)}
                style={{ flex: 1.15 }}
              />

              <Button
                title="WFH"
                icon="home"
                variant="secondary"
                size="md"
                onPress={() => setIsWfhOpen(true)}
                style={{ flex: 1.05 }}
              />

              <Pressable
                onPress={() => setIsBalancesOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="View leave balances"
                style={({ pressed }) => [
                  styles.actionIconBtn,
                  {
                    backgroundColor: tokens.colors.surfaceSubtle,
                    borderColor: tokens.colors.border,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Icon name="event_note" size={18} color={tokens.colors.primaryDark} />
              </Pressable>

              <Pressable
                onPress={() => setIsCalendarModalOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Open leave and WFH calendar"
                style={({ pressed }) => [
                  styles.actionIconBtn,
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

            {/* 2. Integrated Month & All History Stepper Bar */}
            <MonthNavigator
              year={selectedYear}
              month={selectedMonth}
              allowFuture
              hideQuickJump
              labelOverride={periodFilterMode === 'all' ? 'All' : undefined}
              onChange={(newYear, newMonth) => {
                setSelectedYear(newYear);
                setSelectedMonth(newMonth);
                setPeriodFilterMode('month');
              }}
              rightAction={
                <Pressable
                  onPress={() => setPeriodFilterMode((prev) => (prev === 'all' ? 'month' : 'all'))}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle all history"
                  style={({ pressed }) => [
                    styles.allHistoryBtn,
                    periodFilterMode === 'all'
                      ? {
                          backgroundColor: tokens.colors.primary,
                          borderColor: tokens.colors.primary,
                        }
                      : {
                          backgroundColor: tokens.colors.surfaceSubtle,
                          borderColor: tokens.colors.border,
                        },
                    { opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Row align="center" gap="xs">
                    <Icon
                      name="public"
                      size={13}
                      color={periodFilterMode === 'all' ? '#FFFFFF' : tokens.colors.textMuted}
                    />
                    <ThemedText
                      variant="caption"
                      style={{
                        fontWeight: '700',
                        fontSize: 12,
                        color: periodFilterMode === 'all' ? '#FFFFFF' : tokens.colors.text,
                      }}
                    >
                      All
                    </ThemedText>
                  </Row>
                </Pressable>
              }
            />

            {/* 3. Single-Row Filter Bar: Leaves | WFH | Status Dropdown */}
            <Row gap="xs" align="center" style={styles.categoryPillRow}>
              <Pressable
                onPress={() => setCategoryFilter((prev) => (prev === 'leaves' ? 'all' : 'leaves'))}
                style={({ pressed }) => [
                  styles.filterChip,
                  categoryFilter === 'leaves'
                    ? {
                        backgroundColor: tokens.colors.primary,
                        borderColor: tokens.colors.primary,
                      }
                    : {
                        backgroundColor: tokens.colors.surfaceSubtle,
                        borderColor: tokens.colors.borderLight,
                      },
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Row align="center" gap="xs">
                  <Icon
                    name="event_note"
                    size={13}
                    color={categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.primaryDark}
                  />
                  <ThemedText
                    variant="caption"
                    numberOfLines={1}
                    style={{
                      fontWeight: '700',
                      fontSize: 12,
                      color: categoryFilter === 'leaves' ? '#FFFFFF' : tokens.colors.text,
                    }}
                  >
                    Leaves ({periodLeavesCount})
                  </ThemedText>
                </Row>
              </Pressable>

              <Pressable
                onPress={() => setCategoryFilter((prev) => (prev === 'wfh' ? 'all' : 'wfh'))}
                style={({ pressed }) => [
                  styles.filterChip,
                  categoryFilter === 'wfh'
                    ? {
                        backgroundColor: tokens.colors.primary,
                        borderColor: tokens.colors.primary,
                      }
                    : {
                        backgroundColor: tokens.colors.surfaceSubtle,
                        borderColor: tokens.colors.borderLight,
                      },
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Row align="center" gap="xs">
                  <Icon
                    name="home"
                    size={13}
                    color={categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.infoDark}
                  />
                  <ThemedText
                    variant="caption"
                    numberOfLines={1}
                    style={{
                      fontWeight: '700',
                      fontSize: 12,
                      color: categoryFilter === 'wfh' ? '#FFFFFF' : tokens.colors.text,
                    }}
                  >
                    WFH ({periodWfhCount})
                  </ThemedText>
                </Row>
              </Pressable>

              <Pressable
                onPress={() => {
                  setStatusPickerScope('personal');
                  setIsStatusPickerOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Filter by status"
                style={({ pressed }) => [
                  styles.statusDropdownPill,
                  personalStatusFilter !== 'all'
                    ? {
                        backgroundColor: tokens.colors.primaryLight,
                        borderColor: tokens.colors.primaryBorder,
                      }
                    : {
                        backgroundColor: tokens.colors.card,
                        borderColor: tokens.colors.border,
                      },
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Row align="center" gap="xs">
                  <ThemedText
                    variant="caption"
                    numberOfLines={1}
                    style={{
                      fontWeight: '700',
                      fontSize: 12,
                      color:
                        personalStatusFilter !== 'all'
                          ? tokens.colors.primaryDark
                          : tokens.colors.text,
                    }}
                  >
                    {personalStatusFilter === 'all'
                      ? 'All Status'
                      : personalStatusFilter.charAt(0).toUpperCase() + personalStatusFilter.slice(1)}
                  </ThemedText>
                  <Icon
                    name="chevron_right"
                    size={14}
                    color={
                      personalStatusFilter !== 'all'
                        ? tokens.colors.primaryDark
                        : tokens.colors.textMuted
                    }
                    style={{ transform: [{ rotate: '90deg' }] }}
                  />
                </Row>
              </Pressable>
            </Row>

            {/* 6. Applications List Content */}
            {isAppsError && isPersonalWfhError ? (
              <ErrorState title="Could not load your applications" onRetry={onRefresh} />
            ) : (isLeavesLoading || isPersonalWfhLoading) && monthlyFilteredUserRequests.length === 0 ? (
              <Stack gap="sm">
                <Skeleton height={88} borderRadius={16} />
                <Skeleton height={88} borderRadius={16} />
              </Stack>
            ) : monthlyFilteredUserRequests.length === 0 ? (
              <EmptyState
                title={
                  categoryFilter === 'wfh'
                    ? 'No WFH Requests'
                    : categoryFilter === 'leaves'
                      ? 'No Leave Requests'
                      : periodFilterMode === 'month'
                        ? `No Requests in ${MONTH_NAMES[selectedMonth - 1]}`
                        : 'No Requests Found'
                }
                description={
                  periodFilterMode === 'month'
                    ? `You have no scheduled leave or Work From Home applications recorded for ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}.`
                    : 'You have not submitted any leave or Work From Home applications yet.'
                }
                actionTitle={categoryFilter === 'wfh' ? 'Request WFH' : 'Apply for Leave'}
                onAction={() => (categoryFilter === 'wfh' ? setIsWfhOpen(true) : setIsSheetOpen(true))}
              />
            ) : (
              <Stack gap="sm">
                {monthlyFilteredUserRequests.map((item) =>
                  item.kind === 'leave' ? (
                    <LeaveApplicationItem
                      key={`leave-${item.data.id}`}
                      application={item.data}
                      onCancel={handleCancelLeave}
                      isCancelling={cancellingId === item.data.id}
                      onShowDetail={(app) => handleOpenDetail({ kind: 'leave', data: app })}
                    />
                  ) : (
                    <WfhRequestItem
                      key={`wfh-${item.data.id}`}
                      request={item.data}
                      onCancel={handleCancelWfh}
                      isCancelling={cancellingWfhId === item.data.id}
                      onShowDetail={(req) => handleOpenDetail({ kind: 'wfh', data: req })}
                    />
                  )
                )}

                {(hasMorePersonalLeaves || personalWfhHasNext) &&
                (isAppsFetching || isPersonalWfhFetching) ? (
                  <View style={styles.paginationLoader}>
                    <ActivityIndicator size="small" color={tokens.colors.primary} />
                  </View>
                ) : null}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>

      {/* Slide-Up Bottom Sheets */}
      <ApplyLeaveSheet
        visible={isSheetOpen}
        onClose={() => setIsSheetOpen(false)}
        leaveTypes={types}
        balances={balances}
        existingLeaves={applications}
        existingWfh={personalWfhRequests}
        isSubmitting={isApplying}
        onSubmit={handleApplyLeave}
      />

      <WfhRequestSheet
        visible={isWfhOpen}
        onClose={() => setIsWfhOpen(false)}
        existingLeaves={applications}
        existingWfh={personalWfhRequests}
        onSuccess={onRefresh}
      />

      <LeaveBalancesSheet
        visible={isBalancesOpen}
        balances={balances}
        isLoading={isLeavesLoading}
        onClose={() => setIsBalancesOpen(false)}
        onApplyPress={() => setIsSheetOpen(true)}
      />

      {/* Full Description & Request Details Popup Modal */}
      <LeaveDetailModal
        visible={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        item={detailModalItem}
      />

      {/* Interactive Full Calendar Modal Popup (Supports All Months & Employee Scoping) */}
      <LeaveCalendarModal
        visible={isCalendarModalOpen || Boolean(calendarEmployee)}
        onClose={() => {
          setIsCalendarModalOpen(false);
          setCalendarEmployee(null);
        }}
        employeeName={calendarEmployee?.name}
        applications={
          calendarEmployee
            ? teamLeavesHistory.filter(
                (a) => (a.employee_id ?? a.employeeId) === calendarEmployee.id
              )
            : effectiveScope === 'team'
              ? teamLeavesHistory
              : applications
        }
        wfhRequests={
          calendarEmployee
            ? teamWfhHistory.filter(
                (w) => (w.employee_id ?? w.employeeId) === calendarEmployee.id
              )
            : effectiveScope === 'team'
              ? teamWfhHistory
              : personalWfhRequests
        }
        initialYear={selectedYear}
        initialMonth={selectedMonth}
        weekOffDays={weekOffDays}
        isLoading={
          effectiveScope === 'team'
            ? isTeamLeavesFetching || isTeamWfhFetching
            : isAppsFetching || isPersonalWfhFetching
        }
        onShowDetail={handleOpenDetail}
      />

      {/* Specific Date Picker for Team Ledger */}
      <DatePickerModal
        visible={isDatePickerOpen}
        title="Filter Team Leaves & WFH by Date"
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
          setTeamLedgerPage(1);
          setIsDatePickerOpen(false);
        }}
        onClose={() => setIsDatePickerOpen(false)}
      />

      {/* Off & Remote Today Modal (Opened by tapping Active Today KPI) */}
      <ActiveTodayModal
        visible={isActiveTodayOpen}
        onClose={() => setIsActiveTodayOpen(false)}
        activeLeaves={activeTodayLeaves}
        activeWfh={activeTodayWfh}
        onShowDetail={handleOpenDetail}
      />

      {/* Status Filter Dropdown Modal (Personal Mode) */}
      <Modal
        visible={isStatusPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsStatusPickerOpen(false)}
      >
        <Pressable
          style={styles.statusModalBackdrop}
          onPress={() => setIsStatusPickerOpen(false)}
        >
          <Pressable
            style={[
              styles.statusModalCard,
              { backgroundColor: tokens.colors.card, borderColor: tokens.colors.border },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <Stack gap="sm">
              <Row justify="space-between" align="center">
                <ThemedText variant="header" style={{ fontSize: 16 }}>
                  Filter by Status
                </ThemedText>
                <Pressable onPress={() => setIsStatusPickerOpen(false)} hitSlop={8}>
                  <Icon name="close" size={18} color={tokens.colors.textMuted} />
                </Pressable>
              </Row>

              {(
                [
                  {
                    key: 'all',
                    label: 'All Status',
                    count:
                      statusPickerScope === 'team'
                        ? teamStatusOptionCounts.all
                        : statusOptionCounts.all,
                  },
                  {
                    key: 'pending',
                    label: 'Pending',
                    count:
                      statusPickerScope === 'team'
                        ? teamStatusOptionCounts.pending
                        : statusOptionCounts.pending,
                  },
                  {
                    key: 'approved',
                    label: 'Approved',
                    count:
                      statusPickerScope === 'team'
                        ? teamStatusOptionCounts.approved
                        : statusOptionCounts.approved,
                  },
                  {
                    key: 'rejected',
                    label: 'Rejected',
                    count:
                      statusPickerScope === 'team'
                        ? teamStatusOptionCounts.rejected
                        : statusOptionCounts.rejected,
                  },
                  {
                    key: 'lapsed',
                    label: 'Lapsed',
                    count:
                      statusPickerScope === 'team'
                        ? teamStatusOptionCounts.lapsed
                        : statusOptionCounts.lapsed,
                  },
                ] as const
              ).map((opt) => {
                const activeFilter =
                  statusPickerScope === 'team' ? teamStatusFilter : personalStatusFilter;
                const isSelected = activeFilter === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      if (statusPickerScope === 'team') {
                        setTeamStatusFilter(opt.key);
                      } else {
                        setPersonalStatusFilter(opt.key);
                      }
                      setIsStatusPickerOpen(false);
                    }}
                    style={[
                      styles.statusOptionRow,
                      {
                        backgroundColor: isSelected
                          ? tokens.colors.primaryLight
                          : tokens.colors.surfaceSubtle,
                        borderColor: isSelected
                          ? tokens.colors.primaryBorder
                          : tokens.colors.borderLight,
                      },
                    ]}
                  >
                    <Row justify="space-between" align="center">
                      <ThemedText
                        variant="body"
                        style={{
                          fontWeight: isSelected ? '700' : '600',
                          color: isSelected ? tokens.colors.primaryDark : tokens.colors.text,
                        }}
                      >
                        {opt.label}
                      </ThemedText>
                      <Badge
                        label={String(opt.count)}
                        variant={isSelected ? 'info' : 'default'}
                      />
                    </Row>
                  </Pressable>
                );
              })}
            </Stack>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  statCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  statNum: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 2,
  },
  allHistoryBtn: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryPillRow: {
    width: '100%',
    marginTop: 2,
    marginBottom: 4,
  },
  filterChip: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  dateFilterBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paginationLoader: {
    paddingVertical: 12,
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
  actionIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDropdownPill: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  statusModalCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  statusOptionRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
});
