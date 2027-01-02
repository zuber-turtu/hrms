import { baseApi } from '@/services';
import type {
  LeaveBalance,
  LeaveType,
  LeaveApplication,
  ApplyLeavePayload,
  WfhRequest,
  TeamMemberQuota,
} from '../types';

export interface LeaveQueryParams {
  employeeId?: number;
  scope?: 'my' | 'team';
  status?: string;
  month?: number;
  year?: number;
  date?: string;
  q?: string;
  page?: number;
  limit?: number;
  offset?: number;
}

export interface PaginatedLeaveResponse<T> {
  items: T[];
  totalCount: number;
  hasNext: boolean;
}

function parsePaginatedResponse<T>(
  response: T[],
  meta?: { response?: Response }
): PaginatedLeaveResponse<T> {
  const rawItems = Array.isArray(response) ? response : [];
  const totalHeader = meta?.response?.headers?.get('X-Total-Count');
  const hasNextHeader = meta?.response?.headers?.get('X-Has-Next');
  const parsedTotal = totalHeader ? parseInt(totalHeader, 10) : NaN;
  return {
    items: rawItems,
    totalCount: Number.isNaN(parsedTotal) ? rawItems.length : parsedTotal,
    hasNext: hasNextHeader === 'true',
  };
}

function mergePaginatedResponse<T extends { id: number }>(
  currentCache: PaginatedLeaveResponse<T>,
  newResult: PaginatedLeaveResponse<T>,
  page?: number
): PaginatedLeaveResponse<T> | void {
  if (!page || page === 1) {
    return newResult;
  }
  const existingIds = new Set(currentCache.items.map((item) => item.id));
  for (const item of newResult.items) {
    if (!existingIds.has(item.id)) {
      currentCache.items.push(item);
    }
  }
  currentCache.totalCount = newResult.totalCount;
  currentCache.hasNext = newResult.hasNext;
}

export interface TeamQuotasParams {
  year?: number;
  department_id?: number;
  role?: string;
  q?: string;
}

export interface StatusCountsBucket {
  all: number;
  pending: number;
  approved: number;
  rejected: number;
  lapsed: number;
}

export interface LeaveStatusCountsResponse {
  leaves: StatusCountsBucket;
  wfh: StatusCountsBucket;
  combined: StatusCountsBucket;
  taken_days?: number;
  leave_taken_days?: number;
  wfh_taken_days?: number;
}

export interface LeaveStatusCountsParams {
  scope?: 'my' | 'team';
  month?: number;
  year?: number;
  date?: string;
  q?: string;
}

export const leavesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getLeaveBalances: builder.query<LeaveBalance[], void>({
      query: () => '/leaves/balances',
      providesTags: ['Leave'],
    }),
    getTeamQuotas: builder.query<TeamMemberQuota[], TeamQuotasParams | void>({
      query: (params) => ({
        url: '/leaves/balances/team',
        params: params || undefined,
      }),
      providesTags: ['Leave'],
    }),
    adjustLeaveBalance: builder.mutation<
      LeaveBalance,
      { balanceId: number; total_allocated: number }
    >({
      query: ({ balanceId, total_allocated }) => ({
        url: `/leaves/balances/${balanceId}/adjust`,
        method: 'POST',
        body: { total_allocated },
      }),
      invalidatesTags: ['Leave'],
    }),
    getLeaveTypes: builder.query<LeaveType[], void>({
      query: () => '/leaves/types',
      providesTags: ['Leave'],
    }),
    getLeaveApplications: builder.query<
      PaginatedLeaveResponse<LeaveApplication>,
      LeaveQueryParams | void
    >({
      query: (params) => ({
        url: '/leaves/applications',
        params: params
          ? {
              employee_id: params.employeeId,
              scope: params.scope,
              status: params.status,
              month: params.month,
              year: params.year,
              date: params.date,
              q: params.q,
              page: params.page,
              limit: params.limit,
              offset: params.offset,
            }
          : undefined,
      }),
      transformResponse: (
        response: LeaveApplication[],
        meta?: { response?: Response }
      ) => parsePaginatedResponse(response, meta),
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as LeaveQueryParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) =>
        mergePaginatedResponse(currentCache, newResult, (arg as LeaveQueryParams)?.page),
      forceRefetch({ currentArg, previousArg }) {
        return (
          (currentArg as LeaveQueryParams)?.page !==
          (previousArg as LeaveQueryParams)?.page
        );
      },
      providesTags: ['Leave'],
    }),
    applyLeave: builder.mutation<
      LeaveApplication,
      ApplyLeavePayload & { half_day_session?: 'first_half' | 'second_half' }
    >({
      query: (body) => ({
        url: '/leaves/apply',
        method: 'POST',
        body: {
          leave_type_id: body.leave_type_id ?? body.leaveTypeId,
          start_date: body.start_date ?? body.startDate,
          end_date: body.end_date ?? body.endDate,
          is_half_day: body.is_half_day ?? body.isHalfDay ?? false,
          half_day_session: body.half_day_session,
          reason: body.reason,
        },
      }),
      invalidatesTags: ['Leave'],
    }),
    getWfhRequests: builder.query<
      PaginatedLeaveResponse<WfhRequest>,
      LeaveQueryParams | void
    >({
      query: (params) => ({
        url: '/leaves/wfh',
        params: params
          ? {
              employee_id: params.employeeId,
              scope: params.scope,
              status: params.status,
              month: params.month,
              year: params.year,
              date: params.date,
              q: params.q,
              page: params.page,
              limit: params.limit,
              offset: params.offset,
            }
          : undefined,
      }),
      transformResponse: (
        response: WfhRequest[],
        meta?: { response?: Response }
      ) => parsePaginatedResponse(response, meta),
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as LeaveQueryParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) =>
        mergePaginatedResponse(currentCache, newResult, (arg as LeaveQueryParams)?.page),
      forceRefetch({ currentArg, previousArg }) {
        return (
          (currentArg as LeaveQueryParams)?.page !==
          (previousArg as LeaveQueryParams)?.page
        );
      },
      providesTags: ['Leave'],
    }),
    applyWfh: builder.mutation<
      WfhRequest,
      {
        startDate: string;
        endDate: string;
        reason: string;
        isHalfDay?: boolean;
        halfDaySession?: 'first_half' | 'second_half';
      }
    >({
      query: (body) => ({
        url: '/leaves/wfh/apply',
        method: 'POST',
        body: {
          start_date: body.startDate,
          end_date: body.endDate,
          reason: body.reason,
          is_half_day: body.isHalfDay ?? false,
          half_day_session: body.isHalfDay ? body.halfDaySession ?? 'first_half' : undefined,
        },
      }),
      invalidatesTags: ['Leave'],
    }),
    allocateWfh: builder.mutation<
      WfhRequest,
      {
        employee_id: number;
        start_date: string;
        end_date: string;
        reason: string;
      }
    >({
      query: (body) => ({
        url: '/leaves/wfh/allocate',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Leave'],
    }),
    getTeamPendingLeaves: builder.query<LeaveApplication[], void>({
      query: () => '/leaves/applications?scope=team&status=pending&limit=200',
      providesTags: ['Leave'],
    }),
    getTeamPendingWfh: builder.query<WfhRequest[], void>({
      query: () => '/leaves/wfh?scope=team&status=pending&limit=200',
      providesTags: ['Leave'],
    }),
    getLeaveStatusCounts: builder.query<LeaveStatusCountsResponse, LeaveStatusCountsParams | void>({
      query: (params) => {
        const queryParams = new URLSearchParams();
        if (params?.scope) queryParams.append('scope', params.scope);
        if (params?.month) queryParams.append('month', String(params.month));
        if (params?.year) queryParams.append('year', String(params.year));
        if (params?.date) queryParams.append('date', params.date);
        if (params?.q) queryParams.append('q', params.q);
        const qs = queryParams.toString();
        return qs ? `/leaves/status-counts?${qs}` : '/leaves/status-counts';
      },
      providesTags: ['Leave'],
    }),
    reviewLeaveApplication: builder.mutation<
      any,
      { applicationId: number; status: 'approved' | 'rejected'; rejection_reason?: string }
    >({
      query: ({ applicationId, ...body }) => ({
        url: `/leaves/applications/${applicationId}/review`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Leave'],
    }),
    reviewWfhRequest: builder.mutation<
      any,
      { requestId: number; status: 'approved' | 'rejected'; rejection_reason?: string }
    >({
      query: ({ requestId, ...body }) => ({
        url: `/leaves/wfh/${requestId}/review`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Leave'],
    }),
    cancelLeaveApplication: builder.mutation<LeaveApplication, number>({
      query: (applicationId) => ({
        url: `/leaves/applications/${applicationId}/cancel`,
        method: 'POST',
      }),
      invalidatesTags: ['Leave'],
    }),
    cancelWfhRequest: builder.mutation<WfhRequest, number>({
      query: (requestId) => ({
        url: `/leaves/wfh/${requestId}/cancel`,
        method: 'POST',
      }),
      invalidatesTags: ['Leave'],
    }),
    previewLeaveDays: builder.query<
      { working_days: number; calendar_days: number; week_off_count: number; holiday_count: number },
      { start_date: string; end_date: string; is_half_day?: boolean }
    >({
      query: (params) => ({
        url: '/leaves/preview-days',
        params,
      }),
    }),
  }),
});

export const {
  useGetLeaveBalancesQuery,
  useGetTeamQuotasQuery,
  useAdjustLeaveBalanceMutation,
  useGetLeaveTypesQuery,
  useGetLeaveApplicationsQuery,
  useGetWfhRequestsQuery,
  useGetTeamPendingLeavesQuery,
  useGetTeamPendingWfhQuery,
  useGetLeaveStatusCountsQuery,
  useApplyLeaveMutation,
  useApplyWfhMutation,
  useAllocateWfhMutation,
  useReviewLeaveApplicationMutation,
  useReviewWfhRequestMutation,
  useCancelLeaveApplicationMutation,
  useCancelWfhRequestMutation,
  usePreviewLeaveDaysQuery,
} = leavesApi;
