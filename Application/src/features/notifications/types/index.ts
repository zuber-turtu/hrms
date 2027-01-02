export interface AppNotification {
  id: number;
  user_id: number;
  title: string;
  message: string;
  category: 'leave' | 'attendance' | 'payroll' | 'document' | 'security' | string;
  target_url?: string | null;
  mobile_route?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsFilterParams {
  page?: number;
  limit?: number;
  unread_only?: boolean;
}

export interface PaginatedNotificationsResponse {
  items: AppNotification[];
  totalCount: number;
  unreadCount: number;
  hasNext: boolean;
}
