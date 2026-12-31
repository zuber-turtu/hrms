import datetime
import re
from collections import defaultdict
from typing import Any, Optional, List, Union
from fastapi import APIRouter, Depends, Request, Form, HTTPException, BackgroundTasks
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import extract, or_, and_, cast, String, func
from app.utils.pagination import paginate_query, paginate_list

from app.database import get_db
from app.models.employee import Employee
from app.models.department import Department
from app.models.leave import LeaveType, LeaveBalance, LeaveApplication, WfhRequest
from app.models.attendance import Attendance
from app.models.payroll import Payslip
from app.models.company import Company
from app.models.audit import AuditLog
from app.dependencies import require_auth, RoleChecker
from app.utils.permissions import can_access_subordinate, apply_subordinate_scope_filter
from app.utils.timezone import get_ist_today, get_ist_now
from app.utils.security import get_safe_redirect, append_query_param
from app.services.email_service import send_leave_status_email, send_wfh_status_email
from app.services.notification_service import notify_leave_applied, notify_leave_status
from app.templates_config import templates
from app.utils.flash import flash_redirect
from app.services.excel_exporter import export_leaves_excel, export_leave_balances_excel

router = APIRouter(prefix="/leaves")

allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])
allow_admin_only = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])
allow_super_admin_only = RoleChecker(["super_admin"])


def get_leave_work_conflicts(db: Session, leave_items: list) -> dict:
    """Return {leave_id: [overlapping_attendance_dates]} for approved leave items that have Attendance punches."""
    approved = []
    for item in leave_items:
        if isinstance(item, dict):
            if item.get("kind") == "leave" and item.get("status") == "approved" and item.get("employee"):
                approved.append((item["id"], item["employee"].id, item["start_date"], item["end_date"]))
        else:
            if getattr(item, "status", None) == "approved":
                approved.append((item.id, item.employee_id, item.start_date, item.end_date))
    if not approved:
        return {}

    emp_ids = list({eid for _, eid, _, _ in approved})
    min_start = min(s for _, _, s, _ in approved)
    max_end = max(e for _, _, _, e in approved)

    att_rows = (
        db.query(Attendance.employee_id, Attendance.date)
        .filter(
            Attendance.employee_id.in_(emp_ids),
            Attendance.date >= min_start,
            Attendance.date <= max_end,
            Attendance.check_in.isnot(None),
        )
        .distinct()
        .all()
    )
    att_by_emp = defaultdict(set)
    for eid, d in att_rows:
        att_by_emp[eid].add(d)

    conflicts = {}
    for lid, eid, s_date, e_date in approved:
        overlap = sorted(d for d in att_by_emp.get(eid, set()) if s_date <= d <= e_date)
        if overlap:
            conflicts[lid] = overlap
    return conflicts



def is_leave_type_applicable(leave_item: Union[LeaveType, str], gender: Optional[str]) -> bool:
    """
    Checks if a leave type is applicable based on employee gender.
    Supports either LeaveType object or leave_code string.
    - If leave_type.applicable_gender == 'female', only applicable for female employees ('female', 'f', 'woman').
    - If leave_type.applicable_gender == 'male', only applicable for male employees (non-female).
    - If leave_type.applicable_gender == 'all', applicable for all workforce members.
    - Fallback legacy code rules for 'ML' (female) and 'PL_PAT' (male).
    """
    g = (gender or "").strip().lower()
    is_female = g in ["female", "f", "woman"]

    if isinstance(leave_item, LeaveType):
        rule = (getattr(leave_item, "applicable_gender", None) or "all").strip().lower()
        if rule == "female":
            return is_female
        elif rule == "male":
            return not is_female
        elif rule == "all":
            return True
        code = leave_item.code
    else:
        code = str(leave_item)

    if code == "ML":
        return is_female
    if code == "PL_PAT":
        return not is_female
    return True


def can_user_approve_request(current_user: Employee, target_employee: Employee) -> bool:
    """
    Strict 6-Tier Hierarchy Enforcement:
    Tier 1: Super Admin (Supreme Authority)
    Tier 2: Admin
    Tier 3: HR / HR Admin
    Tier 4: Manager
    Tier 5: Employee
    Tier 6: Intern
    """
    from app.utils.permissions import can_access_subordinate

    if not current_user or not target_employee:
        return False
    if current_user.id == target_employee.id:
        return False  # Zero circular self-approvals

    return can_access_subordinate(current_user, target_employee)

    return False


def auto_lapse_pending_requests(db: Session) -> dict:
    """
    Automatically transitions all pending Leave Applications and WFH Requests whose
    scheduled start date has passed (start_date < today in IST) to 'lapsed' status.
    Releases locked pending leave balance quotas so employees regain their quota.
    """
    today = get_ist_today()
    now_ist = get_ist_now()

    # 1. Pending Leave Applications with start_date < today
    past_pending_leaves = (
        db.query(LeaveApplication)
        .filter(
            LeaveApplication.status == "pending",
            LeaveApplication.start_date < today,
        )
        .all()
    )

    lapsed_leave_count = 0
    for app in past_pending_leaves:
        app.status = "lapsed"
        app.rejection_reason = "Scheduled start date has passed without approval (Lapsed)"
        app.reviewed_at = now_ist
        lapsed_leave_count += 1

        # Revert pending balance directly if balance row exists
        balance = (
            db.query(LeaveBalance)
            .filter(
                LeaveBalance.employee_id == app.employee_id,
                LeaveBalance.leave_type_id == app.leave_type_id,
                LeaveBalance.year == app.start_date.year,
            )
            .first()
        )
        if balance:
            balance.pending_days = max(0.0, balance.pending_days - app.total_days)

    # 2. Pending WFH Requests with start_date < today
    past_pending_wfh = (
        db.query(WfhRequest)
        .filter(
            WfhRequest.status == "pending",
            WfhRequest.start_date < today,
        )
        .all()
    )

    lapsed_wfh_count = 0
    for w in past_pending_wfh:
        w.status = "lapsed"
        w.rejection_reason = "System: Scheduled start date has passed without approval (Lapsed)"
        w.reviewed_at = now_ist
        lapsed_wfh_count += 1

    if lapsed_leave_count > 0 or lapsed_wfh_count > 0:
        db.commit()

    return {
        "lapsed_leaves": lapsed_leave_count,
        "lapsed_wfh": lapsed_wfh_count,
    }


def ensure_employee_leave_balances(
    db: Session,
    employee_id: int,
    year: Optional[int] = None,
    sync_policy_defaults: bool = False,
) -> List[LeaveBalance]:
    """
    Initializes and synchronizes annual leave balance records for all active applicable leave types
    for the employee. Recalculates used_days (approved) and pending_days (awaiting review) directly
    from actual LeaveApplication records for the specified year to guarantee 100% accurate mapping.
    Cleans up stale gender-ineligible or inactive balance rows that have 0 usage.
    """
    if year is None:
        year = get_ist_today().year

    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        return []

    emp_gender = employee.gender

    active_leave_types = db.query(LeaveType).filter(LeaveType.is_active == True).order_by(LeaveType.id.asc()).all()
    
    # Query all existing balances for this employee and year
    existing_balances = db.query(LeaveBalance).filter(
        LeaveBalance.employee_id == employee_id,
        LeaveBalance.year == year,
    ).all()
    bal_by_type_id = {b.leave_type_id: b for b in existing_balances}

    # 1. Clean up stale/inapplicable balances if unused
    for b in existing_balances:
        lt = db.query(LeaveType).filter(LeaveType.id == b.leave_type_id).first()
        is_applicable = lt and lt.is_active and is_leave_type_applicable(lt, emp_gender)
        if not is_applicable:
            if (b.used_days or 0.0) == 0.0 and (b.pending_days or 0.0) == 0.0:
                db.delete(b)
                if b.leave_type_id in bal_by_type_id:
                    del bal_by_type_id[b.leave_type_id]

    balances = []

    # 2. Synchronize active and applicable leave types
    for lt in active_leave_types:
        if not is_leave_type_applicable(lt, emp_gender):
            continue

        bal = bal_by_type_id.get(lt.id)
        if not bal:
            bal = LeaveBalance(
                employee_id=employee_id,
                leave_type_id=lt.id,
                year=year,
                total_allocated=lt.default_days_per_year,
                used_days=0.0,
                pending_days=0.0,
            )
            db.add(bal)
            db.flush()
        else:
            # Map quota to policy default if syncing requested OR if quota was 0.0 when policy has days > 0
            if sync_policy_defaults or (bal.total_allocated == 0.0 and lt.default_days_per_year > 0.0 and (bal.used_days or 0.0) == 0.0):
                bal.total_allocated = lt.default_days_per_year

        # Recalculate accurately from actual LeaveApplication records for this employee & year
        approved_apps = (
            db.query(LeaveApplication)
            .filter(
                LeaveApplication.employee_id == employee_id,
                LeaveApplication.leave_type_id == lt.id,
                LeaveApplication.status == "approved",
                extract("year", LeaveApplication.start_date) == year,
            )
            .all()
        )
        bal.used_days = sum(a.total_days for a in approved_apps)

        pending_apps = (
            db.query(LeaveApplication)
            .filter(
                LeaveApplication.employee_id == employee_id,
                LeaveApplication.leave_type_id == lt.id,
                LeaveApplication.status == "pending",
                extract("year", LeaveApplication.start_date) == year,
            )
            .all()
        )
        bal.pending_days = sum(a.total_days for a in pending_apps)

        balances.append(bal)

    db.commit()
    return balances


def sync_all_leave_quotas_with_policies(
    db: Session,
    year: Optional[int] = None,
    leave_type_id: Optional[int] = None,
) -> dict:
    """
    Synchronizes leave quotas across all active employees to strictly match active Leave Type policies.
    - If leave_type_id is provided, synchronizes only that specific policy.
    - If leave_type_id is None, synchronizes all active leave policies.
    - Cleans up stale gender-ineligible balance rows where used_days == 0.
    """
    if year is None:
        year = get_ist_today().year

    employees = db.query(Employee).filter(Employee.is_active == True).all()
    
    if leave_type_id:
        target_types = db.query(LeaveType).filter(LeaveType.id == leave_type_id).all()
    else:
        target_types = db.query(LeaveType).filter(LeaveType.is_active == True).all()

    updated_count = 0
    cleaned_count = 0

    for emp in employees:
        emp_gender = emp.gender
        for lt in target_types:
            bal = (
                db.query(LeaveBalance)
                .filter(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type_id == lt.id,
                    LeaveBalance.year == year,
                )
                .first()
            )
            
            if not lt.is_active or not is_leave_type_applicable(lt, emp_gender):
                if bal and (bal.used_days or 0.0) == 0.0 and (bal.pending_days or 0.0) == 0.0:
                    db.delete(bal)
                    cleaned_count += 1
                continue

            if not bal:
                bal = LeaveBalance(
                    employee_id=emp.id,
                    leave_type_id=lt.id,
                    year=year,
                    total_allocated=lt.default_days_per_year,
                    used_days=0.0,
                    pending_days=0.0,
                )
                db.add(bal)
                updated_count += 1
            else:
                bal.total_allocated = lt.default_days_per_year
                updated_count += 1

            # Recalculate ledger applications
            approved_apps = (
                db.query(LeaveApplication)
                .filter(
                    LeaveApplication.employee_id == emp.id,
                    LeaveApplication.leave_type_id == lt.id,
                    LeaveApplication.status == "approved",
                    extract("year", LeaveApplication.start_date) == year,
                )
                .all()
            )
            bal.used_days = sum(a.total_days for a in approved_apps)

            pending_apps = (
                db.query(LeaveApplication)
                .filter(
                    LeaveApplication.employee_id == emp.id,
                    LeaveApplication.leave_type_id == lt.id,
                    LeaveApplication.status == "pending",
                    extract("year", LeaveApplication.start_date) == year,
                )
                .all()
            )
            bal.pending_days = sum(a.total_days for a in pending_apps)

    db.commit()
    return {
        "employees_count": len(employees),
        "updated_count": updated_count,
        "cleaned_count": cleaned_count,
    }


def calculate_leave_days(start_date: datetime.date, end_date: datetime.date, is_half_day: bool = False) -> float:
    """Calculates number of calendar leave days."""
    if is_half_day:
        return 0.5
    return float((end_date - start_date).days + 1)


def _get_company_week_off_weekdays(db: Session) -> set[int]:
    from app.models.company import Company

    comp = db.query(Company).first()
    raw = (getattr(comp, "week_off_days", None) or "5,6").strip()
    days: set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if part.isdigit():
            val = int(part)
            if 0 <= val <= 6:
                days.add(val)
    return days or {5, 6}


def _get_employee_holiday_dates(
    db: Session,
    employee: Optional[Employee],
    start_date: datetime.date,
    end_date: datetime.date,
) -> set[datetime.date]:
    from app.models.company import CompanyHoliday

    q = db.query(CompanyHoliday.date).filter(
        CompanyHoliday.date >= start_date,
        CompanyHoliday.date <= end_date,
        CompanyHoliday.is_optional.is_(False),
    )
    emp_zone_id = getattr(employee, "zone_id", None)
    if emp_zone_id is not None:
        q = q.filter(or_(CompanyHoliday.zone_id.is_(None), CompanyHoliday.zone_id == emp_zone_id))
    else:
        q = q.filter(CompanyHoliday.zone_id.is_(None))
    return {row[0] for row in q.all()}


def calculate_working_leave_days(
    db: Session,
    employee: Optional[Employee],
    start_date: datetime.date,
    end_date: datetime.date,
    is_half_day: bool = False,
) -> dict:
    """Calculate working leave days excluding company week-offs and zone-scoped holidays."""
    week_offs = _get_company_week_off_weekdays(db)
    holidays = _get_employee_holiday_dates(db, employee, start_date, end_date)
    calendar_days = max(1, (end_date - start_date).days + 1)

    if is_half_day:
        if start_date.weekday() in week_offs:
            return {"working_days": 0.0, "calendar_days": 1, "week_off_count": 1, "holiday_count": 0}
        if start_date in holidays:
            return {"working_days": 0.0, "calendar_days": 1, "week_off_count": 0, "holiday_count": 1}
        return {"working_days": 0.5, "calendar_days": 1, "week_off_count": 0, "holiday_count": 0}

    working_days = 0
    week_off_count = 0
    holiday_count = 0
    cur = start_date
    while cur <= end_date:
        if cur.weekday() in week_offs:
            week_off_count += 1
        elif cur in holidays:
            holiday_count += 1
        else:
            working_days += 1
        cur += datetime.timedelta(days=1)

    return {
        "working_days": float(working_days),
        "calendar_days": calendar_days,
        "week_off_count": week_off_count,
        "holiday_count": holiday_count,
    }


def reconcile_leaves_for_new_holiday(
    db: Session,
    holiday: Any,
    background_tasks: Optional[BackgroundTasks] = None,
) -> int:
    """
    When a non-optional CompanyHoliday is declared, recalculate any overlapping pending/approved leaves.
    If approved leaves had days deducted for that holiday, refund them back to LeaveBalance and notify.
    """
    from app.models.audit import AuditLog
    from app.services.notification_service import notify_user

    if getattr(holiday, "is_optional", False):
        return 0

    overlapping = (
        db.query(LeaveApplication)
        .filter(
            LeaveApplication.status.in_(["pending", "approved"]),
            LeaveApplication.start_date <= holiday.date,
            LeaveApplication.end_date >= holiday.date,
        )
        .all()
    )

    adjusted_count = 0
    for leave in overlapping:
        emp = leave.employee
        if not emp:
            continue
        if holiday.zone_id is not None and emp.zone_id != holiday.zone_id:
            continue

        old_days = float(leave.total_days or 0.0)
        calc = calculate_working_leave_days(
            db,
            emp,
            leave.start_date,
            leave.end_date,
            bool(leave.is_half_day and leave.start_date == leave.end_date),
        )
        new_days = calc["working_days"]
        if new_days >= old_days:
            continue

        refund = round(old_days - new_days, 2)
        was_approved = leave.status == "approved"
        leave.total_days = new_days
        if new_days <= 0:
            leave.status = "cancelled"

        if was_approved and refund > 0:
            bal = (
                db.query(LeaveBalance)
                .filter(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type_id == leave.leave_type_id,
                    LeaveBalance.year == leave.start_date.year,
                )
                .first()
            )
            if bal:
                bal.used_days = max(0.0, round((bal.used_days or 0.0) - refund, 2))

            db.add(
                AuditLog(
                    actor_email="system@hrms",
                    action="LEAVE_HOLIDAY_REFUND",
                    entity="LeaveApplication",
                    entity_id=leave.id,
                    old_value=f"{old_days} days",
                    new_value=f"{new_days} days (refunded {refund} due to holiday '{holiday.name}' on {holiday.date})",
                )
            )
            notify_user(
                db=db,
                user_id=emp.id,
                title="Leave Balance Refunded (Company Holiday)",
                message=(
                    f"{refund} day(s) of your approved leave ({leave.start_date} to {leave.end_date}) "
                    f"were added back because {holiday.name} ({holiday.date}) was declared a company holiday."
                ),
                category="leave",
                target_url="/leaves",
                mobile_route="/(app)/leaves",
                background_tasks=background_tasks,
            )

        adjusted_count += 1

    if adjusted_count > 0:
        db.commit()
    return adjusted_count


@router.get("/preview-days")
async def preview_leave_days_web(
    start_date: str,
    end_date: str,
    is_half_day: bool = False,
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    try:
        s_date = datetime.datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
        e_date = datetime.datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format.")
    if s_date > e_date:
        raise HTTPException(status_code=400, detail="Start date cannot be after end date.")
    target_emp = current_user
    if employee_id and employee_id != current_user.id:
        found = db.query(Employee).filter(Employee.id == employee_id).first()
        if not found:
            raise HTTPException(status_code=404, detail="Employee not found.")
        if not can_access_subordinate(current_user, found):
            raise HTTPException(status_code=403, detail="Not authorized to preview leave days for this employee.")
        target_emp = found
    return calculate_working_leave_days(
        db, target_emp, s_date, e_date, is_half_day if s_date == e_date else False
    )


def _is_opposite_half_day(
    existing_is_half: bool,
    existing_session: Optional[str],
    existing_start: datetime.date,
    existing_end: datetime.date,
    new_is_half: bool,
    new_session: Optional[str],
    new_start: datetime.date,
    new_end: datetime.date,
) -> bool:
    """Allow two half-day requests on the same single day if they cover opposite sessions."""
    return (
        bool(existing_is_half)
        and bool(new_is_half)
        and existing_start == existing_end == new_start == new_end
        and bool(existing_session)
        and bool(new_session)
        and existing_session != new_session
    )


def check_request_date_conflicts(
    db: Session,
    employee_id: int,
    start_date: datetime.date,
    end_date: datetime.date,
    is_half_day: bool = False,
    half_day_session: Optional[str] = None,
    request_kind: str = "leave",
) -> Optional[str]:
    """
    Validate that the requested date range does not overlap an existing pending/approved
    LeaveApplication or WfhRequest for the employee (allowing opposite half-day sessions).
    Returns a human-readable conflict error message if blocked, or None if clear.
    """
    leave_overlaps = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.leave_type))
        .filter(
            LeaveApplication.employee_id == employee_id,
            LeaveApplication.status.in_(["pending", "approved"]),
            LeaveApplication.start_date <= end_date,
            LeaveApplication.end_date >= start_date,
        )
        .all()
    )
    for app in leave_overlaps:
        if _is_opposite_half_day(
            app.is_half_day,
            app.half_day_session,
            app.start_date,
            app.end_date,
            is_half_day,
            half_day_session,
            start_date,
            end_date,
        ):
            continue
        type_label = app.leave_type.name if app.leave_type else "Leave"
        date_label = (
            str(app.start_date)
            if app.start_date == app.end_date
            else f"{app.start_date} to {app.end_date}"
        )
        if request_kind == "wfh":
            return (
                f"You already have a {app.status} {type_label} application ({date_label}). "
                "Cannot request WFH on the same date."
            )
        return f"An overlapping {app.status} {type_label} application ({date_label}) already exists."

    wfh_overlaps = (
        db.query(WfhRequest)
        .filter(
            WfhRequest.employee_id == employee_id,
            WfhRequest.status.in_(["pending", "approved"]),
            WfhRequest.start_date <= end_date,
            WfhRequest.end_date >= start_date,
        )
        .all()
    )
    for wfh in wfh_overlaps:
        if _is_opposite_half_day(
            wfh.is_half_day,
            wfh.half_day_session,
            wfh.start_date,
            wfh.end_date,
            is_half_day,
            half_day_session,
            start_date,
            end_date,
        ):
            continue
        date_label = (
            str(wfh.start_date)
            if wfh.start_date == wfh.end_date
            else f"{wfh.start_date} to {wfh.end_date}"
        )
        if request_kind == "leave":
            return (
                f"You already have a {wfh.status} WFH request ({date_label}). "
                "Cannot apply for Leave on the same date."
            )
        return f"An overlapping {wfh.status} WFH request ({date_label}) already exists."

    return None


def bulk_get_team_leave_profiles(db: Session, team_members: List[Employee], current_year: int) -> List[dict]:
    """
    Optimized bulk fetcher for team member leave quotas and balances.
    Retrieves all LeaveBalance and related LeaveType records in a single joined query
    to eliminate N+1 queries across the entire staff roster.
    """
    if not team_members:
        return []

    emp_ids = [m.id for m in team_members]
    balances = (
        db.query(LeaveBalance)
        .options(joinedload(LeaveBalance.leave_type))
        .filter(
            LeaveBalance.employee_id.in_(emp_ids),
            LeaveBalance.year == current_year,
        )
        .all()
    )
    bals_by_emp = defaultdict(list)
    for b in balances:
        if b.leave_type and b.leave_type.is_active:
            bals_by_emp[b.employee_id].append(b)

    # Bulk aggregate WFH utilization stats for current_year in a single fast query
    wfh_records = (
        db.query(
            WfhRequest.employee_id,
            WfhRequest.status,
            extract("month", WfhRequest.start_date).label("start_month"),
            func.sum(WfhRequest.total_days).label("sum_days")
        )
        .filter(
            WfhRequest.employee_id.in_(emp_ids),
            extract("year", WfhRequest.start_date) == current_year,
            WfhRequest.status.in_(["approved", "pending"])
        )
        .group_by(
            WfhRequest.employee_id,
            WfhRequest.status,
            extract("month", WfhRequest.start_date)
        )
        .all()
    )

    wfh_by_emp = defaultdict(lambda: {"used_year": 0.0, "used_month": 0.0, "pending": 0.0})
    curr_month = get_ist_today().month
    for r in wfh_records:
        e_id = r.employee_id
        st = r.status
        m_int = int(r.start_month) if r.start_month else 0
        d_val = float(r.sum_days or 0.0)
        if st == "approved":
            wfh_by_emp[e_id]["used_year"] += d_val
            if m_int == curr_month:
                wfh_by_emp[e_id]["used_month"] += d_val
        elif st == "pending":
            wfh_by_emp[e_id]["pending"] += d_val

    profiles = []
    missing_emp_ids = []
    for member in team_members:
        m_bals = bals_by_emp.get(member.id, [])
        w_stats = wfh_by_emp[member.id]
        if not m_bals:
            missing_emp_ids.append(member.id)
        else:
            profiles.append({
                "employee": member,
                "balances": m_bals,
                "total_allocated": sum(b.total_allocated for b in m_bals),
                "total_used": sum(b.used_days for b in m_bals),
                "total_pending": sum(b.pending_days for b in m_bals),
                "total_remaining": sum(b.remaining_days for b in m_bals),
                "wfh_used_year": round(w_stats["used_year"], 1),
                "wfh_used_month": round(w_stats["used_month"], 1),
                "wfh_pending": round(w_stats["pending"], 1),
            })

    # Only run full initialization for members that do not have balance rows at all
    for emp_id in missing_emp_ids:
        member = next((m for m in team_members if m.id == emp_id), None)
        if member:
            m_bals = ensure_employee_leave_balances(db, member.id, current_year)
            w_stats = wfh_by_emp[member.id]
            profiles.append({
                "employee": member,
                "balances": m_bals,
                "total_allocated": sum(b.total_allocated for b in m_bals),
                "total_used": sum(b.used_days for b in m_bals),
                "total_pending": sum(b.pending_days for b in m_bals),
                "total_remaining": sum(b.remaining_days for b in m_bals),
                "wfh_used_year": round(w_stats["used_year"], 1),
                "wfh_used_month": round(w_stats["used_month"], 1),
                "wfh_pending": round(w_stats["pending"], 1),
            })

    return profiles


@router.get("", response_class=HTMLResponse)
@router.get("/", response_class=HTMLResponse)
async def leaves_dashboard(
    request: Request,
    scope: Optional[str] = None,
    tab: Optional[str] = None,
    page: Optional[int] = 1,
    page_size: Optional[int] = 15,
    status_filter: Optional[str] = None,
    role: Optional[str] = None,
    department_id: Optional[str] = None,
    type_filter: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[str] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    current_year = year if (year and year > 0) else get_ist_today().year
    is_higher_role = current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]
    department_id = int(department_id) if (department_id and str(department_id).strip().isdigit()) else None
    filter_date_obj = None
    if date and date.strip():
        try:
            filter_date_obj = datetime.date.fromisoformat(date.strip())
        except ValueError:
            filter_date_obj = None

    def _apply_period_filter(qry, model):
        if filter_date_obj:
            return qry.filter(
                model.start_date <= filter_date_obj,
                model.end_date >= filter_date_obj,
            )
        if month and 1 <= month <= 12:
            import calendar as _cal
            sel_yr = year if (year and year > 0) else current_year
            _, last_day = _cal.monthrange(sel_yr, month)
            return qry.filter(
                model.start_date <= datetime.date(sel_yr, month, last_day),
                model.end_date >= datetime.date(sel_yr, month, 1),
            )
        if year and year > 0:
            return qry.filter(extract("year", model.start_date) == year)
        return qry
    if not is_higher_role:
        selected_scope = "my"
    elif current_user.role in ["super_admin", "admin"]:
        selected_scope = "team"
    else:
        selected_scope = "my" if scope == "my" else "team"

    if not tab:
        if selected_scope == "team":
            tab = "approvals"
        else:
            tab = "my_leaves"
    
    # 0. Auto-lapse any pending leave/wfh requests whose start_date < today
    auto_lapse_pending_requests(db)

    # 1. Ensure user's own balances are initialized (gender filtered)
    my_balances = ensure_employee_leave_balances(db, current_user.id, current_year)
    
    # 2. Query user's own leave applications (scoped to selected policy year with SQL pagination)
    my_leaves_query = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.leave_type))
        .filter(
            LeaveApplication.employee_id == current_user.id,
            or_(
                extract("year", LeaveApplication.start_date) == current_year,
                extract("year", LeaveApplication.created_at) == current_year,
            )
        )
    )
    if tab == "my_leaves" or not tab:
        if q and q.strip():
            sq = f"%{q.strip().lower()}%"
            my_leaves_query = my_leaves_query.join(LeaveType, LeaveApplication.leave_type_id == LeaveType.id).filter(
                or_(
                    LeaveType.name.ilike(sq),
                    LeaveType.code.ilike(sq),
                    LeaveApplication.reason.ilike(sq),
                    cast(LeaveApplication.start_date, String).ilike(sq),
                    cast(LeaveApplication.end_date, String).ilike(sq),
                )
            )
        if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
            my_leaves_query = my_leaves_query.filter(LeaveApplication.status == status_filter.strip().lower())
        my_leaves_query = _apply_period_filter(my_leaves_query, LeaveApplication)

    my_leaves_query = my_leaves_query.order_by(LeaveApplication.created_at.desc())
    my_leaves_page = paginate_query(my_leaves_query, page=page if tab == "my_leaves" else 1, page_size=page_size)
    my_leaves = my_leaves_page.items

    # 3. Query user's own WFH requests (scoped to selected policy year with SQL pagination)
    my_wfh_query = (
        db.query(WfhRequest)
        .filter(
            WfhRequest.employee_id == current_user.id,
            or_(
                extract("year", WfhRequest.start_date) == current_year,
                extract("year", WfhRequest.created_at) == current_year,
            )
        )
    )
    if tab == "my_wfh":
        if q and q.strip():
            sq = f"%{q.strip().lower()}%"
            my_wfh_query = my_wfh_query.filter(
                or_(
                    WfhRequest.reason.ilike(sq),
                    cast(WfhRequest.start_date, String).ilike(sq),
                    cast(WfhRequest.end_date, String).ilike(sq),
                )
            )
        if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
            my_wfh_query = my_wfh_query.filter(WfhRequest.status == status_filter.strip().lower())
        my_wfh_query = _apply_period_filter(my_wfh_query, WfhRequest)

    my_wfh_query = my_wfh_query.order_by(WfhRequest.created_at.desc())
    my_wfh_page = paginate_query(my_wfh_query, page=page if tab == "my_wfh" else 1, page_size=page_size)
    my_wfh = my_wfh_page.items

    # 4. Approvals and Team Management (for Super Admin, Admins, HRs, & Managers)
    is_approver = current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]
    pending_leaves = []
    pending_wfh = []
    team_members = []
    
    # Applicable leave types for current user dropdown
    all_leave_types = db.query(LeaveType).filter(LeaveType.is_active == True).order_by(LeaveType.id.asc()).all()
    applicable_leave_types = [
        lt for lt in all_leave_types
        if is_leave_type_applicable(lt, current_user.gender)
    ]
    all_departments = db.query(Department).order_by(Department.name.asc()).all()

    if is_approver:
        if current_user.role == "super_admin":
            # Super Admin sees all pending requests from all non-super-admin employees
            team_members = db.query(Employee).filter(Employee.is_active == True, Employee.role != "super_admin").all()
            pending_leaves = (
                db.query(LeaveApplication)
                .join(Employee, LeaveApplication.employee_id == Employee.id)
                .filter(LeaveApplication.status == "pending", Employee.role != "super_admin")
                .order_by(LeaveApplication.created_at.asc())
                .all()
            )
            pending_wfh = (
                db.query(WfhRequest)
                .join(Employee, WfhRequest.employee_id == Employee.id)
                .filter(WfhRequest.status == "pending", Employee.role != "super_admin")
                .order_by(WfhRequest.created_at.asc())
                .all()
            )
        elif current_user.role == "admin":
            # Admins see all pending requests from HR, Managers, Employees, Interns
            team_members = db.query(Employee).filter(
                Employee.is_active == True,
                Employee.role.notin_(["super_admin", "admin"])
            ).all()
            pending_leaves = (
                db.query(LeaveApplication)
                .join(Employee, LeaveApplication.employee_id == Employee.id)
                .filter(
                    LeaveApplication.status == "pending",
                    Employee.role.notin_(["super_admin", "admin"])
                )
                .order_by(LeaveApplication.created_at.asc())
                .all()
            )
            pending_wfh = (
                db.query(WfhRequest)
                .join(Employee, WfhRequest.employee_id == Employee.id)
                .filter(
                    WfhRequest.status == "pending",
                    Employee.role.notin_(["super_admin", "admin"])
                )
                .order_by(WfhRequest.created_at.asc())
                .all()
            )
        elif current_user.role in ["hr", "hr_admin", "manager"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            tm_query = apply_subordinate_scope_filter(
                db.query(Employee).filter(Employee.is_active == True, Employee.id != current_user.id),
                current_user,
                Employee,
            )
            team_members = tm_query.all()
            team_emp_ids = [e.id for e in team_members]

            pl_query = apply_subordinate_scope_filter(
                db.query(LeaveApplication)
                .join(Employee, LeaveApplication.employee_id == Employee.id)
                .filter(LeaveApplication.status == "pending", LeaveApplication.employee_id != current_user.id),
                current_user,
                Employee,
            )
            pending_leaves = pl_query.order_by(LeaveApplication.created_at.asc()).all()

            pw_query = apply_subordinate_scope_filter(
                db.query(WfhRequest)
                .join(Employee, WfhRequest.employee_id == Employee.id)
                .filter(WfhRequest.status == "pending", WfhRequest.employee_id != current_user.id),
                current_user,
                Employee,
            )
            pending_wfh = pw_query.order_by(WfhRequest.created_at.asc()).all()

    # 5. Team WFH & Leave Calendar / Today's Off (Approvers/Management Only)
    today = get_ist_today()
    active_today_wfh = []
    active_today_leaves = []
    if is_approver:
        if current_user.role == "manager":
            active_today_wfh = (
                db.query(WfhRequest)
                .filter(
                    WfhRequest.employee_id.in_(team_emp_ids),
                    WfhRequest.status == "approved",
                    WfhRequest.start_date <= today,
                    WfhRequest.end_date >= today,
                )
                .all()
            )
            active_today_leaves = (
                db.query(LeaveApplication)
                .filter(
                    LeaveApplication.employee_id.in_(team_emp_ids),
                    LeaveApplication.status == "approved",
                    LeaveApplication.start_date <= today,
                    LeaveApplication.end_date >= today,
                )
                .all()
            )
        elif current_user.role in ["hr", "hr_admin"] and getattr(current_user, "hr_zone_scope", "all_zones") == "zone_only" and current_user.zone_id:
            from app.utils.permissions import apply_subordinate_scope_filter

            active_today_wfh = (
                apply_subordinate_scope_filter(
                    db.query(WfhRequest).join(Employee, WfhRequest.employee_id == Employee.id),
                    current_user,
                    Employee,
                )
                .filter(
                    WfhRequest.status == "approved",
                    WfhRequest.start_date <= today,
                    WfhRequest.end_date >= today,
                )
                .all()
            )
            active_today_leaves = (
                apply_subordinate_scope_filter(
                    db.query(LeaveApplication).join(Employee, LeaveApplication.employee_id == Employee.id),
                    current_user,
                    Employee,
                )
                .filter(
                    LeaveApplication.status == "approved",
                    LeaveApplication.start_date <= today,
                    LeaveApplication.end_date >= today,
                )
                .all()
            )
        else:
            active_today_wfh = (
                db.query(WfhRequest)
                .filter(
                    WfhRequest.status == "approved",
                    WfhRequest.start_date <= today,
                    WfhRequest.end_date >= today,
                )
                .all()
            )
            active_today_leaves = (
                db.query(LeaveApplication)
                .filter(
                    LeaveApplication.status == "approved",
                    LeaveApplication.start_date <= today,
                    LeaveApplication.end_date >= today,
                )
                .all()
            )

    # 6. Team Member Leave Profiles & Balances for Approvers (Single Bulk Joined Query)
    all_team_leave_profiles = []
    if is_approver and team_members:
        all_team_leave_profiles = bulk_get_team_leave_profiles(db, team_members, current_year)
        if tab == "team_balances":
            if q and q.strip():
                sq = q.strip().lower()
                all_team_leave_profiles = [
                    p for p in all_team_leave_profiles
                    if sq in (p["employee"].name or "").lower()
                    or sq in (p["employee"].email or "").lower()
                    or sq in (getattr(p["employee"].department, "name", str(p["employee"].department or "")) or "").lower()
                    or sq in (str(getattr(p["employee"], "code", "")) or "").lower()
                ]
            if department_id:
                all_team_leave_profiles = [
                    p for p in all_team_leave_profiles
                    if p["employee"].department_id == department_id
                ]
            if role and role.strip() and role.strip() != "all":
                all_team_leave_profiles = [
                    p for p in all_team_leave_profiles
                    if p["employee"].role == role.strip()
                ]

    team_balances_page = paginate_list(
        all_team_leave_profiles,
        page=page if tab == "team_balances" else 1,
        page_size=page_size
    )
    team_leave_profiles = team_balances_page.items

    # 7. Team Records History Ledger (Subordinates' Leaves & WFH)
    all_team_history_records = []
    total_team_taken_days = 0.0
    team_history_page = None

    if is_approver:
        include_leaves = type_filter is None or type_filter.strip().lower() in ["all", "leave", "leaves"]
        include_wfh = type_filter is None or type_filter.strip().lower() in ["all", "wfh"]

        if include_leaves:
            hist_leave_q = (
                db.query(LeaveApplication)
                .options(
                    joinedload(LeaveApplication.employee).joinedload(Employee.department),
                    joinedload(LeaveApplication.employee).joinedload(Employee.zone),
                    joinedload(LeaveApplication.reviewed_by),
                    joinedload(LeaveApplication.leave_type),
                )
                .join(Employee, LeaveApplication.employee_id == Employee.id)
                .filter(LeaveApplication.employee_id != current_user.id)
            )

            if current_user.role in ["manager", "hr", "hr_admin"]:
                from app.utils.permissions import apply_subordinate_scope_filter

                hist_leave_q = apply_subordinate_scope_filter(hist_leave_q, current_user, Employee)
            else:
                if current_user.role != "super_admin":
                    hist_leave_q = hist_leave_q.filter(Employee.role != "super_admin")

            if department_id:
                hist_leave_q = hist_leave_q.filter(Employee.department_id == department_id)
            if role and role.strip() and role.strip() != "all":
                hist_leave_q = hist_leave_q.filter(Employee.role == role.strip())
            hist_leave_q = _apply_period_filter(hist_leave_q, LeaveApplication)
            if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
                hist_leave_q = hist_leave_q.filter(LeaveApplication.status == status_filter.strip().lower())
            if q and q.strip():
                sq_raw = q.strip().lower()
                sq = f"%{sq_raw}%"
                sq_num = sq_raw.lstrip("#").lstrip("0")
                conds = [
                    Employee.name.ilike(sq),
                    Employee.email.ilike(sq),
                    LeaveApplication.reason.ilike(sq),
                    cast(Employee.id, String).ilike(sq),
                ]
                if sq_num and sq_num.isdigit():
                    conds.append(Employee.id == int(sq_num))
                hist_leave_q = hist_leave_q.filter(or_(*conds))

            for l in hist_leave_q.all():
                all_team_history_records.append({
                    "id": l.id,
                    "kind": "leave",
                    "employee": l.employee,
                    "leave_type": l.leave_type,
                    "start_date": l.start_date,
                    "end_date": l.end_date,
                    "total_days": l.total_days,
                    "is_half_day": l.is_half_day,
                    "half_day_session": l.half_day_session,
                    "reason": l.reason,
                    "status": l.status,
                    "is_direct_allocation": False,
                    "reviewed_by": l.reviewed_by,
                    "reviewed_at": l.reviewed_at,
                    "rejection_reason": l.rejection_reason,
                    "created_at": l.created_at,
                })

        if include_wfh:
            hist_wfh_q = (
                db.query(WfhRequest)
                .options(
                    joinedload(WfhRequest.employee).joinedload(Employee.department),
                    joinedload(WfhRequest.employee).joinedload(Employee.zone),
                    joinedload(WfhRequest.reviewed_by),
                )
                .join(Employee, WfhRequest.employee_id == Employee.id)
                .filter(WfhRequest.employee_id != current_user.id)
            )

            if current_user.role in ["manager", "hr", "hr_admin"]:
                from app.utils.permissions import apply_subordinate_scope_filter

                hist_wfh_q = apply_subordinate_scope_filter(hist_wfh_q, current_user, Employee)
            else:
                if current_user.role != "super_admin":
                    hist_wfh_q = hist_wfh_q.filter(Employee.role != "super_admin")

            if department_id:
                hist_wfh_q = hist_wfh_q.filter(Employee.department_id == department_id)
            if role and role.strip() and role.strip() != "all":
                hist_wfh_q = hist_wfh_q.filter(Employee.role == role.strip())
            hist_wfh_q = _apply_period_filter(hist_wfh_q, WfhRequest)
            if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
                hist_wfh_q = hist_wfh_q.filter(WfhRequest.status == status_filter.strip().lower())
            if q and q.strip():
                sq_raw = q.strip().lower()
                sq = f"%{sq_raw}%"
                sq_num = sq_raw.lstrip("#").lstrip("0")
                conds = [
                    Employee.name.ilike(sq),
                    Employee.email.ilike(sq),
                    WfhRequest.reason.ilike(sq),
                    cast(Employee.id, String).ilike(sq),
                ]
                if sq_num and sq_num.isdigit():
                    conds.append(Employee.id == int(sq_num))
                hist_wfh_q = hist_wfh_q.filter(or_(*conds))

            for w in hist_wfh_q.all():
                all_team_history_records.append({
                    "id": w.id,
                    "kind": "wfh",
                    "employee": w.employee,
                    "leave_type": None,
                    "start_date": w.start_date,
                    "end_date": w.end_date,
                    "total_days": w.total_days,
                    "is_half_day": w.is_half_day,
                    "half_day_session": w.half_day_session,
                    "reason": w.reason,
                    "status": w.status,
                    "is_direct_allocation": w.is_direct_allocation,
                    "reviewed_by": w.reviewed_by,
                    "reviewed_at": w.reviewed_at,
                    "rejection_reason": w.rejection_reason,
                    "created_at": w.created_at,
                })

        total_team_taken_days = sum(item["total_days"] for item in all_team_history_records if item["status"] == "approved")

        all_team_history_records.sort(
            key=lambda x: (
                x["start_date"] or datetime.date.min,
                x["created_at"].replace(tzinfo=None) if x["created_at"] else datetime.datetime.min
            ),
            reverse=True
        )

        team_history_page = paginate_list(
            all_team_history_records,
            page=page if tab == "team_history" else 1,
            page_size=page_size or 20
        )
        if team_history_page and team_history_page.items:
            hist_conflicts = get_leave_work_conflicts(db, team_history_page.items)
            for item in team_history_page.items:
                if item.get("kind") == "leave":
                    c_dates = hist_conflicts.get(item["id"], [])
                    item["has_work_conflict"] = bool(c_dates)
                    item["conflict_dates"] = c_dates
                else:
                    item["has_work_conflict"] = False
                    item["conflict_dates"] = []

    context = {
        "user": current_user,
        "is_higher_role": is_higher_role,
        "selected_scope": selected_scope,
        "selected_role": role or "all",
        "selected_dept_id": department_id,
        "selected_type": type_filter or "all",
        "selected_date": date or "",
        "selected_month": month or 0,
        "filter_year": year or 0,
        "available_years": list(range(get_ist_today().year, get_ist_today().year - 4, -1)),
        "tab": tab,
        "selected_year": current_year,
        "leave_types": applicable_leave_types,
        "all_leave_types": all_leave_types,
        "all_departments": all_departments,
        "my_balances": my_balances,
        "my_leaves": my_leaves,
        "my_leaves_page": my_leaves_page,
        "my_wfh": my_wfh,
        "my_wfh_page": my_wfh_page,
        "is_approver": is_approver,
        "pending_leaves": pending_leaves,
        "pending_wfh": pending_wfh,
        "team_members": team_members,
        "team_leave_profiles": team_leave_profiles,
        "team_balances_page": team_balances_page,
        "total_team_profiles_count": len(all_team_leave_profiles),
        "team_history_items": team_history_page.items if team_history_page else [],
        "team_history_page": team_history_page,
        "total_team_history_count": len(all_team_history_records),
        "total_team_taken_days": round(total_team_taken_days, 1),
        "active_today_wfh": active_today_wfh,
        "active_today_leaves": active_today_leaves,
        "today": today,
        "q": q or "",
        "status_filter": status_filter or "all",
    }

    if request.headers.get("HX-Request"):
        if tab == "my_leaves":
            return templates.TemplateResponse(request, "leaves/partials/_my_leaves_table.html", context)
        elif tab == "my_wfh":
            return templates.TemplateResponse(request, "leaves/partials/_my_wfh_table.html", context)
        elif tab == "team_history":
            return templates.TemplateResponse(request, "leaves/partials/_team_history_table.html", context)
        elif tab == "team_balances":
            return templates.TemplateResponse(request, "leaves/partials/_team_balances_table.html", context)
        return templates.TemplateResponse(request, "leaves/partials/_content.html", context)

    return templates.TemplateResponse(request, "leaves/index.html", context)


@router.post("/apply")
async def apply_leave(
    request: Request,
    background_tasks: BackgroundTasks,
    leave_type_id: int = Form(...),
    start_date: str = Form(...),
    end_date: str = Form(...),
    is_half_day: bool = Form(False),
    half_day_session: Optional[str] = Form(None),
    reason: str = Form(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    if current_user.role == "super_admin":
        return flash_redirect(
            url="/leaves",
            message="Super Admin accounts are exempt from submitting personal leave applications.",
            category="error",
        )

    # Auto-lapse any past pending requests
    auto_lapse_pending_requests(db)

    try:
        s_date = datetime.datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
        e_date = datetime.datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        return flash_redirect(
            url="/leaves",
            message="Invalid date format. Please select valid dates.",
            category="error",
        )

    if s_date < get_ist_today():
        return flash_redirect(
            url="/leaves",
            message="Past dates cannot be selected. Start date must be today or later.",
            category="error",
        )

    if s_date > e_date:
        return flash_redirect(
            url="/leaves",
            message="Start date cannot be later than end date.",
            category="error",
        )

    leave_type = db.query(LeaveType).filter(LeaveType.id == leave_type_id, LeaveType.is_active == True).first()
    if not leave_type:
        return flash_redirect(
            url="/leaves",
            message="Selected leave type is invalid or inactive.",
            category="error",
        )

    # Gender-specific eligibility check
    if not is_leave_type_applicable(leave_type, current_user.gender):
        if getattr(leave_type, "applicable_gender", "all") == "female" or leave_type.code == "ML":
            err_msg = "Maternity leave is applicable for female employees only."
        elif getattr(leave_type, "applicable_gender", "all") == "male" or leave_type.code == "PL_PAT":
            err_msg = "Paternity leave is applicable for male employees only."
        else:
            err_msg = f"{leave_type.name} is not applicable for your profile."
        return flash_redirect(
            url="/leaves",
            message=err_msg,
            category="error",
        )

    calc = calculate_working_leave_days(db, current_user, s_date, e_date, is_half_day if s_date == e_date else False)
    total_days = calc["working_days"]
    if total_days <= 0:
        return flash_redirect(
            url="/leaves",
            message="Selected dates fall only on week-offs or declared company holidays. No leave days needed.",
            category="error",
        )
    year = s_date.year

    # Ensure balance record
    ensure_employee_leave_balances(db, current_user.id, year)
    balance = (
        db.query(LeaveBalance)
        .filter(
            LeaveBalance.employee_id == current_user.id,
            LeaveBalance.leave_type_id == leave_type.id,
            LeaveBalance.year == year,
        )
        .first()
    )

    # Strict Quota Enforcement
    is_lwp_unlimited = (leave_type.code == "LWP" and not leave_type.is_paid and leave_type.default_days_per_year == 0.0 and (balance.total_allocated if balance else 0.0) == 0.0)
    
    if not is_lwp_unlimited:
        avail_days = balance.remaining_days if balance else 0.0
        if avail_days < total_days:
            err_msg = f"Insufficient leave balance for {leave_type.name}. You have {avail_days:g} day(s) remaining in your quota, but requested {total_days:g} day(s)."
            return flash_redirect(
                url="/leaves",
                message=err_msg,
                category="error",
            )

    effective_half_day = bool(is_half_day and s_date == e_date)

    # Check overlapping pending or approved leave or WFH requests
    conflict_msg = check_request_date_conflicts(
        db=db,
        employee_id=current_user.id,
        start_date=s_date,
        end_date=e_date,
        is_half_day=effective_half_day,
        half_day_session=half_day_session if effective_half_day else None,
        request_kind="leave",
    )
    if conflict_msg:
        return flash_redirect(
            url="/leaves",
            message=conflict_msg,
            category="error",
        )

    application = LeaveApplication(
        employee_id=current_user.id,
        leave_type_id=leave_type.id,
        start_date=s_date,
        end_date=e_date,
        total_days=total_days,
        is_half_day=effective_half_day,
        half_day_session=half_day_session if effective_half_day else None,
        reason=reason.strip(),
        status="pending",
    )
    db.add(application)

    if balance:
        balance.pending_days += total_days

    db.commit()

    # Optional Email Notification in Background
    date_str = str(s_date) if s_date == e_date else f"{s_date} to {e_date}"
    background_tasks.add_task(
        send_leave_status_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        leave_type_name=leave_type.name,
        start_date=str(s_date),
        end_date=str(e_date),
        total_days=total_days,
        status="applied",
        reason=reason.strip(),
    )
    notify_leave_applied(db, current_user, "leave", s_date, e_date, background_tasks)

    return flash_redirect(
        url="/leaves",
        message=f"Leave application for {total_days} day(s) submitted successfully.",
        category="success",
    )


@router.post("/{application_id}/approve")
async def approve_leave(
    application_id: int,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    app = db.query(LeaveApplication).filter(LeaveApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Leave application not found")

    today = get_ist_today()
    if app.status != "pending" or app.start_date < today:
        if app.status == "lapsed" or app.start_date < today:
            if app.status == "pending":
                auto_lapse_pending_requests(db)
            return flash_redirect(
                url="/leaves?tab=approvals",
                message="This leave application has lapsed (scheduled start date has passed) and cannot be approved.",
                category="error",
            )
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This application has already been processed.",
            category="error",
        )

    # 6-Tier Corporate Hierarchy Authorization Enforcement
    if not can_user_approve_request(current_user, app.employee):
        raise HTTPException(status_code=403, detail="Not authorized to approve this request under corporate hierarchy.")

    # Atomic conditional status transition prevents double-approval / double-deduction races
    updated = (
        db.query(LeaveApplication)
        .filter(LeaveApplication.id == application_id, LeaveApplication.status == "pending")
        .update(
            {
                LeaveApplication.status: "approved",
                LeaveApplication.reviewed_by_id: current_user.id,
                LeaveApplication.reviewed_at: get_ist_now(),
            },
            synchronize_session=False,
        )
    )
    if updated != 1:
        db.rollback()
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This application has already been processed.",
            category="error",
        )

    # Update Leave Balance
    year = app.start_date.year
    balance = (
        db.query(LeaveBalance)
        .filter(
            LeaveBalance.employee_id == app.employee_id,
            LeaveBalance.leave_type_id == app.leave_type_id,
            LeaveBalance.year == year,
        )
        .first()
    )
    if balance:
        balance.pending_days = max(0.0, balance.pending_days - app.total_days)
        balance.used_days += app.total_days

    # Audit log
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="LEAVE_APPROVED",
        entity="LeaveApplication",
        entity_id=app.id,
        old_value="pending",
        new_value=f"approved by {current_user.name}",
    )
    db.add(audit)
    db.commit()
    db.refresh(app)

    # Email notification to applicant
    background_tasks.add_task(
        send_leave_status_email,
        to_email=app.employee.email,
        recipient_name=app.employee.name,
        leave_type_name=app.leave_type.name,
        start_date=str(app.start_date),
        end_date=str(app.end_date),
        total_days=app.total_days,
        status="approved",
        reason=app.reason,
    )
    notify_leave_status(db, app.employee_id, "leave", "approved", app.start_date, app.end_date, current_user.name, background_tasks)
    from app.services.payroll_calculator import refresh_draft_payslips_for_date_range
    refresh_draft_payslips_for_date_range(db, app.start_date, app.end_date, employee_id=app.employee_id)

    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"Leave application for {app.employee.name} approved.",
        category="success",
    )


@router.post("/{application_id}/reject")
async def reject_leave(
    application_id: int,
    background_tasks: BackgroundTasks,
    request: Request,
    rejection_reason: str = Form("Application declined by reviewer"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    app = db.query(LeaveApplication).filter(LeaveApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Leave application not found")

    if app.status != "pending":
        if app.status == "lapsed":
            return flash_redirect(
                url="/leaves?tab=approvals",
                message="This leave application has already lapsed.",
                category="error",
            )
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This application has already been processed.",
            category="error",
        )

    # 6-Tier Corporate Hierarchy Authorization Enforcement
    if not can_user_approve_request(current_user, app.employee):
        raise HTTPException(status_code=403, detail="Not authorized to decline this request under corporate hierarchy.")

    # Atomic conditional status transition prevents double-rejection / double-refund races
    updated = (
        db.query(LeaveApplication)
        .filter(LeaveApplication.id == application_id, LeaveApplication.status == "pending")
        .update(
            {
                LeaveApplication.status: "rejected",
                LeaveApplication.rejection_reason: rejection_reason.strip(),
                LeaveApplication.reviewed_by_id: current_user.id,
                LeaveApplication.reviewed_at: get_ist_now(),
            },
            synchronize_session=False,
        )
    )
    if updated != 1:
        db.rollback()
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This application has already been processed.",
            category="error",
        )

    # Revert pending balance
    year = app.start_date.year
    balance = (
        db.query(LeaveBalance)
        .filter(
            LeaveBalance.employee_id == app.employee_id,
            LeaveBalance.leave_type_id == app.leave_type_id,
            LeaveBalance.year == year,
        )
        .first()
    )
    if balance:
        balance.pending_days = max(0.0, balance.pending_days - app.total_days)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="LEAVE_REJECTED",
        entity="LeaveApplication",
        entity_id=app.id,
        old_value="pending",
        new_value=f"rejected: {rejection_reason}",
    )
    db.add(audit)
    db.commit()
    db.refresh(app)

    # Email notification
    background_tasks.add_task(
        send_leave_status_email,
        to_email=app.employee.email,
        recipient_name=app.employee.name,
        leave_type_name=app.leave_type.name,
        start_date=str(app.start_date),
        end_date=str(app.end_date),
        total_days=app.total_days,
        status="rejected",
        reason=app.reason,
        reviewer_remarks=rejection_reason.strip(),
    )
    notify_leave_status(db, app.employee_id, "leave", "rejected", app.start_date, app.end_date, current_user.name, background_tasks)
    from app.services.payroll_calculator import refresh_draft_payslips_for_date_range
    refresh_draft_payslips_for_date_range(db, app.start_date, app.end_date, employee_id=app.employee_id)

    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"Leave application for {app.employee.name} rejected.",
        category="success",
    )


@router.post("/{application_id}/cancel")
async def cancel_leave(
    application_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    app = db.query(LeaveApplication).options(joinedload(LeaveApplication.employee)).filter(LeaveApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Leave application not found")

    can_revoke_past = (
        current_user.role == "super_admin"
        or getattr(current_user, "is_super_admin", False)
        or (
            app.employee is not None
            and app.employee_id != current_user.id
            and can_access_subordinate(current_user, app.employee)
        )
    )

    if app.employee_id != current_user.id and not can_revoke_past:
        raise HTTPException(status_code=403, detail="Not permitted to cancel this request")

    if app.status not in ["pending", "approved"]:
        return flash_redirect(
            url="/leaves",
            message="Only pending or approved leaves can be cancelled.",
            category="error",
        )

    today = get_ist_today()

    if not can_revoke_past:
        if app.start_date < today:
            return flash_redirect(
                url="/leaves",
                message="Past leaves cannot be cancelled by employees because the date has already passed. Please contact HR.",
                category="error",
            )
    else:
        if app.start_date < today:
            finalized_payslip = (
                db.query(Payslip)
                .filter(
                    Payslip.employee_id == app.employee_id,
                    Payslip.month == app.start_date.month,
                    Payslip.year == app.start_date.year,
                    Payslip.status.in_(["finalized", "paid"]),
                )
                .first()
            )
            if finalized_payslip:
                month_name = app.start_date.strftime("%B %Y")
                return flash_redirect(
                    url="/leaves",
                    message=f"Cannot cancel leave for finalized payroll month {month_name}. Reopen the payslip first.",
                    category="error",
                )

    # Atomic conditional transition prevents double-cancellation / double-refund races
    old_status = app.status
    updated = (
        db.query(LeaveApplication)
        .filter(LeaveApplication.id == application_id, LeaveApplication.status == old_status)
        .update({LeaveApplication.status: "cancelled"}, synchronize_session=False)
    )
    if updated != 1:
        db.rollback()
        return flash_redirect(
            url="/leaves",
            message="This leave application was already modified or cancelled.",
            category="error",
        )

    # Revert balances
    year = app.start_date.year
    balance = (
        db.query(LeaveBalance)
        .filter(
            LeaveBalance.employee_id == app.employee_id,
            LeaveBalance.leave_type_id == app.leave_type_id,
            LeaveBalance.year == year,
        )
        .first()
    )

    if balance:
        if old_status == "pending":
            balance.pending_days = max(0.0, balance.pending_days - app.total_days)
        elif old_status == "approved":
            balance.used_days = max(0.0, balance.used_days - app.total_days)

    action_name = "LEAVE_REVOCATION_RETROSPECTIVE" if (can_revoke_past and app.start_date < today) else "LEAVE_CANCELLED"
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action=action_name,
        entity="LeaveApplication",
        entity_id=app.id,
        old_value=old_status,
        new_value=f"Leave application cancelled by {current_user.name} ({current_user.email}). Quota balance reverted.",
    )
    db.add(audit)
    db.commit()
    db.refresh(app)
    if old_status == "approved":
        from app.services.payroll_calculator import refresh_draft_payslips_for_date_range
        refresh_draft_payslips_for_date_range(db, app.start_date, app.end_date, employee_id=app.employee_id)
    if current_user.id != app.employee_id:
        notify_leave_status(db, app.employee_id, "leave", "revoked", app.start_date, app.end_date, current_user.name)

    return flash_redirect(
        url="/leaves",
        message="Leave application cancelled successfully.",
        category="success",
    )


# =========================================================================
# WORK FROM HOME (WFH) APPLICATION & ALLOCATION
# =========================================================================

@router.post("/wfh/apply")
async def apply_wfh(
    request: Request,
    background_tasks: BackgroundTasks,
    start_date: str = Form(...),
    end_date: str = Form(...),
    is_half_day: bool = Form(False),
    half_day_session: Optional[str] = Form(None),
    reason: str = Form(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    if current_user.role == "super_admin":
        return flash_redirect(
            url="/leaves",
            message="Super Admin accounts are exempt from submitting personal WFH requests.",
            category="error",
        )

    # Auto-lapse any past pending requests
    auto_lapse_pending_requests(db)

    try:
        s_date = datetime.datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
        e_date = datetime.datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        return flash_redirect(
            url="/leaves",
            message="Invalid date format. Please select valid dates.",
            category="error",
        )

    if s_date < get_ist_today():
        return flash_redirect(
            url="/leaves",
            message="Past dates cannot be selected. Start date must be today or later.",
            category="error",
        )

    if s_date > e_date:
        return flash_redirect(
            url="/leaves",
            message="Start date cannot be later than end date.",
            category="error",
        )

    effective_wfh_half_day = bool(is_half_day and s_date == e_date)
    total_days = calculate_leave_days(s_date, e_date, effective_wfh_half_day)

    # Check overlapping WFH or Leave requests
    conflict_msg = check_request_date_conflicts(
        db=db,
        employee_id=current_user.id,
        start_date=s_date,
        end_date=e_date,
        is_half_day=effective_wfh_half_day,
        half_day_session=half_day_session if effective_wfh_half_day else None,
        request_kind="wfh",
    )
    if conflict_msg:
        return flash_redirect(
            url="/leaves",
            message=conflict_msg,
            category="error",
        )

    wfh = WfhRequest(
        employee_id=current_user.id,
        start_date=s_date,
        end_date=e_date,
        total_days=total_days,
        is_half_day=effective_wfh_half_day,
        half_day_session=half_day_session if effective_wfh_half_day else None,
        reason=reason.strip(),
        status="pending",
        is_direct_allocation=False,
    )
    db.add(wfh)
    db.commit()
    background_tasks.add_task(
        send_wfh_status_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        start_date=str(s_date),
        end_date=str(e_date),
        total_days=total_days,
        status="applied",
        reason=reason.strip(),
    )
    notify_leave_applied(db, current_user, "wfh", s_date, e_date, background_tasks)

    return flash_redirect(
        url="/leaves",
        message=f"WFH request for {total_days} day(s) submitted successfully.",
        category="success",
    )


@router.post("/wfh/allocate")
async def allocate_wfh(
    request: Request,
    background_tasks: BackgroundTasks,
    start_date: str = Form(...),
    end_date: str = Form(...),
    target_type: str = Form("all"),            # "all", "department", "individual"
    employee_id: Optional[int] = Form(None),
    department_id: Optional[int] = Form(None),
    is_half_day: bool = Form(False),
    half_day_session: Optional[str] = Form(None),
    reason: str = Form("Direct WFH Allocation by Management"),
    send_email: bool = Form(True),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Directly allocates WFH for All Staff, a Department, or an Individual (Instant Auto-Approval)."""
    try:
        s_date = datetime.datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
        e_date = datetime.datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="Invalid date format. Please provide valid dates.",
            category="error",
        )

    if s_date > e_date:
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="Start date cannot be after end date.",
            category="error",
        )

    total_days = calculate_leave_days(s_date, e_date, is_half_day if s_date == e_date else False)

    # 1. Resolve target employees
    target_employees: List[Employee] = []

    if target_type == "individual":
        if not employee_id:
            return flash_redirect(url="/leaves?tab=approvals", message="Please select an employee.", category="error")
        target_emp = db.query(Employee).filter(Employee.id == employee_id, Employee.is_active == True).first()
        if not target_emp:
            return flash_redirect(url="/leaves?tab=approvals", message="Selected employee not found.", category="error")
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import can_access_subordinate

            if not can_access_subordinate(current_user, target_emp):
                raise HTTPException(status_code=403, detail="Not authorized to allocate WFH for this employee.")
        target_employees = [target_emp]

    elif target_type == "department":
        if not department_id:
            return flash_redirect(url="/leaves?tab=approvals", message="Please select a department.", category="error")
        dept_q = db.query(Employee).filter(
            Employee.department_id == department_id,
            Employee.is_active == True,
        )
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            dept_q = apply_subordinate_scope_filter(dept_q, current_user, Employee)
        target_employees = dept_q.all()

    else:  # "all"
        all_q = db.query(Employee).filter(Employee.is_active == True)
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            all_q = apply_subordinate_scope_filter(all_q, current_user, Employee)
        target_employees = all_q.all()

    if not target_employees:
        return flash_redirect(url="/leaves?tab=approvals", message="No active employees found for this selection.", category="error")

    allocated_count = 0
    now_ist = get_ist_now()

    for emp in target_employees:
        # Check if already has overlapping approved WFH
        existing_wfh = db.query(WfhRequest).filter(
            WfhRequest.employee_id == emp.id,
            WfhRequest.status == "approved",
            WfhRequest.start_date <= e_date,
            WfhRequest.end_date >= s_date,
        ).first()

        if existing_wfh:
            continue

        wfh = WfhRequest(
            employee_id=emp.id,
            start_date=s_date,
            end_date=e_date,
            total_days=total_days,
            is_half_day=is_half_day if s_date == e_date else False,
            half_day_session=half_day_session if (is_half_day and s_date == e_date) else None,
            reason=reason.strip(),
            status="approved",
            is_direct_allocation=True,
            reviewed_by_id=current_user.id,
            reviewed_at=now_ist,
        )
        db.add(wfh)
        allocated_count += 1

        if send_email and emp.email:
            background_tasks.add_task(
                send_wfh_status_email,
                to_email=emp.email,
                recipient_name=emp.name,
                start_date=str(s_date),
                end_date=str(e_date),
                total_days=total_days,
                status="allocated",
                reason=reason.strip(),
                reviewer_remarks=f"Allocated by {current_user.name}",
            )

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="WFH_BULK_ALLOCATION",
        entity="WfhRequest",
        entity_id=current_user.id,
        old_value=target_type,
        new_value=f"Allocated WFH to {allocated_count} employee(s) ({s_date} to {e_date}): {reason[:100]}",
    )
    db.add(audit)
    db.commit()

    date_label = str(s_date) if s_date == e_date else f"{s_date} to {e_date}"
    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"WFH allocated to {allocated_count} employee(s) ({date_label}).",
        category="success",
    )


@router.post("/bulk-grant")
async def bulk_grant_leave(
    request: Request,
    background_tasks: BackgroundTasks,
    leave_type_id: int = Form(...),
    start_date: str = Form(...),
    end_date: str = Form(...),
    target_type: str = Form("all"),            # "all", "department", "individual"
    employee_id: Optional[int] = Form(None),
    department_id: Optional[int] = Form(None),
    is_half_day: bool = Form(False),
    half_day_session: Optional[str] = Form(None),
    deduct_quota: bool = Form(False),          # Whether to deduct from leave quota
    reason: str = Form("Direct Leave Grant by Management"),
    send_email: bool = Form(True),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Directly grants and auto-approves a Leave Day/Period for All Staff, a Department, or an Individual."""
    try:
        s_date = datetime.datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
        e_date = datetime.datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
    except ValueError:
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="Invalid date format. Please provide valid dates.",
            category="error",
        )

    if s_date > e_date:
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="Start date cannot be after end date.",
            category="error",
        )

    leave_type = db.query(LeaveType).filter(LeaveType.id == leave_type_id, LeaveType.is_active == True).first()
    if not leave_type:
        return flash_redirect(url="/leaves?tab=approvals", message="Invalid or inactive leave type.", category="error")

    now_ist = get_ist_now()

    # 1. Resolve target employees
    target_employees: List[Employee] = []

    if target_type == "individual":
        if not employee_id:
            return flash_redirect(url="/leaves?tab=approvals", message="Please select an employee.", category="error")
        target_emp = db.query(Employee).filter(Employee.id == employee_id, Employee.is_active == True).first()
        if not target_emp:
            return flash_redirect(url="/leaves?tab=approvals", message="Selected employee not found.", category="error")
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import can_access_subordinate

            if not can_access_subordinate(current_user, target_emp):
                raise HTTPException(status_code=403, detail="Not authorized to grant leave for this employee.")
        target_employees = [target_emp]

    elif target_type == "department":
        if not department_id:
            return flash_redirect(url="/leaves?tab=approvals", message="Please select a department.", category="error")
        dept_q = db.query(Employee).filter(
            Employee.department_id == department_id,
            Employee.is_active == True,
        )
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            dept_q = apply_subordinate_scope_filter(dept_q, current_user, Employee)
        target_employees = dept_q.all()

    else:  # "all"
        all_q = db.query(Employee).filter(Employee.is_active == True)
        if current_user.role in ["manager", "hr", "hr_admin"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            all_q = apply_subordinate_scope_filter(all_q, current_user, Employee)
        target_employees = all_q.all()

    if not target_employees:
        return flash_redirect(url="/leaves?tab=approvals", message="No active employees found for this selection.", category="error")

    granted_count = 0

    for emp in target_employees:
        # Check gender applicability (e.g. skip maternity leave for males)
        if not is_leave_type_applicable(leave_type, emp.gender):
            continue

        emp_days = calculate_working_leave_days(
            db, emp, s_date, e_date, is_half_day if s_date == e_date else False
        )["working_days"]
        if emp_days <= 0:
            continue

        # Check existing approved leave overlap
        existing = db.query(LeaveApplication).filter(
            LeaveApplication.employee_id == emp.id,
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= e_date,
            LeaveApplication.end_date >= s_date,
        ).first()
        if existing:
            continue

        app = LeaveApplication(
            employee_id=emp.id,
            leave_type_id=leave_type.id,
            start_date=s_date,
            end_date=e_date,
            total_days=emp_days,
            is_half_day=is_half_day if s_date == e_date else False,
            half_day_session=half_day_session if (is_half_day and s_date == e_date) else None,
            reason=reason.strip(),
            status="approved",
            reviewed_by_id=current_user.id,
            reviewed_at=now_ist,
        )
        db.add(app)
        granted_count += 1

        if deduct_quota:
            ensure_employee_leave_balances(db, emp.id, s_date.year)
            bal = db.query(LeaveBalance).filter(
                LeaveBalance.employee_id == emp.id,
                LeaveBalance.leave_type_id == leave_type.id,
                LeaveBalance.year == s_date.year,
            ).first()
            if bal:
                bal.used_days += emp_days

        if send_email and emp.email:
            background_tasks.add_task(
                send_leave_status_email,
                to_email=emp.email,
                recipient_name=emp.name,
                leave_type_name=leave_type.name,
                start_date=str(s_date),
                end_date=str(e_date),
                total_days=emp_days,
                status="approved",
                reason=reason.strip(),
                reviewer_remarks=f"Granted by {current_user.name}",
            )

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="LEAVE_BULK_GRANT",
        entity="LeaveApplication",
        entity_id=current_user.id,
        old_value=target_type,
        new_value=f"Granted {leave_type.name} to {granted_count} employee(s) ({s_date} to {e_date}): {reason[:100]}",
    )
    db.add(audit)
    db.commit()

    date_label = str(s_date) if s_date == e_date else f"{s_date} to {e_date}"
    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"{leave_type.name} granted to {granted_count} employee(s) ({date_label}).",
        category="success",
    )


@router.post("/balances/bulk-allocate")
async def bulk_allocate_quota(
    request: Request,
    leave_type_id: int = Form(...),
    year: int = Form(...),
    target_type: str = Form("all"),            # "all", "department"
    department_id: Optional[int] = Form(None),
    allocation_mode: str = Form("set_fixed"),  # "set_fixed" or "add_bonus"
    days: float = Form(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Bulk sets or updates annual leave quota balances for All Staff or a Department (Admin Only)."""
    leave_type = db.query(LeaveType).filter(LeaveType.id == leave_type_id, LeaveType.is_active == True).first()
    if not leave_type:
        return flash_redirect(url="/leaves", message="Invalid or inactive leave type.", category="error")

    if days < 0:
        return flash_redirect(url="/leaves", message="Days cannot be negative.", category="error")

    target_q = db.query(Employee).filter(Employee.is_active == True)
    if current_user.role != "super_admin" and not getattr(current_user, "is_super_admin", False):
        target_q = apply_subordinate_scope_filter(target_q, current_user, Employee)

    if target_type == "department":
        if not department_id:
            return flash_redirect(url="/leaves?tab=team_balances", message="Please select a department.", category="error")
        target_employees = target_q.filter(Employee.department_id == department_id).all()
    else:
        target_employees = target_q.all()

    if not target_employees:
        return flash_redirect(url="/leaves?tab=team_balances", message="No active employees found to allocate.", category="error")

    updated_count = 0
    for emp in target_employees:
        if not is_leave_type_applicable(leave_type, emp.gender):
            continue

        bal = db.query(LeaveBalance).filter(
            LeaveBalance.employee_id == emp.id,
            LeaveBalance.leave_type_id == leave_type.id,
            LeaveBalance.year == year,
        ).first()

        if not bal:
            bal = LeaveBalance(
                employee_id=emp.id,
                leave_type_id=leave_type.id,
                year=year,
                total_allocated=days if allocation_mode == "set_fixed" else (leave_type.default_days_per_year + days),
                used_days=0.0,
                pending_days=0.0,
            )
            db.add(bal)
        else:
            if allocation_mode == "set_fixed":
                bal.total_allocated = days
            else:
                bal.total_allocated += days

        updated_count += 1

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="LEAVE_QUOTA_BULK_ALLOCATE",
        entity="LeaveBalance",
        entity_id=current_user.id,
        old_value=f"mode={allocation_mode}",
        new_value=f"Updated {leave_type.name} quota to/by {days}d for {updated_count} employees (Year {year})",
    )
    db.add(audit)
    db.commit()

    return flash_redirect(
        url="/leaves?tab=team_balances",
        message=f"Updated {leave_type.name} quota for {updated_count} employee(s) (Year {year}).",
        category="success",
    )


@router.post("/wfh/{request_id}/approve")
async def approve_wfh(
    request_id: int,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    wfh = db.query(WfhRequest).filter(WfhRequest.id == request_id).first()
    if not wfh:
        raise HTTPException(status_code=404, detail="WFH request not found")

    today = get_ist_today()
    if wfh.status != "pending" or wfh.start_date < today:
        if wfh.status == "lapsed" or wfh.start_date < today:
            if wfh.status == "pending":
                auto_lapse_pending_requests(db)
            return flash_redirect(
                url="/leaves?tab=approvals",
                message="This WFH request has lapsed (scheduled start date has passed) and cannot be approved.",
                category="error",
            )
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This WFH request has already been processed.",
            category="error",
        )

    # 6-Tier Corporate Hierarchy Authorization Enforcement
    if not can_user_approve_request(current_user, wfh.employee):
        raise HTTPException(status_code=403, detail="Not authorized to approve this WFH request under corporate hierarchy.")

    wfh.status = "approved"
    wfh.reviewed_by_id = current_user.id
    wfh.reviewed_at = get_ist_now()

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="WFH_APPROVED",
        entity="WfhRequest",
        entity_id=wfh.id,
        old_value="pending",
        new_value=f"approved by {current_user.name}",
    )
    db.add(audit)
    db.commit()

    background_tasks.add_task(
        send_wfh_status_email,
        to_email=wfh.employee.email,
        recipient_name=wfh.employee.name,
        start_date=str(wfh.start_date),
        end_date=str(wfh.end_date),
        total_days=wfh.total_days,
        status="approved",
        reason=wfh.reason,
    )
    notify_leave_status(db, wfh.employee_id, "wfh", "approved", wfh.start_date, wfh.end_date, current_user.name, background_tasks)

    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"WFH request for {wfh.employee.name} approved.",
        category="success",
    )


@router.post("/wfh/{request_id}/reject")
async def reject_wfh(
    request_id: int,
    background_tasks: BackgroundTasks,
    request: Request,
    rejection_reason: str = Form("Request declined by manager/HR"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    wfh = db.query(WfhRequest).filter(WfhRequest.id == request_id).first()
    if not wfh:
        raise HTTPException(status_code=404, detail="WFH request not found")

    if wfh.status != "pending":
        if wfh.status == "lapsed":
            return flash_redirect(
                url="/leaves?tab=approvals",
                message="This WFH request has already lapsed.",
                category="error",
            )
        return flash_redirect(
            url="/leaves?tab=approvals",
            message="This WFH request has already been processed.",
            category="error",
        )

    # 6-Tier Corporate Hierarchy Authorization Enforcement
    if not can_user_approve_request(current_user, wfh.employee):
        raise HTTPException(status_code=403, detail="Not authorized to decline this WFH request under corporate hierarchy.")

    wfh.status = "rejected"
    wfh.rejection_reason = rejection_reason.strip()
    wfh.reviewed_by_id = current_user.id
    wfh.reviewed_at = get_ist_now()

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="WFH_REJECTED",
        entity="WfhRequest",
        entity_id=wfh.id,
        old_value="pending",
        new_value=f"rejected: {rejection_reason}",
    )
    db.add(audit)
    db.commit()

    background_tasks.add_task(
        send_wfh_status_email,
        to_email=wfh.employee.email,
        recipient_name=wfh.employee.name,
        start_date=str(wfh.start_date),
        end_date=str(wfh.end_date),
        total_days=wfh.total_days,
        status="rejected",
        reason=wfh.reason,
        reviewer_remarks=rejection_reason.strip(),
    )
    notify_leave_status(db, wfh.employee_id, "wfh", "rejected", wfh.start_date, wfh.end_date, current_user.name, background_tasks)

    return flash_redirect(
        url="/leaves?tab=approvals",
        message=f"WFH request for {wfh.employee.name} rejected.",
        category="success",
    )


@router.post("/wfh/{request_id}/cancel")
async def cancel_wfh(
    request_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    wfh = db.query(WfhRequest).options(joinedload(WfhRequest.employee)).filter(WfhRequest.id == request_id).first()
    if not wfh:
        raise HTTPException(status_code=404, detail="WFH request not found")

    can_revoke_past = (
        current_user.role == "super_admin"
        or getattr(current_user, "is_super_admin", False)
        or (
            wfh.employee is not None
            and wfh.employee_id != current_user.id
            and can_access_subordinate(current_user, wfh.employee)
        )
    )

    if wfh.employee_id != current_user.id and not can_revoke_past:
        raise HTTPException(status_code=403, detail="Not permitted to cancel this request")

    if wfh.status not in ["pending", "approved"]:
        return flash_redirect(
            url="/leaves",
            message=f"Cannot cancel a WFH request with status '{wfh.status}'. Only pending or approved requests can be cancelled.",
            category="error",
        )

    today = get_ist_today()
    if not can_revoke_past:
        if wfh.start_date < today:
            return flash_redirect(
                url="/leaves",
                message="Past Work From Home requests cannot be cancelled by employees because the date has already passed. Please contact HR.",
                category="error",
            )
    else:
        if wfh.start_date < today:
            finalized_payslip = (
                db.query(Payslip)
                .filter(
                    Payslip.employee_id == wfh.employee_id,
                    Payslip.month == wfh.start_date.month,
                    Payslip.year == wfh.start_date.year,
                    Payslip.status.in_(["finalized", "paid"]),
                )
                .first()
            )
            if finalized_payslip:
                month_name = wfh.start_date.strftime("%B %Y")
                return flash_redirect(
                    url="/leaves",
                    message=f"Cannot cancel WFH for finalized payroll month {month_name}. Reopen the payslip first.",
                    category="error",
                )

    old_status = wfh.status
    wfh.status = "cancelled"

    action_name = "WFH_REVOCATION_RETROSPECTIVE" if (can_revoke_past and wfh.start_date < today) else "WFH_CANCELLED"
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action=action_name,
        entity="WfhRequest",
        entity_id=wfh.id,
        old_value=old_status,
        new_value=f"WFH request cancelled by {current_user.name} ({current_user.email}).",
    )
    db.add(audit)
    db.commit()
    if current_user.id != wfh.employee_id:
        notify_leave_status(db, wfh.employee_id, "wfh", "revoked", wfh.start_date, wfh.end_date, current_user.name)

    return flash_redirect(
        url="/leaves",
        message="WFH request cancelled successfully.",
        category="success",
    )


# =========================================================================
# LEAVE BALANCES QUOTA MANAGEMENT (ADMIN ONLY)
# =========================================================================

@router.post("/balances/{balance_id}/adjust")
async def adjust_leave_balance(
    balance_id: int,
    request: Request,
    total_allocated: float = Form(...),
    redirect_target: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    bal = (
        db.query(LeaveBalance)
        .options(joinedload(LeaveBalance.employee), joinedload(LeaveBalance.leave_type))
        .filter(LeaveBalance.id == balance_id)
        .first()
    )
    if not bal:
        raise HTTPException(status_code=404, detail="Leave balance record not found")
    if not can_access_subordinate(current_user, bal.employee):
        raise HTTPException(status_code=403, detail="Not permitted to adjust this employee's leave balance.")

    old_alloc = bal.total_allocated
    bal.total_allocated = max(0.0, total_allocated)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="LEAVE_BALANCE_ADJUSTED",
        entity="LeaveBalance",
        entity_id=bal.id,
        old_value=str(old_alloc),
        new_value=str(bal.total_allocated),
    )
    db.add(audit)
    db.commit()

    target_url = redirect_target or "/leaves?tab=team_balances"
    return flash_redirect(
        url=target_url,
        message=f"Quota updated for {bal.employee.name} ({bal.leave_type.name}).",
        category="success",
    )


# =========================================================================
# LEAVE TYPES & STATUTORY POLICIES CONFIGURATION (ADMIN ONLY)
# =========================================================================

@router.get("/types", response_class=HTMLResponse)
async def list_leave_types(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Admin configuration dashboard for dynamic Leave Types & Entitlement Policies."""
    types = db.query(LeaveType).order_by(LeaveType.is_active.desc(), LeaveType.id.asc()).all()
    selected_year = get_ist_today().year

    stats = {}
    total_active_balances = 0
    total_applications = 0

    for lt in types:
        app_count = db.query(LeaveApplication).filter(LeaveApplication.leave_type_id == lt.id).count()
        bal_records = db.query(LeaveBalance).filter(LeaveBalance.leave_type_id == lt.id, LeaveBalance.year == selected_year).all()
        total_allocated_sum = sum(b.total_allocated for b in bal_records)
        used_sum = sum(b.used_days for b in bal_records)
        
        stats[lt.id] = {
            "applications_count": app_count,
            "employees_enrolled": len(bal_records),
            "total_allocated_days": total_allocated_sum,
            "total_used_days": used_sum,
        }
        total_applications += app_count
        total_active_balances += len(bal_records)

    paid_count = sum(1 for lt in types if lt.is_paid and lt.is_active)
    unpaid_count = sum(1 for lt in types if not lt.is_paid and lt.is_active)

    return templates.TemplateResponse(
        request=request,
        name="leaves/types.html",
        context={
            "user": current_user,
            "leave_types": types,
            "stats": stats,
            "selected_year": selected_year,
            "paid_count": paid_count,
            "unpaid_count": unpaid_count,
            "total_active_balances": total_active_balances,
            "total_applications": total_applications,
        },
    )


@router.post("/types/create")
async def create_leave_type(
    request: Request,
    name: str = Form(...),
    code: str = Form(...),
    description: Optional[str] = Form(None),
    default_days_per_year: float = Form(12.0),
    is_paid: Optional[str] = Form("on"),
    color_code: str = Form("#008080"),
    applicable_gender: str = Form("all"),
    auto_allocate_existing: Optional[str] = Form("on"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Creates a new dynamic leave type with optional instant quota allocation."""
    clean_name = name.strip()
    clean_code = re.sub(r"[^A-Za-z0-9_]", "_", code.strip().upper()).strip("_")
    
    if not clean_code:
        clean_code = re.sub(r"[^A-Za-z0-9_]", "_", clean_name.upper())[:10]

    # Validate uniqueness of code
    existing = db.query(LeaveType).filter(LeaveType.code == clean_code).first()
    if existing:
        return flash_redirect(
            url="/leaves/types",
            message=f"Leave type code '{clean_code}' is already in use. Please choose a unique code.",
            category="error",
        )

    is_paid_bool = is_paid in ["on", "true", "1", "True", True] if is_paid else False
    if applicable_gender not in ["all", "female", "male"]:
        applicable_gender = "all"

    new_leave_type = LeaveType(
        name=clean_name,
        code=clean_code,
        description=description.strip() if description else None,
        default_days_per_year=max(0.0, float(default_days_per_year)),
        is_paid=is_paid_bool,
        color_code=color_code.strip() or "#008080",
        applicable_gender=applicable_gender,
        is_active=True,
    )
    db.add(new_leave_type)
    db.flush()

    # Automatically provision quota for applicable active employees if requested
    allocated_count = 0
    if auto_allocate_existing in ["on", "true", "1", "True", True]:
        current_year = get_ist_today().year
        active_employees = db.query(Employee).filter(Employee.is_active == True, Employee.role != "admin").all()
        for emp in active_employees:
            if is_leave_type_applicable(new_leave_type, emp.gender):
                bal = db.query(LeaveBalance).filter(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type_id == new_leave_type.id,
                    LeaveBalance.year == current_year,
                ).first()
                if not bal:
                    bal = LeaveBalance(
                        employee_id=emp.id,
                        leave_type_id=new_leave_type.id,
                        year=current_year,
                        total_allocated=new_leave_type.default_days_per_year,
                        used_days=0.0,
                        pending_days=0.0,
                    )
                    db.add(bal)
                    allocated_count += 1

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="CREATE_LEAVE_TYPE",
        entity="LeaveType",
        entity_id=new_leave_type.id,
        new_value=f"Created leave type: {new_leave_type.name} ({new_leave_type.code}, {new_leave_type.default_days_per_year}d, gender={new_leave_type.applicable_gender}, allocated_to={allocated_count} staff)",
    )
    db.add(audit)
    db.commit()

    msg = f"Leave type '{new_leave_type.name}' created successfully"
    if allocated_count > 0:
        msg += f" and provisioned for {allocated_count} active employee(s)"
    return flash_redirect(
        url="/leaves/types",
        message=f"{msg}.",
        category="success",
    )


@router.post("/types/{type_id}/edit")
async def edit_leave_type(
    type_id: int,
    request: Request,
    name: str = Form(...),
    code: str = Form(...),
    description: Optional[str] = Form(None),
    default_days_per_year: float = Form(...),
    is_paid: Optional[str] = Form(None),
    color_code: str = Form("#008080"),
    applicable_gender: str = Form("all"),
    is_active: Optional[str] = Form(None),
    sync_balances: Optional[str] = Form("on"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Updates an existing dynamic leave type and propagates changes to active employees."""
    leave_type = db.query(LeaveType).filter(LeaveType.id == type_id).first()
    if not leave_type:
        raise HTTPException(status_code=404, detail="Leave type not found")

    clean_name = name.strip()
    clean_code = re.sub(r"[^A-Za-z0-9_]", "_", code.strip().upper()).strip("_")
    
    # Check code collision if code changed
    if clean_code != leave_type.code:
        existing = db.query(LeaveType).filter(LeaveType.code == clean_code, LeaveType.id != type_id).first()
        if existing:
            return flash_redirect(
                url="/leaves/types",
                message=f"Leave type code '{clean_code}' already in use.",
                category="error",
            )

    is_paid_bool = is_paid in ["on", "true", "1", "True", True] if is_paid else False
    is_active_bool = is_active in ["on", "true", "1", "True", True] if is_active else False
    if applicable_gender not in ["all", "female", "male"]:
        applicable_gender = "all"

    old_info = f"{leave_type.name} ({leave_type.code}, {leave_type.default_days_per_year}d, active={leave_type.is_active})"

    leave_type.name = clean_name
    leave_type.code = clean_code
    leave_type.description = description.strip() if description else None
    leave_type.default_days_per_year = max(0.0, float(default_days_per_year))
    leave_type.is_paid = is_paid_bool
    leave_type.color_code = color_code.strip() or "#008080"
    leave_type.applicable_gender = applicable_gender
    leave_type.is_active = is_active_bool

    # Propagate / sync to employee balances if enabled
    current_year = get_ist_today().year
    sync_result = None
    if sync_balances in ["on", "true", "1", "True", True]:
        sync_result = sync_all_leave_quotas_with_policies(db, current_year, leave_type_id=type_id)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="EDIT_LEAVE_TYPE",
        entity="LeaveType",
        entity_id=leave_type.id,
        old_value=old_info,
        new_value=f"{leave_type.name} ({leave_type.code}, {leave_type.default_days_per_year}d, active={leave_type.is_active})",
    )
    db.add(audit)
    db.commit()

    msg = f"Leave type '{leave_type.name}' updated successfully"
    if sync_result:
        msg += f" (synced quota to {leave_type.default_days_per_year}d for {sync_result['updated_count']} employee record(s))"
    return flash_redirect(
        url="/leaves/types",
        message=f"{msg}.",
        category="success",
    )


@router.post("/types/sync-quotas")
async def sync_all_leave_quotas(
    request: Request,
    year: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Admin action to immediately synchronize all employee leave quotas with active policy defaults."""
    target_year = year or get_ist_today().year
    res = sync_all_leave_quotas_with_policies(db, target_year)
    
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="SYNC_LEAVE_QUOTAS",
        entity="LeaveBalance",
        entity_id=current_user.id,
        new_value=f"Synchronized quotas with leave policies for {res['employees_count']} employees for Year {target_year} ({res['updated_count']} balance updates, {res['cleaned_count']} obsolete balances cleaned)",
    )
    db.add(audit)
    db.commit()

    return flash_redirect(
        url="/leaves/types",
        message=f"Successfully synchronized leave quotas with policy defaults for {res['employees_count']} employees (Year {target_year}).",
        category="success",
    )


@router.post("/types/{type_id}/delete")
async def delete_leave_type(
    type_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Safely deletes or deactivates a dynamic leave type."""
    leave_type = db.query(LeaveType).filter(LeaveType.id == type_id).first()
    if not leave_type:
        raise HTTPException(status_code=404, detail="Leave type not found")

    # Check if any leave applications exist
    apps_count = db.query(LeaveApplication).filter(LeaveApplication.leave_type_id == type_id).count()

    if apps_count > 0:
        # Cannot hard-delete without breaking employee attendance & leave history
        leave_type.is_active = False
        db.commit()

        audit = AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="DEACTIVATE_LEAVE_TYPE",
            entity="LeaveType",
            entity_id=type_id,
            new_value=f"Deactivated {leave_type.name} (has {apps_count} historical applications)",
        )
        db.add(audit)
        db.commit()

        return flash_redirect(
            url="/leaves/types",
            message=f"Leave type '{leave_type.name}' has {apps_count} historical application(s) and was safely deactivated (archived) to preserve audit history.",
            category="success",
        )

    # No applications exist: safe to delete balances and leave type permanently
    lt_name = leave_type.name
    db.query(LeaveBalance).filter(LeaveBalance.leave_type_id == type_id).delete(synchronize_session=False)
    db.delete(leave_type)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="DELETE_LEAVE_TYPE",
        entity="LeaveType",
        entity_id=type_id,
        old_value=f"Permanently deleted unused leave type: {lt_name}",
    )
    db.add(audit)
    db.commit()

    return flash_redirect(
        url="/leaves/types",
        message=f"Leave type '{lt_name}' was permanently deleted.",
        category="success",
    )


@router.post("/types/{type_id}/toggle-status")
async def toggle_leave_type_status(
    type_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    """Quick toggle active / inactive status."""
    leave_type = db.query(LeaveType).filter(LeaveType.id == type_id).first()
    if not leave_type:
        raise HTTPException(status_code=404, detail="Leave type not found")

    leave_type.is_active = not leave_type.is_active
    status_str = "activated" if leave_type.is_active else "deactivated"

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="TOGGLE_LEAVE_TYPE_STATUS",
        entity="LeaveType",
        entity_id=type_id,
        new_value=f"{leave_type.name} {status_str}",
    )
    db.add(audit)
    db.commit()

    return flash_redirect(
        url="/leaves/types",
        message=f"Leave type '{leave_type.name}' {status_str} successfully.",
        category="success",
    )


# =========================================================================
# LEAVES & BALANCES EXCEL EXPORTS
# =========================================================================

@router.get("/export-excel")
async def export_leaves_ledger(
    year: Optional[int] = None,
    month: Optional[int] = None,
    date: Optional[str] = None,
    tab: Optional[str] = None,
    status: Optional[str] = "all",
    type_id: Optional[int] = None,
    subtab: Optional[str] = None,
    type_filter: Optional[str] = None,
    scope: Optional[str] = None,
    q: Optional[str] = None,
    role: Optional[str] = None,
    dept_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Exports leave applications and/or WFH requests ledger to Excel matching active tab, scope & filters."""
    today = get_ist_today()
    sel_year = year if (year and year > 0) else today.year
    dept_id_int = int(dept_id) if (dept_id and str(dept_id).strip().isdigit()) else None
    effective_type = (type_filter or subtab or "all").strip().lower()

    filter_date_obj = None
    if date and date.strip():
        try:
            filter_date_obj = datetime.date.fromisoformat(date.strip())
        except ValueError:
            filter_date_obj = None

    effective_status = status
    if tab == "approvals":
        effective_status = "pending"
    elif tab == "today_status":
        effective_status = "approved"
        filter_date_obj = today

    is_higher = current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]
    if not is_higher:
        effective_scope = "my"
    elif current_user.role in ["super_admin", "admin"]:
        effective_scope = "team"
    else:
        effective_scope = "my" if scope == "my" else "team"

    def _apply_common(qry, model):
        if effective_scope == "my":
            qry = qry.filter(model.employee_id == current_user.id)
        else:
            qry = qry.filter(model.employee_id != current_user.id)
            if current_user.role in ["manager", "hr", "hr_admin"]:
                from app.utils.permissions import apply_subordinate_scope_filter

                qry = apply_subordinate_scope_filter(qry, current_user, Employee)
        if filter_date_obj:
            qry = qry.filter(model.start_date <= filter_date_obj, model.end_date >= filter_date_obj)
        elif month and 1 <= month <= 12:
            import calendar as _cal
            _, last_day = _cal.monthrange(sel_year, month)
            qry = qry.filter(
                model.start_date <= datetime.date(sel_year, month, last_day),
                model.end_date >= datetime.date(sel_year, month, 1),
            )
        elif sel_year:
            qry = qry.filter(extract("year", model.start_date) == sel_year)

        if effective_status and effective_status.strip() and effective_status.lower() != "all":
            qry = qry.filter(model.status == effective_status.strip().lower())
        if effective_scope == "team" and role and role.strip() and role.lower() != "all":
            qry = qry.filter(Employee.role == role.strip().lower())
        if effective_scope == "team" and dept_id_int and dept_id_int > 0:
            qry = qry.filter(Employee.department_id == dept_id_int)
        if q and q.strip():
            sq_raw = q.strip().lower()
            term = f"%{sq_raw}%"
            sq_num = sq_raw.lstrip("#").lstrip("0")
            conds = [Employee.name.ilike(term), model.reason.ilike(term), cast(Employee.id, String).ilike(term)]
            if sq_num and sq_num.isdigit():
                conds.append(Employee.id == int(sq_num))
            qry = qry.filter(or_(*conds))
        return qry

    leave_records = []
    if effective_type in ("all", "leave", "leaves"):
        lq = _apply_common(
            db.query(LeaveApplication).join(Employee, LeaveApplication.employee_id == Employee.id),
            LeaveApplication,
        )
        if type_id and type_id > 0:
            lq = lq.filter(LeaveApplication.leave_type_id == type_id)
        leave_records = lq.order_by(LeaveApplication.start_date.desc(), LeaveApplication.id.desc()).all()

    wfh_records = []
    if effective_type in ("all", "wfh"):
        wq = _apply_common(
            db.query(WfhRequest).join(Employee, WfhRequest.employee_id == Employee.id),
            WfhRequest,
        )
        wfh_records = wq.order_by(WfhRequest.start_date.desc(), WfhRequest.id.desc()).all()

    if tab in ("approvals", "today_status"):
        # Leaves first, then WFH
        records = leave_records + wfh_records
    else:
        records = leave_records + wfh_records
        records.sort(key=lambda r: (r.start_date or datetime.date.min, r.id or 0), reverse=True)

    company = db.query(Company).first()
    return export_leaves_excel(records, company, year=sel_year, status_filter=effective_status)


@router.get("/balances/export-excel")
async def export_leave_balances_spreadsheet(
    year: Optional[int] = None,
    dept_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Exports staff annual leave quotas and balances."""
    today = get_ist_today()
    sel_year = year or today.year

    query = db.query(LeaveBalance).join(Employee, LeaveBalance.employee_id == Employee.id).filter(
        LeaveBalance.year == sel_year,
        Employee.is_active == True,
        Employee.role != "super_admin"
    )

    if current_user.role in ["manager", "hr", "hr_admin"]:
        from app.utils.permissions import apply_subordinate_scope_filter

        query = apply_subordinate_scope_filter(query, current_user, Employee)
    elif dept_id and dept_id > 0:
        query = query.filter(Employee.department_id == dept_id)

    balances = query.order_by(Employee.name.asc()).all()
    company = db.query(Company).first()
    return export_leave_balances_excel(balances, company, year=sel_year)
