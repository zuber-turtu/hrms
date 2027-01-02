export type WorkMode = 'office' | 'wfh' | 'remote';

export interface AttendanceStatus {
  is_checked_in?: boolean;
  isCheckedIn?: boolean;
  active_check_in?: string | null;
  activeCheckIn?: string | null;
  last_check_out?: string | null;
  accumulated_seconds?: number;
  accumulatedSeconds?: number;
  accumulated_time_str?: string;
  accumulatedTimeStr?: string;
  is_wfh_assigned?: boolean;
  isWfhAssigned?: boolean;
  is_geofence_exempt?: boolean;
  isGeofenceExempt?: boolean;
  week_off_days?: number[];
  is_today_week_off?: boolean;
}

export interface AttendanceLog {
  id: number;
  date: string;
  employee_id?: number;
  employee_name?: string;
  employee_role?: string;
  department_name?: string;
  check_in?: string | null;
  checkIn?: string | null;
  check_out?: string | null;
  checkOut?: string | null;
  total_active?: string;
  totalActive?: string;
  totalHours?: number;
  sessions?: string;
  status?: string;
  work_mode?: WorkMode;
  workMode?: WorkMode;
  is_missed?: boolean;
  is_overridden?: boolean;
  override_reason?: string | null;
  distance_m?: number | null;
  in_range?: boolean | null;
  is_exempt?: boolean;
  has_leave_conflict?: boolean;
  conflict_leave_id?: number | null;
  conflict_leave_type?: string | null;
}

export interface AttendanceOverridePayload {
  logId: number;
  check_in_time?: string;
  check_out_time?: string;
  reason: string;
}

export interface AttendanceState {}
