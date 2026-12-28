from pydantic import BaseModel
from typing import Optional, List
from datetime import date, datetime


class AttendanceStatusOut(BaseModel):
    is_checked_in: bool
    active_check_in: Optional[datetime] = None
    last_check_out: Optional[datetime] = None
    accumulated_seconds: int = 0
    accumulated_time_str: str = "00:00:00"
    is_wfh_assigned: bool = False
    is_geofence_exempt: bool = False
    week_off_days: List[int] = [5, 6]
    is_today_week_off: bool = False


class AttendanceCheckInRequest(BaseModel):
    work_mode: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class AttendanceCheckOutRequest(BaseModel):
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class AttendanceLogItem(BaseModel):
    id: int
    date: date
    employee_id: int
    employee_name: str
    employee_role: str
    department_name: Optional[str] = None
    sessions: str
    total_active: str
    is_missed: bool
    is_overridden: bool
    override_reason: Optional[str] = None
    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    distance_m: Optional[float] = None
    in_range: Optional[bool] = None
    is_exempt: bool = False
    has_leave_conflict: bool = False
    conflict_leave_id: Optional[int] = None
    conflict_leave_type: Optional[str] = None

    class Config:
        from_attributes = True


class AttendanceOverrideRequest(BaseModel):
    check_in_time: Optional[str] = None  # Format "HH:MM"
    check_out_time: Optional[str] = None # Format "HH:MM"
    reason: str = "Manual HR Adjustment"
