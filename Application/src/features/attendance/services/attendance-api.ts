import { baseApi } from '@/services';
import type {
  AttendanceStatus,
  AttendanceLog,
  AttendanceOverridePayload,
  WorkMode,
} from '../types';

export interface AttendanceHolidayItem {
  id: number;
  name: string;
  date: string;
  zone_id?: number | null;
  is_optional: boolean;
}

export interface GetAttendanceLogsParams {
  status?: string;
  q?: string;
  month?: number;
  year?: number;
  date?: string;
  employee_id?: number;
  department_id?: number;
  page?: number;
  limit?: number;
}

export interface AttendanceLogsResponse {
  items: AttendanceLog[];
  totalCount: number;
  hasNext: boolean;
}

export const attendanceApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAttendanceStatus: builder.query<AttendanceStatus, void>({
      query: () => '/attendance/status',
      providesTags: ['Attendance'],
    }),
    getAttendanceLogs: builder.query<
      AttendanceLogsResponse,
      GetAttendanceLogsParams | void
    >({
      query: (params) => ({
        url: '/attendance/logs',
        params: params || undefined,
      }),
      transformResponse: (
        response: AttendanceLog[],
        meta?: { response?: Response }
      ): AttendanceLogsResponse => {
        const rawItems = Array.isArray(response) ? response : [];
        const totalHeader = meta?.response?.headers?.get('X-Total-Count');
        const hasNextHeader = meta?.response?.headers?.get('X-Has-Next');
        const parsedTotal = totalHeader ? parseInt(totalHeader, 10) : NaN;
        return {
          items: rawItems,
          totalCount: Number.isNaN(parsedTotal) ? rawItems.length : parsedTotal,
          hasNext: hasNextHeader === 'true',
        };
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as GetAttendanceLogsParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) => {
        const page = (arg as GetAttendanceLogsParams)?.page;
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
      },
      forceRefetch({ currentArg, previousArg }) {
        return (
          (currentArg as GetAttendanceLogsParams)?.page !==
          (previousArg as GetAttendanceLogsParams)?.page
        );
      },
      providesTags: ['Attendance'],
    }),
    checkIn: builder.mutation<
      AttendanceStatus,
      { work_mode?: WorkMode; latitude?: number; longitude?: number }
    >({
      query: (body) => ({
        url: '/attendance/check-in',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Attendance'],
    }),
    checkOut: builder.mutation<
      AttendanceStatus,
      { latitude?: number; longitude?: number } | void
    >({
      query: (body) => ({
        url: '/attendance/check-out',
        method: 'POST',
        body: body || {},
      }),
      invalidatesTags: ['Attendance'],
    }),
    overrideAttendance: builder.mutation<
      { message: string; record_id: number },
      AttendanceOverridePayload
    >({
      query: ({ logId, ...body }) => ({
        url: `/attendance/${logId}/override`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Attendance', 'Audit'],
    }),
    getAttendanceHolidays: builder.query<
      AttendanceHolidayItem[],
      { month: number; year: number; employee_id?: number }
    >({
      query: (params) => ({
        url: '/attendance/holidays',
        params,
      }),
    }),
  }),
});

export const {
  useGetAttendanceStatusQuery,
  useGetAttendanceLogsQuery,
  useCheckInMutation,
  useCheckOutMutation,
  useOverrideAttendanceMutation,
  useGetAttendanceHolidaysQuery,
} = attendanceApi;
