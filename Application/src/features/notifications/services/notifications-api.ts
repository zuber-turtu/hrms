import { baseApi } from '@/services';
import type {
  AppNotification,
  NotificationsFilterParams,
  PaginatedNotificationsResponse,
} from '../types';

export const notificationsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getNotificationsPage: builder.query<
      PaginatedNotificationsResponse,
      NotificationsFilterParams | void
    >({
      query: (params) => ({
        url: '/notifications',
        params: params || undefined,
      }),
      transformResponse: (
        response: AppNotification[],
        meta?: { response?: Response }
      ): PaginatedNotificationsResponse => {
        const rawItems = Array.isArray(response) ? response : [];
        const totalHeader = meta?.response?.headers?.get('X-Total-Count');
        const unreadHeader = meta?.response?.headers?.get('X-Unread-Count');
        const hasNextHeader = meta?.response?.headers?.get('X-Has-Next');
        const parsedTotal = totalHeader ? parseInt(totalHeader, 10) : NaN;
        const parsedUnread = unreadHeader ? parseInt(unreadHeader, 10) : NaN;
        return {
          items: rawItems,
          totalCount: Number.isNaN(parsedTotal) ? rawItems.length : parsedTotal,
          unreadCount: Number.isNaN(parsedUnread)
            ? rawItems.filter((n) => !n.is_read).length
            : parsedUnread,
          hasNext: hasNextHeader === 'true',
        };
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as NotificationsFilterParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) => {
        const page = (arg as NotificationsFilterParams)?.page;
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
        currentCache.unreadCount = newResult.unreadCount;
        currentCache.hasNext = newResult.hasNext;
      },
      forceRefetch: ({ currentArg, previousArg }) => currentArg !== previousArg,
      providesTags: ['Notification'],
    }),
    getUnreadNotificationCount: builder.query<{ unread_count: number }, void>({
      query: () => '/notifications/unread-count',
      providesTags: ['Notification'],
    }),
    markNotificationRead: builder.mutation<AppNotification, number>({
      query: (notifId) => ({
        url: `/notifications/${notifId}/read`,
        method: 'POST',
      }),
      invalidatesTags: ['Notification'],
    }),
    markAllNotificationsRead: builder.mutation<{ unread_count: number }, void>({
      query: () => ({
        url: '/notifications/mark-all-read',
        method: 'POST',
      }),
      invalidatesTags: ['Notification'],
    }),
    registerPushToken: builder.mutation<
      { status: string },
      { expo_push_token: string; platform: string }
    >({
      query: (body) => ({
        url: '/notifications/push-token',
        method: 'POST',
        body,
      }),
    }),
  }),
});

export const {
  useGetNotificationsPageQuery,
  useGetUnreadNotificationCountQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useRegisterPushTokenMutation,
} = notificationsApi;
