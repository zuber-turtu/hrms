import { useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { selectAuthUser } from '@/features/auth/store/selectors';
import {
  useGetLeaveBalancesQuery,
  useGetLeaveTypesQuery,
  useGetLeaveApplicationsQuery,
  useApplyLeaveMutation,
} from '../services/leaves-api';
import { selectSelectedLeaveTypeId, selectLeaveReason } from '../store/selectors';
import {
  setSelectedLeaveTypeId,
  setReason,
  resetLeaveForm,
} from '../store/leaves-slice';

export interface UseLeavesOptions {
  skip?: boolean;
  page?: number;
  limit?: number;
  month?: number;
  year?: number;
  status?: string;
}

export function useLeaves(options?: UseLeavesOptions) {
  const dispatch = useDispatch();
  const authUser = useSelector(selectAuthUser);
  const selectedLeaveTypeId = useSelector(selectSelectedLeaveTypeId);
  const reason = useSelector(selectLeaveReason);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  const skip = options?.skip ?? false;

  const {
    data: balances = [],
    isLoading: isBalancesLoading,
    refetch: refetchBalances,
  } = useGetLeaveBalancesQuery(undefined, { skip });

  const {
    data: types = [],
    isLoading: isTypesLoading,
    refetch: refetchTypes,
  } = useGetLeaveTypesQuery(undefined, { skip });

  const {
    data: applicationsData,
    isLoading: isAppsLoading,
    isFetching: isAppsFetching,
    isError: isAppsError,
    refetch: refetchApplications,
  } = useGetLeaveApplicationsQuery(
    authUser?.id
      ? {
          employeeId: authUser.id,
          scope: 'my',
          page: options?.page,
          limit: options?.limit,
          month: options?.month,
          year: options?.year,
          status: options?.status,
        }
      : {
          scope: 'my',
          page: options?.page,
          limit: options?.limit,
          month: options?.month,
          year: options?.year,
          status: options?.status,
        },
    { skip }
  );

  const applications = applicationsData?.items ?? [];
  const totalCount = applicationsData?.totalCount ?? applications.length;
  const hasNext = applicationsData?.hasNext ?? false;

  const [applyLeaveMutation, { isLoading: isApplying }] = useApplyLeaveMutation();

  const handleSelectLeaveType = useCallback(
    (id: number | null) => {
      dispatch(setSelectedLeaveTypeId(id));
    },
    [dispatch]
  );

  const handleReasonChange = useCallback(
    (text: string) => {
      dispatch(setReason(text));
    },
    [dispatch]
  );

  const handleApplyLeave = useCallback(
    async (payload: {
      leaveTypeId: number;
      startDate: string;
      endDate: string;
      reason: string;
      isHalfDay?: boolean;
      halfDaySession?: 'first_half' | 'second_half';
    }): Promise<{ ok: boolean; error?: string }> => {
      try {
        await applyLeaveMutation({
          leaveTypeId: payload.leaveTypeId,
          reason: payload.reason,
          startDate: payload.startDate,
          endDate: payload.endDate,
          isHalfDay: payload.isHalfDay,
          half_day_session: payload.isHalfDay
            ? payload.halfDaySession ?? 'first_half'
            : undefined,
        }).unwrap();
        dispatch(resetLeaveForm());
        await Promise.all([refetchBalances(), refetchApplications()]);
        return { ok: true };
      } catch (err: unknown) {
        const error = err as { data?: { detail?: string }; message?: string };
        return {
          ok: false,
          error:
            error.data?.detail ||
            error.message ||
            'Could not submit leave request. Please check your dates and quota.',
        };
      }
    },
    [applyLeaveMutation, dispatch, refetchBalances, refetchApplications]
  );

  const handleRefresh = useCallback(async () => {
    await Promise.all([refetchBalances(), refetchTypes(), refetchApplications()]);
  }, [refetchBalances, refetchTypes, refetchApplications]);

  return {
    balances,
    types,
    applications,
    totalCount,
    hasNext,
    selectedLeaveTypeId,
    reason,
    isSheetOpen,
    setIsSheetOpen,
    isLoading: isBalancesLoading || isTypesLoading || isAppsLoading,
    isAppsFetching,
    isAppsError,
    isApplying,
    handleSelectLeaveType,
    handleReasonChange,
    handleApplyLeave,
    handleRefresh,
  };
}
