import { baseApi } from '@/services';

export const homeApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSystemHealth: builder.query<{ status: string; environment: string }, void>({
      query: () => '/health',
    }),
  }),
});

export const { useGetSystemHealthQuery } = homeApi;

