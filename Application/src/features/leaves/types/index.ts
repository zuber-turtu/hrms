export interface LeaveBalance {
  id?: number;
  leaveTypeId?: number;
  leave_type_id?: number;
  leaveTypeName?: string;
  leave_type_name?: string;
  leaveTypeCode?: string;
  leave_type_code?: string;
  totalAllocated?: number;
  total_allocated?: number;
  usedDays?: number;
  used_days?: number;
  remainingDays?: number;
  remaining_days?: number;
  pending_days?: number;
  is_paid?: boolean;
}

export interface LeaveType {
  id: number;
  name: string;
  code: string;
  defaultDaysPerYear?: number;
  default_days_per_year?: number;
  isPaid?: boolean;
  is_paid?: boolean;
}

export interface LeaveApplication {
  id: number;
  employee_id?: number;
  employeeId?: number;
  employee_name?: string;
  employeeName?: string;
  leaveTypeId?: number;
  leave_type_id?: number;
  leaveTypeName?: string;
  leave_type_name?: string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  totalDays?: number;
  total_days?: number;
  isHalfDay?: boolean;
  is_half_day?: boolean;
  halfDaySession?: 'first_half' | 'second_half' | null;
  half_day_session?: 'first_half' | 'second_half' | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  has_work_conflict?: boolean;
  conflict_dates?: string[];
  appliedAt?: string;
  created_at?: string;
}

export interface ApplyLeavePayload {
  leaveTypeId?: number;
  leave_type_id?: number;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  reason: string;
  isHalfDay?: boolean;
  is_half_day?: boolean;
}

export interface LeavesState {
  selectedLeaveTypeId: number | null;
  reason: string;
}

export interface WfhRequest {
  id: number;
  employee_id: number;
  employeeId?: number;
  employee_name?: string;
  employeeName?: string;
  start_date: string;
  startDate?: string;
  end_date: string;
  endDate?: string;
  total_days: number;
  totalDays?: number;
  is_half_day: boolean;
  isHalfDay?: boolean;
  half_day_session?: 'first_half' | 'second_half' | null;
  halfDaySession?: 'first_half' | 'second_half' | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'lapsed' | 'cancelled' | string;
  is_direct_allocation: boolean;
  isDirectAllocation?: boolean;
  reviewed_by_id?: number | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  has_work_conflict?: boolean;
  conflict_dates?: string[];
  created_at: string;
}

export interface TeamMemberQuota {
  employee_id: number;
  employee_name: string;
  employee_code?: string | null;
  department_name?: string | null;
  role: string;
  gender?: string | null;
  balances: LeaveBalance[];
  total_allocated: number;
  total_used: number;
  total_pending: number;
  total_remaining: number;
  wfh_used_year: number;
  wfh_used_month: number;
  wfh_pending: number;
}


