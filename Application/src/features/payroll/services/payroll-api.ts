import { baseApi } from '@/services';
import type { Payslip, PayrollSummary } from '../types';

export interface BulkPayrollResult {
  total_eligible: number;
  created: number;
  updated: number;
  skipped_existing: number;
  skipped_finalized: number;
  month: number;
  year: number;
}

export interface GetPayslipsPageParams {
  month?: number;
  year?: number;
  employee_id?: number;
  status?: string;
  scope?: 'my' | 'team';
  q?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedPayslipsResponse {
  items: Payslip[];
  totalCount: number;
  hasNext: boolean;
  counts: {
    all: number;
    draft: number;
    finalized: number;
    paid: number;
  };
}

export const payrollApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPayslips: builder.query<
      Payslip[],
      { month?: number; year?: number; employee_id?: number; status?: string; scope?: 'my' | 'team'; limit?: number } | void
    >({
      query: (params) => ({
        url: '/payroll',
        params: params || undefined,
      }),
      providesTags: ['Payroll'],
    }),
    getPayslipsPage: builder.query<
      PaginatedPayslipsResponse,
      GetPayslipsPageParams | void
    >({
      query: (params) => ({
        url: '/payroll',
        params: params || undefined,
      }),
      transformResponse: (
        response: Payslip[],
        meta?: { response?: Response }
      ): PaginatedPayslipsResponse => {
        const rawItems = Array.isArray(response) ? response : [];
        const headers = meta?.response?.headers;
        const parseCount = (name: string, fallback: number) => {
          const val = headers?.get(name);
          const parsed = val ? parseInt(val, 10) : NaN;
          return Number.isNaN(parsed) ? fallback : parsed;
        };
        const totalCount = parseCount('X-Total-Count', rawItems.length);
        const hasNext = headers?.get('X-Has-Next') === 'true';
        return {
          items: rawItems,
          totalCount,
          hasNext,
          counts: {
            all: parseCount('X-All-Count', totalCount),
            draft: parseCount('X-Draft-Count', 0),
            finalized: parseCount('X-Finalized-Count', 0),
            paid: parseCount('X-Paid-Count', 0),
          },
        };
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as GetPayslipsPageParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) => {
        const page = (arg as GetPayslipsPageParams)?.page;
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
        currentCache.counts = newResult.counts;
      },
      forceRefetch: ({ currentArg, previousArg }) => currentArg !== previousArg,
      providesTags: ['Payroll'],
    }),
    getPayslipById: builder.query<Payslip, number>({
      query: (id) => `/payroll/payslips/${id}`,
      providesTags: ['Payroll'],
    }),
    getPayrollSummary: builder.query<PayrollSummary, { month?: number; year?: number } | void>({
      query: (params) => ({
        url: '/payroll/summary',
        params: params || undefined,
      }),
      providesTags: ['Payroll'],
    }),
    generateDraftPayslip: builder.mutation<
      Payslip,
      { employee_id: number; month: number; year: number }
    >({
      query: (body) => ({
        url: '/payroll/generate-draft',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Payroll', 'Audit'],
    }),
    bulkGeneratePayroll: builder.mutation<
      BulkPayrollResult,
      { month: number; year: number; department_id?: number; overwrite_drafts?: boolean }
    >({
      query: (body) => ({
        url: '/payroll/bulk-generate',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Payroll', 'Audit'],
    }),
    updatePayslipStatus: builder.mutation<
      any,
      { payslip_ids: number[]; status: 'draft' | 'finalized' | 'paid' }
    >({
      query: (body) => ({
        url: '/payroll/bulk-status',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Payroll', 'Audit'],
    }),
    emailPayslip: builder.mutation<{ message: string }, number>({
      query: (payslipId) => ({
        url: `/payroll/payslips/${payslipId}/send-email`,
        method: 'POST',
      }),
    }),
  }),
});

export const {
  useGetPayslipsQuery,
  useGetPayslipsPageQuery,
  useGetPayslipByIdQuery,
  useGetPayrollSummaryQuery,
  useGenerateDraftPayslipMutation,
  useBulkGeneratePayrollMutation,
  useUpdatePayslipStatusMutation,
  useEmailPayslipMutation,
} = payrollApi;
