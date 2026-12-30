from fastapi import APIRouter, Depends, HTTPException, status, Query, Response
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import and_, or_, cast, String
from typing import List, Optional
from collections import defaultdict
import datetime
import calendar
import math

from app.database import get_db
from app.models.employee import Employee
from app.models.attendance import Attendance
from app.models.company import Company, CompanyHoliday
from app.models.leave import LeaveApplication, WfhRequest
from app.services.payroll_calculator import get_company_week_offs
from app.models.audit import AuditLog
from app.dependencies import require_auth, RoleChecker
from app.utils.permissions import assert_can_manage_employee, can_access_subordinate, apply_subordinate_scope_filter
from app.utils.timezone import get_ist_today, get_ist_now
from app.utils.geofence import validate_punch_geofence, get_active_wfh_request
from app.services.attendance_policy import (
    get_company_hour_targets,
    get_snapshot_hours_for_day,
    resolve_group_hour_targets,
)
from app.config import settings
from app.services.notification_service import notify_attendance_override, notify_leave_work_conflict_on_checkin
from app.schemas.attendance import (
    AttendanceStatusOut,
    AttendanceCheckInRequest,
    AttendanceCheckOutRequest,
    AttendanceLogItem,
    AttendanceOverrideRequest,
)

router = APIRouter(prefix="/attendance", tags=["Attendance"])
allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])


@router.get("/holidays")
async def api_get_attendance_holidays(
    month: Optional[int] = None,
    year: Optional[int] = None,
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Returns configured public/company holidays for the given month & year."""
    today = get_ist_today()
    sel_year = year if year and 2000 <= year <= 2100 else today.year
    sel_month = month if month and 1 <= month <= 12 else today.month
    _, last_day = calendar.monthrange(sel_year, sel_month)
    m_start = datetime.date(sel_year, sel_month, 1)
    m_end = datetime.date(sel_year, sel_month, last_day)

    target_zone_id = current_user.zone_id
    if employee_id and employee_id != current_user.id:
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if target_emp:
            target_zone_id = target_emp.zone_id

    q = db.query(CompanyHoliday).filter(
        CompanyHoliday.date >= m_start,
        CompanyHoliday.date <= m_end,
    )
    if target_zone_id:
        q = q.filter(or_(CompanyHoliday.zone_id.is_(None), CompanyHoliday.zone_id == target_zone_id))
    else:
        q = q.filter(CompanyHoliday.zone_id.is_(None))

    return [
        {
            "id": h.id,
            "name": h.name,
            "date": h.date.strftime("%Y-%m-%d"),
            "zone_id": h.zone_id,
            "is_optional": bool(h.is_optional),
        }
        for h in q.order_by(CompanyHoliday.date.asc()).all()
    ]


@router.get("/status", response_model=AttendanceStatusOut)
async def api_get_attendance_status(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Get the current user's active attendance shift status and total accumulated working time today.
    """
    today = get_ist_today()
    today_logs = (
        db.query(Attendance)
        .filter(Attendance.employee_id == current_user.id, Attendance.date == today)
        .order_by(Attendance.check_in.asc())
        .all()
    )

    accumulated = 0.0
    active_checkin = None
    last_out = None

    for log in today_logs:
        if log.check_in and log.check_out:
            diff = (log.check_out - log.check_in).total_seconds()
            if diff > 0:
                accumulated += diff
            last_out = log.check_out
        elif log.check_in and not log.check_out:
            active_checkin = log.check_in

    hrs = int(accumulated // 3600)
    mins = int((accumulated % 3600) // 60)
    secs = int(accumulated % 60)
    time_str = f"{hrs:02d}:{mins:02d}:{secs:02d}"

    active_wfh = get_active_wfh_request(db, current_user.id, today)
    is_exempt = bool(current_user.profile and current_user.profile.is_geofence_exempt)
    company = db.query(Company).first()
    week_offs = sorted(get_company_week_offs(company))

    return AttendanceStatusOut(
        is_checked_in=active_checkin is not None,
        active_check_in=active_checkin,
        last_check_out=last_out,
        accumulated_seconds=int(accumulated),
        accumulated_time_str=time_str,
        is_wfh_assigned=active_wfh is not None,
        is_geofence_exempt=is_exempt,
        week_off_days=week_offs,
        is_today_week_off=today.weekday() in week_offs,
    )


@router.post("/check-in", response_model=AttendanceStatusOut)
async def api_check_in(
    payload: Optional[AttendanceCheckInRequest] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Clock in for today's work shift (supports mobile punch timestamps and GPS coordinates).
    """
    if current_user.role == "super_admin":
        return await api_get_attendance_status(db, current_user)

    lat = payload.latitude if payload else None
    lon = payload.longitude if payload else None

    # Validate Geofence
    geo_res = validate_punch_geofence(db, current_user, lat, lon)

    if not geo_res.is_allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=geo_res.message or "Check-in blocked: Outside permitted office location.",
        )

    today = get_ist_today()
    active_log = (
        db.query(Attendance)
        .filter(
            Attendance.employee_id == current_user.id,
            Attendance.date == today,
            Attendance.check_out == None,
        )
        .first()
    )

    if not active_log:
        active_wfh = get_active_wfh_request(db, current_user.id, today)
        mode = "wfh" if active_wfh else ("office" if not geo_res.is_exempt else "remote")
        wfh_id = active_wfh.id if active_wfh else None
        now_time = get_ist_now()
        exp_hours, exp_half_hours = get_snapshot_hours_for_day(db, current_user.id, today)

        log = Attendance(
            employee_id=current_user.id,
            date=today,
            check_in=now_time,
            check_in_lat=lat,
            check_in_lon=lon,
            check_in_distance_m=geo_res.distance_meters,
            check_in_in_range=geo_res.in_range,
            check_in_location_name=geo_res.location_name,
            work_mode=mode,
            wfh_request_id=wfh_id,
            expected_hours=exp_hours,
            expected_half_day_hours=exp_half_hours,
        )
        db.add(log)
        db.commit()
        db.refresh(log)

        # Audit Log Entry
        loc_str = f" at {geo_res.location_name}" if geo_res.location_name else ""
        audit = AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="ATTENDANCE_CHECK_IN",
            entity="Attendance",
            entity_id=log.id,
            new_value=f"Check-In via API at {now_time.strftime('%I:%M %p')}{loc_str} ({mode.upper()})",
        )
        db.add(audit)
        db.commit()
        notify_leave_work_conflict_on_checkin(db, current_user, today)
        from app.services.payroll_calculator import refresh_draft_payslip_for_employee
        refresh_draft_payslip_for_employee(db, current_user.id, today.month, today.year)

    return await api_get_attendance_status(db, current_user)


@router.post("/check-out", response_model=AttendanceStatusOut)
async def api_check_out(
    payload: Optional[AttendanceCheckOutRequest] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Clock out of the active work shift (supports GPS coordinates).
    """
    if current_user.role == "super_admin":
        return await api_get_attendance_status(db, current_user)

    lat = payload.latitude if payload else None
    lon = payload.longitude if payload else None

    # Validate Geofence
    geo_res = validate_punch_geofence(db, current_user, lat, lon)

    if not geo_res.is_allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=geo_res.message or "Check-out blocked: Outside permitted office location.",
        )

    today = get_ist_today()
    log = (
        db.query(Attendance)
        .filter(
            Attendance.employee_id == current_user.id,
            Attendance.date == today,
            Attendance.check_out == None,
        )
        .order_by(Attendance.check_in.desc())
        .first()
    )

    if log:
        now_time = get_ist_now()
        log.check_out = now_time
        log.check_out_lat = lat
        log.check_out_lon = lon
        log.check_out_distance_m = geo_res.distance_meters
        log.check_out_in_range = geo_res.in_range
        log.check_out_location_name = geo_res.location_name
        db.commit()

        # Audit Log Entry
        loc_str = f" at {geo_res.location_name}" if geo_res.location_name else ""
        diff_mins = int((now_time - log.check_in).total_seconds() // 60) if log.check_in else 0
        hrs = diff_mins // 60
        mins = diff_mins % 60
        audit = AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="ATTENDANCE_CHECK_OUT",
            entity="Attendance",
            entity_id=log.id,
            old_value=f"Check-In: {log.check_in.strftime('%I:%M %p') if log.check_in else 'N/A'}",
            new_value=f"Check-Out via API at {now_time.strftime('%I:%M %p')}{loc_str} (Duration: {hrs}h {mins}m)",
        )
        db.add(audit)
        db.commit()
        notify_leave_work_conflict_on_checkin(db, current_user, today)
        from app.services.payroll_calculator import refresh_draft_payslip_for_employee
        refresh_draft_payslip_for_employee(db, current_user.id, today.month, today.year)

    return await api_get_attendance_status(db, current_user)


@router.get("", response_model=List[AttendanceLogItem])
@router.get("/", response_model=List[AttendanceLogItem])
@router.get("/logs", response_model=List[AttendanceLogItem])
async def api_get_attendance_logs(
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(20, ge=1, le=100),
    offset: Optional[int] = Query(None, ge=0),
    q: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    employee_id: Optional[int] = None,
    department_id: Optional[int] = None,
    role: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Retrieve attendance logs using Two-Stage SQL Pagination.
    Standard employees see only their own logs; Managers and Admins can query team records.
    """
    query = db.query(Attendance)

    if employee_id and employee_id == current_user.id:
        query = query.join(Employee, Attendance.employee_id == Employee.id).filter(
            Attendance.employee_id == current_user.id
        )
    elif current_user.role in ["employee", "intern"]:
        query = query.join(Employee, Attendance.employee_id == Employee.id).filter(
            Attendance.employee_id == current_user.id
        )
    elif current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(
            query.join(Employee, Attendance.employee_id == Employee.id),
            current_user,
            Employee,
        )
        if employee_id:
            query = query.filter(Attendance.employee_id == employee_id)
        if department_id:
            query = query.filter(Employee.department_id == department_id)
    else:
        query = query.join(Employee, Attendance.employee_id == Employee.id)
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")
        if employee_id:
            query = query.filter(Attendance.employee_id == employee_id)
        if department_id:
            query = query.filter(Employee.department_id == department_id)

    # Higher roles filter in team mode
    if role and role.strip() and role.strip() != "all":
        query = query.filter(Employee.role == role.strip())

    # Date filtering
    if date is not None:
        query = query.filter(Attendance.date == date)
    elif year and month:
        _, last_day = calendar.monthrange(year, month)
        start_date = datetime.date(year, month, 1)
        end_date = datetime.date(year, month, last_day)
        query = query.filter(Attendance.date >= start_date, Attendance.date <= end_date)
    elif year:
        query = query.filter(Attendance.date >= datetime.date(year, 1, 1), Attendance.date <= datetime.date(year, 12, 31))
    elif not q:
        today = get_ist_today()
        _, last_day = calendar.monthrange(today.year, today.month)
        start_date = datetime.date(today.year, today.month, 1)
        end_date = datetime.date(today.year, today.month, last_day)
        query = query.filter(Attendance.date >= start_date, Attendance.date <= end_date)

    # SQL Search Filter
    if q and q.strip():
        if current_user.role in ["employee", "intern"]:
            query = query.join(Employee, Attendance.employee_id == Employee.id)
        search_term = f"%{q.strip()}%"
        query = query.filter(
            (Employee.name.ilike(search_term))
            | (Employee.email.ilike(search_term))
            | (cast(Attendance.date, String).ilike(search_term))
        )

    # Company standard daily hours threshold
    company = db.query(Company).first()
    standard_hours, half_day_hours = get_company_hour_targets(db, company)
    standard_seconds = standard_hours * 3600.0

    # SQL Status Filter
    today = get_ist_today()
    st = status_filter.strip().lower() if (status_filter and status_filter.strip()) else "all"
    if st == "overridden":
        query = query.filter(Attendance.is_overridden == True)
    elif st == "missed":
        # Exclude already-overridden records; incomplete hours are evaluated after grouping sessions by day
        query = query.filter(Attendance.is_overridden == False)
    elif st == "normal":
        query = query.filter(
            Attendance.is_overridden == False,
            or_(Attendance.check_out.isnot(None), Attendance.date >= today)
        )

    distinct_q = query.with_entities(Attendance.date, Attendance.employee_id).distinct()

    size = max(1, min(int(limit or 20), 100))
    if page is not None and page >= 1:
        calc_offset = (page - 1) * size
        current_page = page
    else:
        calc_offset = max(0, int(offset or 0))
        current_page = (calc_offset // size) + 1

    if st == "missed":
        all_pairs = distinct_q.order_by(Attendance.date.desc(), Attendance.employee_id.asc()).all()
        page_pairs = all_pairs
    else:
        total_records = distinct_q.count()
        total_pages = max(1, math.ceil(total_records / size)) if total_records > 0 else 1
        has_next = (calc_offset + size) < total_records

        page_pairs = (
            distinct_q.order_by(Attendance.date.desc(), Attendance.employee_id.asc())
            .offset(calc_offset)
            .limit(size)
            .all()
        )

        if response:
            response.headers["X-Total-Count"] = str(total_records)
            response.headers["X-Total-Pages"] = str(total_pages)
            response.headers["X-Current-Page"] = str(current_page)
            response.headers["X-Has-Next"] = "true" if has_next else "false"

    if not page_pairs:
        if st == "missed" and response:
            response.headers["X-Total-Count"] = "0"
            response.headers["X-Total-Pages"] = "1"
            response.headers["X-Current-Page"] = str(current_page)
            response.headers["X-Has-Next"] = "false"
        return []

    # STAGE 2: Fetch only punches matching those target pairs with eager joined loading
    pair_filters = [and_(Attendance.date == d, Attendance.employee_id == eid) for d, eid in page_pairs]
    target_logs = (
        db.query(Attendance)
        .options(
            joinedload(Attendance.employee).joinedload(Employee.profile),
            joinedload(Attendance.employee).joinedload(Employee.department),
        )
        .filter(or_(*pair_filters))
        .order_by(Attendance.date.desc(), Attendance.check_in.desc(), Attendance.id.desc())
        .all()
    )

    grouped = defaultdict(list)
    for log in target_logs:
        grouped[(log.date, log.employee_id)].append(log)

    now_ist = get_ist_now()
    logs_data = []

    target_emp_ids = list({eid for _, eid in page_pairs})
    min_pair_date = min(d for d, _ in page_pairs)
    max_pair_date = max(d for d, _ in page_pairs)

    half_day_approved_pairs = set()
    approved_leave_conflicts = {}
    approved_leaves = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.leave_type))
        .filter(
            LeaveApplication.employee_id.in_(target_emp_ids),
            LeaveApplication.status == "approved",
            LeaveApplication.end_date >= min_pair_date,
            LeaveApplication.start_date <= max_pair_date,
        )
        .all()
    )
    for lv in approved_leaves:
        cur = max(lv.start_date, min_pair_date)
        end_d = min(lv.end_date, max_pair_date)
        lv_name = lv.leave_type.name if lv.leave_type else "Leave"
        while cur <= end_d:
            if lv.is_half_day:
                half_day_approved_pairs.add((cur, lv.employee_id))
            else:
                approved_leave_conflicts[(cur, lv.employee_id)] = (lv.id, lv_name)
            cur += datetime.timedelta(days=1)

    half_day_wfhs = (
        db.query(WfhRequest.employee_id, WfhRequest.start_date, WfhRequest.end_date)
        .filter(
            WfhRequest.employee_id.in_(target_emp_ids),
            WfhRequest.status == "approved",
            WfhRequest.is_half_day == True,
            WfhRequest.end_date >= min_pair_date,
            WfhRequest.start_date <= max_pair_date,
        )
        .all()
    )
    for emp_id_row, s_date, e_date in half_day_wfhs:
        cur = max(s_date, min_pair_date)
        end_d = min(e_date, max_pair_date)
        while cur <= end_d:
            half_day_approved_pairs.add((cur, emp_id_row))
            cur += datetime.timedelta(days=1)

    for (date_val, emp_id) in page_pairs:
        group_logs = grouped.get((date_val, emp_id), [])
        if not group_logs:
            continue
        employee = group_logs[0].employee
        if not employee:
            continue

        total_seconds = 0.0
        sessions = []
        is_overridden = False
        override_reason = None
        is_missed_checkout = False
        has_active_session = False

        for log in group_logs:
            if log.is_overridden:
                is_overridden = True
                override_reason = log.override_reason

            start = log.check_in
            if not start and not log.check_out:
                sessions.append("No Punch")
                continue

            if log.check_out:
                end = log.check_out
                out_str = log.check_out.strftime("%I:%M %p")
            else:
                if log.date < today:
                    end = log.check_in
                    out_str = "Missed"
                    is_missed_checkout = True
                else:
                    end = now_ist
                    out_str = "Active"
                    has_active_session = True

            if start and end:
                diff = (end - start).total_seconds()
                total_seconds += max(0.0, diff)

            in_str = log.check_in.strftime("%I:%M %p") if log.check_in else "--"
            sessions.append(f"{in_str} - {out_str}")

        day_std_hours, day_half_hours = resolve_group_hour_targets(group_logs, standard_hours, half_day_hours)
        required_hours = day_half_hours if (date_val, emp_id) in half_day_approved_pairs else day_std_hours
        required_seconds = required_hours * 3600.0
        is_incomplete_hours = (
            not is_overridden
            and not has_active_session
            and not is_missed_checkout
            and total_seconds < required_seconds
        )
        is_missed_flag = is_missed_checkout or is_incomplete_hours

        if st == "missed" and not is_missed_flag:
            continue

        hrs = int(total_seconds // 3600)
        mins = int((total_seconds % 3600) // 60)
        secs = int(total_seconds % 60)
        total_active_str = f"{hrs:02d}:{mins:02d}:{secs:02d}"
        if is_missed_checkout:
            display_active = f"{total_active_str} (Missed)"
        elif is_incomplete_hours:
            display_active = f"{total_active_str} (< {required_hours:g}h)"
        else:
            display_active = total_active_str

        latest_dist = group_logs[0].check_in_distance_m if group_logs[0].check_in_distance_m is not None else group_logs[-1].check_out_distance_m
        latest_in_range = group_logs[0].check_in_in_range if group_logs[0].check_in_in_range is not None else group_logs[-1].check_out_in_range
        latest_work_mode = group_logs[0].work_mode or ("wfh" if group_logs[0].wfh_request_id else "office")
        is_exempt = latest_dist is None and (
            latest_work_mode == "remote"
            or (bool(employee.profile and employee.profile.is_geofence_exempt) if employee.profile else False)
        )

        conflict_info = approved_leave_conflicts.get((date_val, emp_id))
        logs_data.append(
            AttendanceLogItem(
                id=group_logs[0].id,
                date=date_val,
                employee_id=emp_id,
                employee_name=employee.name,
                employee_role=employee.role,
                department_name=employee.department.name if employee.department else "General",
                sessions=", ".join(sessions),
                total_active=display_active,
                is_missed=is_missed_flag,
                is_overridden=is_overridden,
                override_reason=override_reason,
                check_in=group_logs[0].check_in,
                check_out=group_logs[-1].check_out,
                distance_m=latest_dist,
                in_range=latest_in_range,
                is_exempt=is_exempt,
                has_leave_conflict=bool(conflict_info),
                conflict_leave_id=conflict_info[0] if conflict_info else None,
                conflict_leave_type=conflict_info[1] if conflict_info else None,
            )
        )

    if st == "missed":
        total_records = len(logs_data)
        total_pages = max(1, math.ceil(total_records / size)) if total_records > 0 else 1
        has_next = (calc_offset + size) < total_records
        if response:
            response.headers["X-Total-Count"] = str(total_records)
            response.headers["X-Total-Pages"] = str(total_pages)
            response.headers["X-Current-Page"] = str(current_page)
            response.headers["X-Has-Next"] = "true" if has_next else "false"
        return logs_data[calc_offset : calc_offset + size]

    return logs_data


@router.post("/{log_id}/override")
async def api_override_attendance(
    log_id: int,
    payload: AttendanceOverrideRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Manually adjust attendance punch in/out timestamps (Managers and Admins).
    """
    log = db.query(Attendance).filter(Attendance.id == log_id).first()
    if not log:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attendance record not found",
        )

    # Block self-overrides
    if current_user.id == log.employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: You cannot override your own attendance.",
        )

    # Scope & Hierarchy verification: only direct subordinates / authorized zone HR / Admin
    if not can_access_subordinate(current_user, log.employee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: You can only adjust attendance for employees within your reporting or zone scope.",
        )
    if log.is_overridden and current_user.role not in ["super_admin", "admin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This attendance record has already been overridden. Only Admin or Super Admin can modify it again.",
        )

    if not can_access_subordinate(current_user, log.employee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: You can only adjust attendance for employees within your reporting or zone scope.",
        )

    old_val = f"In: {log.check_in}, Out: {log.check_out}"

    if payload.check_in_time:
        try:
            h, m = map(int, payload.check_in_time.split(":"))
            log.check_in = datetime.datetime.combine(log.date, datetime.time(h, m))
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid check_in_time format. Use HH:MM",
            )

    if payload.check_out_time:
        try:
            h, m = map(int, payload.check_out_time.split(":"))
            log.check_out = datetime.datetime.combine(log.date, datetime.time(h, m))
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid check_out_time format. Use HH:MM",
            )

    log.is_overridden = True
    log.override_reason = payload.reason

    new_val = f"In: {log.check_in}, Out: {log.check_out}"

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="ATTENDANCE_OVERRIDE",
        entity="Attendance",
        entity_id=log.id,
        old_value=old_val,
        new_value=new_val,
    )
    db.add(audit)
    db.commit()
    notify_attendance_override(db, log.employee_id, log.date, current_user.name)
    if log.date:
        from app.services.payroll_calculator import refresh_draft_payslip_for_employee
        refresh_draft_payslip_for_employee(db, log.employee_id, log.date.month, log.date.year)

    return {"message": "Attendance record adjusted successfully.", "record_id": log_id}
