import { baseApi } from '@/services';
import type {
  AuditLog,
  AuditLogFilterParams,
  PaginatedAuditLogsResponse,
} from '../types';

export const auditApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAuditLogs: builder.query<AuditLog[], AuditLogFilterParams | void>({
      query: (params) => ({
        url: '/audit/logs',
        params: params || { limit: 20 },
      }),
      providesTags: ['Audit'],
    }),
    getAuditLogsPage: builder.query<
      PaginatedAuditLogsResponse,
      AuditLogFilterParams | void
    >({
      query: (params) => ({
        url: '/audit/logs',
        params: params || undefined,
      }),
      transformResponse: (
        response: AuditLog[],
        meta?: { response?: Response }
      ): PaginatedAuditLogsResponse => {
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
        const { page, ...rest } = (queryArgs as AuditLogFilterParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) => {
        const page = (arg as AuditLogFilterParams)?.page;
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
      forceRefetch: ({ currentArg, previousArg }) => currentArg !== previousArg,
      providesTags: ['Audit'],
    }),
  }),
});

export const { useGetAuditLogsQuery, useGetAuditLogsPageQuery } = auditApi;
