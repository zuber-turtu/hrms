export interface AuditLog {
  id: number;
  actor_id?: number | null;
  actor_email?: string | null;
  action: string;
  entity: string;
  entity_id?: number | null;
  old_value?: string | null;
  new_value?: string | null;
  timestamp: string;
}

export interface AuditLogFilterParams {
  action?: string;
  entity?: string;
  q?: string;
  page?: number;
  limit?: number;
  offset?: number;
}

export interface PaginatedAuditLogsResponse {
  items: AuditLog[];
  totalCount: number;
  hasNext: boolean;
}
