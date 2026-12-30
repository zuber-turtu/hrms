import json
from urllib.parse import quote_plus
from fastapi import APIRouter, Depends, Request, Form, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import cast, String
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import and_, or_
from typing import Optional
import datetime

from app.database import get_db
from app.models.employee import Employee
from app.models.attendance import Attendance
from app.models.company import Company, CompanyHoliday
from app.models.audit import AuditLog
from app.dependencies import require_auth, RoleChecker
from app.config import settings
from app.utils.geofence import validate_punch_geofence, get_active_wfh_request
from app.services.attendance_policy import (
    get_company_hour_targets,
    get_snapshot_hours_for_day,
    resolve_group_hour_targets,
)
from app.services.excel_exporter import export_attendance_excel, export_attendance_monthly_matrix_excel

from app.utils.timezone import get_ist_today, get_ist_now
from app.utils.security import get_safe_redirect
from app.utils.attendance import update_attendance_request_state
from app.utils.permissions import assert_can_manage_employee, can_manage_employee, can_access_subordinate, apply_subordinate_scope_filter
from app.utils.flash import flash_redirect

from app.templates_config import templates
from app.services.notification_service import notify_attendance_override, notify_leave_work_conflict_on_checkin

router = APIRouter(prefix="/attendance")

allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])


@router.get("", response_class=HTMLResponse)
@router.get("/", response_class=HTMLResponse)
async def attendance_log(
    request: Request,
    page: Optional[int] = 1,
    page_size: Optional[int] = 25,
    q: Optional[str] = None,
    date: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    status: Optional[str] = None,
    scope: Optional[str] = None,
    role: Optional[str] = None,
    department_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    from collections import defaultdict
    import math
    from app.utils.pagination import PageResult, generate_page_numbers
    
    is_higher_role = current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]
    if not is_higher_role:
        effective_scope = "my"
    elif current_user.role in ["super_admin", "admin"]:
        effective_scope = "team"
    else:
        effective_scope = "my" if scope == "my" else "team"

    query = db.query(Attendance).join(Employee, Attendance.employee_id == Employee.id)

    if effective_scope == "my":
        query = query.filter(Attendance.employee_id == current_user.id)
    elif current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(query, current_user, Employee)
    else:
        # Admin and Super Admin
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")

    # Higher roles filter in team mode
    if effective_scope == "team" and role and role.strip() and role.strip() != "all":
        query = query.filter(Employee.role == role.strip())

    dept_id_int = None
    if department_id and department_id.strip() and department_id.strip().isdigit():
        dept_id_int = int(department_id.strip())
        if effective_scope == "team" and dept_id_int > 0:
            query = query.filter(Employee.department_id == dept_id_int)

    today = get_ist_today()
    now_ist = get_ist_now()

    # Filter by date, or month/year, or default to recent 45-day window
    today = get_ist_today()
    if date and date.strip():
        query = query.filter(Attendance.date == date.strip())
    elif (year and year > 0) or (month and 1 <= month <= 12):
        import calendar as _cal
        sel_yr = year if (year and year > 0) else today.year
        if month and 1 <= month <= 12:
            _, last_day = _cal.monthrange(sel_yr, month)
            m_start = datetime.date(sel_yr, month, 1)
            m_end = datetime.date(sel_yr, month, last_day)
            query = query.filter(Attendance.date >= m_start, Attendance.date <= m_end)
        else:
            query = query.filter(
                Attendance.date >= datetime.date(sel_yr, 1, 1),
                Attendance.date <= datetime.date(sel_yr, 12, 31),
            )
    elif (year and year > 0) or (month and 1 <= month <= 12):
        import calendar as _cal
        sel_yr = year if (year and year > 0) else today.year
        if month and 1 <= month <= 12:
            _, last_day = _cal.monthrange(sel_yr, month)
            m_start = datetime.date(sel_yr, month, 1)
            m_end = datetime.date(sel_yr, month, last_day)
            query = query.filter(Attendance.date >= m_start, Attendance.date <= m_end)
        else:
            query = query.filter(
                Attendance.date >= datetime.date(sel_yr, 1, 1),
                Attendance.date <= datetime.date(sel_yr, 12, 31),
            )
    else:
        # When filtering specifically for missed check-outs with no date/month/year filter,
        # show ALL unfixed past missed punches so older unresolved records aren't hidden.
        if not (status and status.strip().lower() == "missed"):
            window_start = today - datetime.timedelta(days=45)
            query = query.filter(Attendance.date >= window_start)

    # Search keyword filtering directly in SQL
    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        id_conditions = []
        last_segment = search_raw.rsplit("-", 1)[-1].strip() if "-" in search_raw else ""
        if last_segment and last_segment.isdigit():
            id_conditions.append(Employee.id == int(last_segment))
        digits_only = "".join(filter(str.isdigit, search_raw))
        if digits_only:
            try:
                id_conditions.append(Employee.id == int(digits_only))
            except ValueError:
                pass
            if len(digits_only) < 4:
                id_conditions.append(cast(Employee.id, String).ilike(f"%{digits_only.lstrip('0') or '0'}%"))
        query = query.filter(
            (Employee.name.ilike(search_term))
            | (Employee.email.ilike(search_term))
            | (cast(Attendance.date, String).ilike(search_term))
            | (or_(*id_conditions) if id_conditions else False)
        )

    # Status filter directly in SQL
    if status and status.strip() and status.strip() != "all":
        st = status.strip().lower()
        if st == "missed":
            query = query.filter(
                Attendance.check_in.isnot(None),
                Attendance.check_out.is_(None),
                Attendance.date < today,
                Attendance.is_overridden == False,
            )
        elif st == "overridden":
            query = query.filter(Attendance.is_overridden == True)
        elif st == "normal":
            query = query.filter(
                Attendance.is_overridden == False,
                or_(Attendance.check_out.isnot(None), Attendance.date >= today)
            )

    # Stage 1: Paginate distinct (date, employee_id) pairs directly in SQL
    distinct_q = query.with_entities(Attendance.date, Attendance.employee_id).distinct()
    total_records = distinct_q.count()
    size_int = max(1, min(int(page_size or 25), 100))
    total_pages = max(1, math.ceil(total_records / size_int))
    page_int = min(max(1, int(page or 1)), total_pages)
    offset = (page_int - 1) * size_int

    page_pairs = (
        distinct_q.order_by(Attendance.date.desc(), Attendance.employee_id.asc())
        .offset(offset)
        .limit(size_int)
        .all()
    )

    company = db.query(Company).first()
    standard_hours, half_day_hours = get_company_hour_targets(db, company)

    # Stage 2: Fetch only the punch rows matching those target pairs
    logs_data = []
    if page_pairs:
        pair_filters = [and_(Attendance.date == d, Attendance.employee_id == eid) for d, eid in page_pairs]
        target_logs = (
            db.query(Attendance)
            .options(
                joinedload(Attendance.employee).joinedload(Employee.profile),
                joinedload(Attendance.employee).joinedload(Employee.zone),
                joinedload(Attendance.employee).joinedload(Employee.department),
                joinedload(Attendance.employee).joinedload(Employee.designation),
            )
            .filter(or_(*pair_filters))
            .order_by(Attendance.date.desc(), Attendance.check_in.desc(), Attendance.id.desc())
            .all()
        )
        grouped = defaultdict(list)
        for log in target_logs:
            grouped[(log.date, log.employee_id)].append(log)

        from app.models.leave import LeaveApplication
        target_emp_ids = list({eid for _, eid in page_pairs})
        min_pair_date = min(d for d, _ in page_pairs)
        max_pair_date = max(d for d, _ in page_pairs)
        approved_leave_conflicts = {}
        if target_emp_ids:
            overlapping_leaves = (
                db.query(LeaveApplication)
                .options(joinedload(LeaveApplication.leave_type))
                .filter(
                    LeaveApplication.employee_id.in_(target_emp_ids),
                    LeaveApplication.status == "approved",
                    LeaveApplication.is_half_day == False,
                    LeaveApplication.end_date >= min_pair_date,
                    LeaveApplication.start_date <= max_pair_date,
                )
                .all()
            )
            for lv in overlapping_leaves:
                cur_d = max(lv.start_date, min_pair_date)
                end_d = min(lv.end_date, max_pair_date)
                lv_name = lv.leave_type.name if lv.leave_type else "Leave"
                while cur_d <= end_d:
                    approved_leave_conflicts[(cur_d, lv.employee_id)] = (lv.id, lv_name)
                    cur_d += datetime.timedelta(days=1)

        for (log_date, emp_id) in page_pairs:
            group_logs = grouped.get((log_date, emp_id), [])
            if not group_logs:
                continue
            employee = group_logs[0].employee
            
            total_seconds = 0
            sessions = []
            is_overridden = False
            override_reason = ""
            is_missed = False
            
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
                    out_str = log.check_out.strftime('%I:%M %p')
                else:
                    if log.date < today:
                        end = log.check_in  # 0 duration
                        out_str = "Missed"
                        is_missed = True
                    else:
                        end = now_ist
                        out_str = "Active"
                
                if start and end:
                    diff = (end - start).total_seconds()
                    total_seconds += max(0, diff)
                
                in_str = log.check_in.strftime('%I:%M %p') if log.check_in else "--"
                sessions.append(f"{in_str} - {out_str}")
                
            hrs = int(total_seconds // 3600)
            mins = int((total_seconds % 3600) // 60)
            secs = int(total_seconds % 60)
            total_active_str = f"{hrs:02d}:{mins:02d}:{secs:02d}"

            has_active_session = any(not l.check_out and l.date == today for l in group_logs)
            day_std_hours, _ = resolve_group_hour_targets(group_logs, standard_hours, half_day_hours)
            if not is_missed and not has_active_session and not is_overridden and total_seconds < (day_std_hours * 3600):
                is_missed = True
            
            latest_log = group_logs[0]
            latest_dist = latest_log.check_in_distance_m if latest_log.check_in_distance_m is not None else latest_log.check_out_distance_m
            latest_in_range = latest_log.check_in_in_range if latest_log.check_in_in_range is not None else latest_log.check_out_in_range
            work_mode = latest_log.work_mode or ("wfh" if latest_log.wfh_request_id else "office")
            is_exempt = latest_dist is None and (
                work_mode == "remote"
                or bool(employee and employee.profile and employee.profile.is_geofence_exempt)
            )
            loc_name = latest_log.check_in_location_name or latest_log.check_out_location_name or ("Office" if latest_in_range else "Outside Perimeter")

            conflict_info = approved_leave_conflicts.get((log_date, emp_id))
            item = {
                "id": latest_log.id,  # primary ID for override actions (latest punch session)
                "date": log_date,
                "employee": employee,
                "sessions": ", ".join(sessions),
                "total_active": f"{total_active_str} (Missed)" if is_missed else total_active_str,
                "is_overridden": is_overridden,
                "override_reason": override_reason,
                "is_missed": is_missed,
                "check_in": latest_log.check_in,
                "check_out": latest_log.check_out,
                "distance_m": latest_dist,
                "in_range": latest_in_range,
                "is_exempt": is_exempt,
                "work_mode": work_mode,
                "location_name": loc_name,
                "has_leave_conflict": bool(conflict_info),
                "conflict_leave_id": conflict_info[0] if conflict_info else None,
                "conflict_leave_type": conflict_info[1] if conflict_info else None,
            }
            logs_data.append(item)

    start_record = (offset + 1) if total_records > 0 else 0
    end_record = min(offset + size_int, total_records)
    page_data = PageResult(
        items=logs_data,
        total_records=total_records,
        current_page=page_int,
        total_pages=total_pages,
        page_size=size_int,
        start_record=start_record,
        end_record=end_record,
        has_prev=page_int > 1,
        has_next=page_int < total_pages,
        prev_page=max(1, page_int - 1),
        next_page=min(total_pages, page_int + 1),
        page_numbers=generate_page_numbers(page_int, total_pages),
    )

    manual_employees = []
    if current_user.role in ["super_admin", "admin", "hr", "hr_admin"]:
        emp_q = (
            db.query(Employee)
            .options(joinedload(Employee.department))
            .filter(
                Employee.is_active == True,
                Employee.id != current_user.id,
            )
        )
        if current_user.role != "super_admin":
            emp_q = emp_q.filter(Employee.role != "super_admin")
        if current_user.role in ["hr", "hr_admin"]:
            emp_q = apply_subordinate_scope_filter(emp_q, current_user, Employee)
        manual_employees = emp_q.order_by(Employee.name.asc()).all()

    company = db.query(Company).first()
    from app.services.payroll_calculator import get_company_week_offs
    week_off_days = sorted(get_company_week_offs(company))
    is_today_week_off = today.weekday() in week_off_days
    available_years = list(range(today.year, today.year - 4, -1))

    from app.models.department import Department
    all_departments = db.query(Department).order_by(Department.name.asc()).all()

    verified_count = sum(1 for x in logs_data if not x["is_missed"] and not x["is_overridden"])
    exception_count = sum(1 for x in logs_data if x["is_missed"] or x["is_overridden"])

    context_payload = {
        "request": request,
        "user": current_user,
        "company": company,
        "all_departments": all_departments,
        "selected_department_id": dept_id_int or 0,
        "page_data": page_data,
        "logs": page_data.items,
        "total_count": len(logs_data),
        "verified_count": verified_count,
        "exception_count": exception_count,
        "selected_date": date or "",
        "selected_month": month or 0,
        "selected_year": year or 0,
        "available_years": available_years,
        "week_off_days": week_off_days,
        "is_today_week_off": is_today_week_off,
        "selected_status": status or "all",
        "selected_scope": effective_scope,
        "selected_role": role or "all",
        "is_higher_role": is_higher_role,
        "q": q or "",
        "manual_employees": manual_employees,
    }

    if request.headers.get("HX-Request"):
        return templates.TemplateResponse(
            request=request,
            name="attendance/partials/_log_table.html",
            context=context_payload
        )

    return templates.TemplateResponse(
        request=request, name="attendance/log.html", context=context_payload
    )



@router.post("/check-in")
async def check_in(
    request: Request,
    lat: Optional[float] = Form(None),
    lon: Optional[float] = Form(None),
    punch_reason: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    if current_user.role == "super_admin":
        if request.headers.get("HX-Request"):
            return HTMLResponse("")
        safe_target = get_safe_redirect(request, default="/dashboard")
        return RedirectResponse(url=safe_target, status_code=302)

    # 1. Validate Geofence
    geo_res = validate_punch_geofence(db, current_user, lat, lon)

    if not geo_res.is_allowed:
        if request.headers.get("HX-Request"):
            error_data = json.dumps({"message": geo_res.message or "Check-in outside office perimeter blocked.", "type": "error"})
            headers = {"HX-Trigger": f'{{"showErrorToast": {error_data}}}'}
            update_attendance_request_state(db, current_user, request)
            return templates.TemplateResponse(
                request,
                "attendance/partials/_topbar_widget.html",
                {"user": current_user, "punch_error": geo_res.message},
                headers=headers
            )

        safe_target = get_safe_redirect(request, default="/dashboard")
        separator = "&" if "?" in safe_target else "?"
        return RedirectResponse(
            url=f"{safe_target}{separator}error={quote_plus(geo_res.message or 'Punch outside allowed perimeter')}",
            status_code=302
        )

    today = get_ist_today()
    # Check if there is an active check-in (check_out is None)
    active_log = db.query(Attendance).filter(
        Attendance.employee_id == current_user.id,
        Attendance.date == today,
        Attendance.check_out == None
    ).first()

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
            new_value=f"Check-In at {now_time.strftime('%I:%M %p')}{loc_str} ({mode.upper()})",
        )
        db.add(audit)
        db.commit()
        notify_leave_work_conflict_on_checkin(db, current_user, today)
        from app.services.payroll_calculator import refresh_draft_payslip_for_employee
        refresh_draft_payslip_for_employee(db, current_user.id, today.month, today.year)

    if request.headers.get("HX-Request"):
        update_attendance_request_state(db, current_user, request)
        headers = {
            "HX-Trigger": json.dumps({
                "refreshAttendanceLogs": True,
                "showSuccessToast": {"message": "Checked in successfully! Attendance ledger updated."}
            })
        }
        return templates.TemplateResponse(
            request,
            "attendance/partials/_topbar_widget.html",
            {"user": current_user},
            headers=headers
        )

    safe_target = get_safe_redirect(request, default="/dashboard")
    return RedirectResponse(url=safe_target, status_code=302)


@router.post("/check-out")
async def check_out(
    request: Request,
    lat: Optional[float] = Form(None),
    lon: Optional[float] = Form(None),
    punch_reason: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    if current_user.role == "super_admin":
        if request.headers.get("HX-Request"):
            return HTMLResponse("")
        safe_target = get_safe_redirect(request, default="/dashboard")
        return RedirectResponse(url=safe_target, status_code=302)

    # 1. Validate Geofence
    geo_res = validate_punch_geofence(db, current_user, lat, lon)

    if not geo_res.is_allowed:
        if request.headers.get("HX-Request"):
            error_data = json.dumps({"message": geo_res.message or "Check-out outside office perimeter blocked.", "type": "error"})
            headers = {"HX-Trigger": f'{{"showErrorToast": {error_data}}}'}
            update_attendance_request_state(db, current_user, request)
            return templates.TemplateResponse(
                request,
                "attendance/partials/_topbar_widget.html",
                {"user": current_user, "punch_error": geo_res.message},
                headers=headers
            )

        safe_target = get_safe_redirect(request, default="/dashboard")
        separator = "&" if "?" in safe_target else "?"
        return RedirectResponse(
            url=f"{safe_target}{separator}error={quote_plus(geo_res.message or 'Punch outside allowed perimeter')}",
            status_code=302
        )

    today = get_ist_today()
    # Find the active check-in log to checkout
    log = db.query(Attendance).filter(
        Attendance.employee_id == current_user.id,
        Attendance.date == today,
        Attendance.check_out == None
    ).order_by(Attendance.check_in.desc()).first()

    if log:
        now_time = get_ist_now()
        log.check_out = now_time
        log.check_out_lat = lat
        log.check_out_lon = lon
        log.check_out_distance_m = geo_res.distance_meters
        log.check_out_in_range = geo_res.in_range
        log.check_out_location_name = geo_res.location_name
        if punch_reason and "lunch" in punch_reason.lower():
            log.override_reason = "Lunch Break"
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
            new_value=f"Check-Out at {now_time.strftime('%I:%M %p')}{loc_str} (Duration: {hrs}h {mins}m)",
        )
        db.add(audit)
        db.commit()
        notify_leave_work_conflict_on_checkin(db, current_user, today)
        from app.services.payroll_calculator import refresh_draft_payslip_for_employee
        refresh_draft_payslip_for_employee(db, current_user.id, today.month, today.year)

    if request.headers.get("HX-Request"):
        update_attendance_request_state(db, current_user, request)
        headers = {
            "HX-Trigger": json.dumps({
                "refreshAttendanceLogs": True,
                "showSuccessToast": {"message": "Checked out successfully! Attendance ledger updated."}
            })
        }
        return templates.TemplateResponse(
            request,
            "attendance/partials/_topbar_widget.html",
            {"user": current_user},
            headers=headers
        )

    safe_target = get_safe_redirect(request, default="/dashboard")
    return RedirectResponse(url=safe_target, status_code=302)


@router.post("/{log_id}/override")
async def override_attendance(
    log_id: int,
    request: Request,
    check_in_time: str = Form(None),
    check_out_time: str = Form(None),
    reason: str = Form("Manual HR Adjustment"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    log = db.query(Attendance).filter(Attendance.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Attendance record not found")

    if current_user.id == log.employee_id:
        raise HTTPException(
            status_code=403,
            detail="Operation not permitted: You cannot adjust your own attendance record."
        )

    # Scope & Hierarchy verification: Managers / Zone-HR can only override records of their assigned subordinates
    if not can_access_subordinate(current_user, log.employee):
        raise HTTPException(
            status_code=403,
            detail="Operation not permitted: You can only adjust attendance for employees within your reporting or zone scope."
        )

    old_val = f"In: {log.check_in}, Out: {log.check_out}"

    if check_in_time:
        h, m = map(int, check_in_time.split(":"))
        log.check_in = datetime.datetime.combine(log.date, datetime.time(h, m))

    if check_out_time:
        h, m = map(int, check_out_time.split(":"))
        log.check_out = datetime.datetime.combine(log.date, datetime.time(h, m))

    log.is_overridden = True
    log.override_reason = reason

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

    return RedirectResponse(url="/attendance", status_code=302)


@router.post("/manual")
async def manual_attendance_entry(
    request: Request,
    employee_id: int = Form(...),
    date: str = Form(...),
    check_in_time: str = Form(...),
    check_out_time: Optional[str] = Form(None),
    work_mode: str = Form("office"),
    reason: str = Form("Manual HR Entry"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Web-only endpoint for HR/Admin to manually log attendance for an employee who missed punching."""
    if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"]:
        raise HTTPException(
            status_code=403,
            detail="Only HR and Admin roles can create manual attendance entries.",
        )

    target_emp = db.query(Employee).filter(Employee.id == employee_id, Employee.is_active == True).first()
    if not target_emp:
        return flash_redirect(url="/attendance", message="Selected employee not found or inactive.", category="error")

    if current_user.id == target_emp.id:
        return flash_redirect(url="/attendance", message="You cannot add manual attendance for yourself.", category="error")

    assert_can_manage_employee(current_user, target_emp, "create manual attendance for")

    if (
        current_user.role in ["hr", "hr_admin"]
        and getattr(current_user, "hr_zone_scope", "all_zones") == "zone_only"
        and current_user.zone_id
        and target_emp.zone_id != current_user.zone_id
    ):
        raise HTTPException(
            status_code=403,
            detail="Operation not permitted: HR is restricted to their assigned operating zone.",
        )

    try:
        target_date = datetime.datetime.strptime(date.strip(), "%Y-%m-%d").date()
        in_h, in_m = map(int, check_in_time.strip().split(":"))
        check_in_dt = datetime.datetime.combine(target_date, datetime.time(in_h, in_m))
        check_out_dt = None
        if check_out_time and check_out_time.strip():
            out_h, out_m = map(int, check_out_time.strip().split(":"))
            check_out_dt = datetime.datetime.combine(target_date, datetime.time(out_h, out_m))
            if check_out_dt <= check_in_dt:
                return flash_redirect(
                    url="/attendance",
                    message="Check-out time must be later than check-in time.",
                    category="error",
                )
    except ValueError:
        return flash_redirect(url="/attendance", message="Invalid date or time format.", category="error")

    existing = (
        db.query(Attendance)
        .filter(Attendance.employee_id == target_emp.id, Attendance.date == target_date)
        .first()
    )
    if existing:
        return flash_redirect(
            url="/attendance",
            message=f"An attendance record already exists for {target_emp.name} on {target_date}. Use Override instead.",
            category="error",
        )

    safe_mode = work_mode.strip().lower() if work_mode and work_mode.strip().lower() in ["office", "wfh", "remote"] else "office"
    clean_reason = reason.strip() or "Manual HR Entry"
    exp_hours, exp_half_hours = get_snapshot_hours_for_day(db, target_emp.id, target_date)

    new_log = Attendance(
        employee_id=target_emp.id,
        date=target_date,
        check_in=check_in_dt,
        check_out=check_out_dt,
        is_overridden=True,
        override_reason=clean_reason,
        work_mode=safe_mode,
        expected_hours=exp_hours,
        expected_half_day_hours=exp_half_hours,
    )
    db.add(new_log)
    db.flush()

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="MANUAL_ATTENDANCE_CREATED",
        entity="Attendance",
        entity_id=new_log.id,
        old_value="None",
        new_value=f"Employee: {target_emp.name}, Date: {target_date}, In: {check_in_dt}, Out: {check_out_dt}, Mode: {safe_mode}",
    )
    db.add(audit)
    db.commit()
    from app.services.payroll_calculator import refresh_draft_payslip_for_employee
    refresh_draft_payslip_for_employee(db, target_emp.id, target_date.month, target_date.year)

    return flash_redirect(
        url="/attendance",
        message=f"Manual attendance recorded for {target_emp.name} on {target_date}.",
        category="success",
    )


# =========================================================================
# ATTENDANCE EXCEL EXPORT ENDPOINTS
# =========================================================================

@router.get("/export-excel")
async def export_attendance_logs_excel(
    q: Optional[str] = None,
    date: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    status: Optional[str] = None,
    scope: Optional[str] = None,
    role: Optional[str] = None,
    department_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Exports daily or filtered attendance punch records to Excel."""
    from collections import defaultdict
    is_higher_role = current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]
    if not is_higher_role:
        effective_scope = "my"
    elif current_user.role in ["super_admin", "admin"]:
        effective_scope = "team"
    else:
        effective_scope = "my" if scope == "my" else "team"

    query = db.query(Attendance).join(Employee, Attendance.employee_id == Employee.id)

    if effective_scope == "my":
        query = query.filter(Attendance.employee_id == current_user.id)
    elif current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(query, current_user, Employee)
    else:
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")

    if effective_scope == "team" and role and role.strip() and role.strip() != "all":
        query = query.filter(Employee.role == role.strip())

    today = get_ist_today()
    if date and date.strip():
        query = query.filter(Attendance.date == date.strip())
    elif (year and year > 0) or (month and 1 <= month <= 12):
        import calendar as _cal
        sel_yr = year if (year and year > 0) else today.year
        if month and 1 <= month <= 12:
            _, last_day = _cal.monthrange(sel_yr, month)
            m_start = datetime.date(sel_yr, month, 1)
            m_end = datetime.date(sel_yr, month, last_day)
            query = query.filter(Attendance.date >= m_start, Attendance.date <= m_end)
        else:
            query = query.filter(
                Attendance.date >= datetime.date(sel_yr, 1, 1),
                Attendance.date <= datetime.date(sel_yr, 12, 31),
            )
    else:
        # When filtering specifically for missed check-outs with no date/month/year filter,
        # show ALL unfixed past missed punches so older unresolved records aren't hidden.
        if not (status and status.strip().lower() == "missed"):
            window_start = today - datetime.timedelta(days=45)
            query = query.filter(Attendance.date >= window_start)

    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        id_conditions = []
        last_segment = search_raw.rsplit("-", 1)[-1].strip() if "-" in search_raw else ""
        if last_segment and last_segment.isdigit():
            id_conditions.append(Employee.id == int(last_segment))
        digits_only = "".join(filter(str.isdigit, search_raw))
        if digits_only:
            try:
                id_conditions.append(Employee.id == int(digits_only))
            except ValueError:
                pass
            if len(digits_only) < 4:
                id_conditions.append(cast(Employee.id, String).ilike(f"%{digits_only.lstrip('0') or '0'}%"))
        query = query.filter(
            (Employee.name.ilike(search_term))
            | (Employee.email.ilike(search_term))
            | (cast(Attendance.date, String).ilike(search_term))
            | (or_(*id_conditions) if id_conditions else False)
        )

    raw_logs = query.order_by(Attendance.date.desc(), Attendance.check_in.asc(), Attendance.id.asc()).all()

    company = db.query(Company).first()
    standard_hours, half_day_hours = get_company_hour_targets(db, company)

    grouped = defaultdict(list)
    for log in raw_logs:
        grouped[(log.date, log.employee_id)].append(log)

    logs_data = []
    today = get_ist_today()
    now_ist = get_ist_now()

    for (log_date, emp_id), group_logs in grouped.items():
        employee = group_logs[0].employee
        total_seconds = 0
        is_overridden = False
        is_missed = False
        override_reason = ""

        for log in group_logs:
            if log.is_overridden:
                is_overridden = True
                override_reason = log.override_reason

            start = log.check_in
            if not start and not log.check_out:
                continue

            if log.check_out:
                end = log.check_out
            else:
                if log.date < today:
                    end = log.check_in
                    is_missed = True
                else:
                    end = now_ist

            if start and end:
                diff = (end - start).total_seconds()
                total_seconds += max(0, diff)

        has_active_session = any(not l.check_out and l.date == today for l in group_logs)
        day_std_hours, _ = resolve_group_hour_targets(group_logs, standard_hours, half_day_hours)
        if not is_missed and not has_active_session and not is_overridden and total_seconds < (day_std_hours * 3600):
            is_missed = True

        if status and status.strip() and status.strip() != "all":
            st = status.strip().lower()
            if st == "missed" and not is_missed:
                continue
            elif st == "overridden" and not is_overridden:
                continue
            elif st == "normal" and (is_missed or is_overridden):
                continue

        hrs = int(total_seconds // 3600)
        mins = int((total_seconds % 3600) // 60)
        hours_str = f"{hrs}h {mins}m"

        in_time_str = group_logs[0].check_in.strftime('%I:%M %p') if group_logs[0].check_in else "—"
        if not group_logs[0].check_in and not group_logs[-1].check_out:
            out_time_str = "—"
        else:
            out_time_str = group_logs[-1].check_out.strftime('%I:%M %p') if group_logs[-1].check_out else ("Active" if log_date == today else "Missed")

        work_mode = group_logs[0].work_mode or ("wfh" if group_logs[0].wfh_request_id else "office")
        if work_mode == "wfh":
            status_label = "WFH"
        elif hrs >= 8:
            status_label = "Present"
        elif hrs >= 4:
            status_label = "Half Day"
        else:
            status_label = "Short Shift"

        item = {
            "date": log_date,
            "employee": employee,
            "in_time_str": in_time_str,
            "out_time_str": out_time_str,
            "hours_str": hours_str,
            "status_label": status_label,
            "is_overridden": is_overridden,
            "override_reason": override_reason,
        }

        logs_data.append(item)

    company = db.query(Company).first()
    return export_attendance_excel(logs_data, company, date_filter=date)


@router.get("/export-monthly-matrix")
async def export_monthly_matrix_endpoint(
    month: Optional[int] = None,
    year: Optional[int] = None,
    dept_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Exports full 31-day attendance timesheet matrix for a given month and year."""
    today = get_ist_today()
    sel_month = month if (month and 1 <= month <= 12) else today.month
    sel_year = year if (year and year > 2000) else today.year

    emp_query = db.query(Employee).filter(Employee.is_active == True, Employee.role != "super_admin")
    if current_user.role in ["manager", "hr", "hr_admin"]:
        emp_query = apply_subordinate_scope_filter(emp_query, current_user, Employee)
    elif dept_id and dept_id > 0:
        emp_query = emp_query.filter(Employee.department_id == dept_id)

    employees = emp_query.order_by(Employee.name.asc()).all()

    import calendar
    _, days_in_month = calendar.monthrange(sel_year, sel_month)
    start_date = datetime.date(sel_year, sel_month, 1)
    end_date = datetime.date(sel_year, sel_month, days_in_month)

    attendance_records = db.query(Attendance).filter(
        Attendance.date >= start_date,
        Attendance.date <= end_date
    ).all()

    from collections import defaultdict
    grouped_matrix = defaultdict(lambda: {"days": {}})
    for rec in attendance_records:
        d_str = rec.date.strftime("%Y-%m-%d")
        work_mode = rec.work_mode or ("wfh" if rec.wfh_request_id else "office")
        if work_mode == "wfh":
            grouped_matrix[rec.employee_id]["days"][d_str] = "W"
        elif rec.check_in and rec.check_out:
            hrs = (rec.check_out - rec.check_in).total_seconds() / 3600.0
            grouped_matrix[rec.employee_id]["days"][d_str] = "P" if hrs >= 7.5 else ("HD" if hrs >= 3.5 else "P")
        else:
            grouped_matrix[rec.employee_id]["days"][d_str] = "P"

    company = db.query(Company).first()
    return export_attendance_monthly_matrix_excel(employees, grouped_matrix, sel_month, sel_year, company)


@router.get("/calendar-data")
async def get_attendance_calendar_data(
    year: Optional[int] = None,
    month: Optional[int] = None,
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Returns monthly attendance grid data (P, WFH, WO, !, ADJ) for the Web Calendar modal."""
    import calendar as _cal
    from collections import defaultdict
    from fastapi.responses import JSONResponse
    from app.services.payroll_calculator import get_company_week_offs

    today = get_ist_today()
    now_ist = get_ist_now()
    sel_year = year if year and 2000 <= year <= 2100 else today.year
    sel_month = month if month and 1 <= month <= 12 else today.month

    target_emp = current_user
    target_emp_id = current_user.id
    target_emp_name = current_user.name
    if employee_id and employee_id != current_user.id:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin", "manager"]:
            return JSONResponse({"detail": "Unauthorized"}, status_code=403)
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not target_emp:
            return JSONResponse({"detail": "Employee not found"}, status_code=404)
        if not can_access_subordinate(current_user, target_emp) and current_user.role not in ["super_admin", "admin"]:
            return JSONResponse({"detail": "Unauthorized"}, status_code=403)
        target_emp_id = target_emp.id
        target_emp_name = target_emp.name

    _, last_day = _cal.monthrange(sel_year, sel_month)
    m_start = datetime.date(sel_year, sel_month, 1)
    m_end = datetime.date(sel_year, sel_month, last_day)

    company = db.query(Company).first()
    week_off_days = sorted(get_company_week_offs(company))
    standard_hours, half_day_hours = get_company_hour_targets(db, company)

    rows = (
        db.query(Attendance)
        .filter(
            Attendance.employee_id == target_emp_id,
            Attendance.date >= m_start,
            Attendance.date <= m_end,
        )
        .order_by(Attendance.date.asc(), Attendance.check_in.asc())
        .all()
    )

    grouped = defaultdict(list)
    for r in rows:
        grouped[r.date.strftime("%Y-%m-%d")].append(r)

    from app.models.leave import LeaveApplication, WfhRequest

    days = {}
    summary = {
        "present": 0,
        "wfh": 0,
        "missed": 0,
        "overridden": 0,
        "leave": 0,
        "pending": 0,
        "rejected": 0,
        "lapsed": 0,
        "holiday": 0,
        "absent": 0,
    }

    holiday_query = db.query(CompanyHoliday).filter(
        CompanyHoliday.date >= m_start,
        CompanyHoliday.date <= m_end,
    )
    if target_emp.zone_id:
        holiday_query = holiday_query.filter(
            or_(CompanyHoliday.zone_id.is_(None), CompanyHoliday.zone_id == target_emp.zone_id)
        )
    else:
        holiday_query = holiday_query.filter(CompanyHoliday.zone_id.is_(None))
    holiday_by_date = {}
    for hol in holiday_query.all():
        h_iso = hol.date.strftime("%Y-%m-%d")
        if h_iso not in holiday_by_date or hol.zone_id is not None:
            holiday_by_date[h_iso] = {
                "name": hol.name,
                "is_optional": bool(hol.is_optional),
            }

    tracked_statuses = ["approved", "pending", "rejected", "lapsed"]
    status_rank = {"approved": 4, "pending": 3, "rejected": 2, "lapsed": 1}

    all_leaves = (
        db.query(LeaveApplication)
        .filter(
            LeaveApplication.employee_id == target_emp_id,
            LeaveApplication.status.in_(tracked_statuses),
            LeaveApplication.start_date <= m_end,
            LeaveApplication.end_date >= m_start,
        )
        .all()
    )
    all_wfh = (
        db.query(WfhRequest)
        .filter(
            WfhRequest.employee_id == target_emp_id,
            WfhRequest.status.in_(tracked_statuses),
            WfhRequest.start_date <= m_end,
            WfhRequest.end_date >= m_start,
        )
        .all()
    )

    leave_by_date = {}
    for lv in all_leaves:
        lv_status = (lv.status or "").lower()
        lv_rank = status_rank.get(lv_status, 0)
        cur = max(lv.start_date, m_start)
        end_d = min(lv.end_date, m_end)
        while cur <= end_d:
            iso = cur.strftime("%Y-%m-%d")
            existing = leave_by_date.get(iso)
            if not existing or lv_rank >= status_rank.get(existing["status"], 0):
                leave_by_date[iso] = {
                    "type": lv.leave_type.name if lv.leave_type else "Leave",
                    "status": lv_status,
                    "reason": lv.reason or "",
                    "is_half_day": bool(lv.is_half_day),
                }
            cur += datetime.timedelta(days=1)

    wfh_by_date = {}
    for wf in all_wfh:
        wf_status = (wf.status or "").lower()
        wf_rank = status_rank.get(wf_status, 0)
        cur = max(wf.start_date, m_start)
        end_d = min(wf.end_date, m_end)
        while cur <= end_d:
            iso = cur.strftime("%Y-%m-%d")
            existing = wfh_by_date.get(iso)
            if not existing or wf_rank >= status_rank.get(existing["status"], 0):
                wfh_by_date[iso] = {
                    "status": wf_status,
                    "reason": wf.reason or ("Direct WFH Allocation" if wf.is_direct_allocation else "Work From Home"),
                    "is_half_day": bool(wf.is_half_day),
                }
            cur += datetime.timedelta(days=1)

    for day_num in range(1, last_day + 1):
        d_date = datetime.date(sel_year, sel_month, day_num)
        d_iso = d_date.strftime("%Y-%m-%d")
        group_logs = grouped.get(d_iso)
        leave_entry = leave_by_date.get(d_iso)
        wfh_entry = wfh_by_date.get(d_iso)
        holiday_entry = holiday_by_date.get(d_iso)
        is_wo = d_date.weekday() in week_off_days

        if group_logs:
            total_seconds = 0.0
            sessions = []
            is_overridden = False
            override_reason = ""
            is_missed = False

            for log in group_logs:
                if log.is_overridden:
                    is_overridden = True
                    override_reason = log.override_reason or ""
                start = log.check_in
                if not start and not log.check_out:
                    sessions.append("No Punch")
                    continue
                if log.check_out:
                    end = log.check_out
                    out_str = log.check_out.strftime("%I:%M %p")
                elif log.date < today:
                    end = log.check_in
                    out_str = "Missed"
                    is_missed = True
                else:
                    end = now_ist
                    out_str = "Active"
                if start and end:
                    total_seconds += max(0.0, (end - start).total_seconds())
                in_str = log.check_in.strftime("%I:%M %p") if log.check_in else "--"
                sessions.append(f"{in_str} - {out_str}")

            has_active = any(not l.check_out and l.date == today for l in group_logs)
            has_half_day_approved = (
                (leave_entry and leave_entry["status"] == "approved" and leave_entry.get("is_half_day"))
                or (wfh_entry and wfh_entry["status"] == "approved" and wfh_entry.get("is_half_day"))
            )
            day_std_hours, day_half_hours = resolve_group_hour_targets(group_logs, standard_hours, half_day_hours)
            required_hours = day_half_hours if has_half_day_approved else day_std_hours
            if not is_missed and not has_active and not is_overridden and total_seconds < (required_hours * 3600):
                is_missed = True

            hrs = int(total_seconds // 3600)
            mins = int((total_seconds % 3600) // 60)
            total_active_str = f"{hrs:02d}h {mins:02d}m"

            latest = group_logs[0]
            work_mode = latest.work_mode or ("wfh" if latest.wfh_request_id else "office")
            is_wfh = work_mode == "wfh" or (wfh_entry and wfh_entry["status"] == "approved")

            if is_overridden:
                tag = "ADJ"
                summary["overridden"] += 1
            elif is_missed:
                tag = "!"
                summary["missed"] += 1
            elif is_wfh:
                tag = "WFH-WO" if (is_wo and not holiday_entry) else "P-WFH"
                work_mode = "wfh"
                summary["wfh"] += 1
            else:
                tag = "P-WO" if (is_wo and not holiday_entry) else "P"
                summary["present"] += 1

            days[d_iso] = {
                "tag": tag,
                "work_mode": work_mode,
                "total_active": total_active_str,
                "sessions": ", ".join(sessions),
                "is_missed": is_missed,
                "is_overridden": is_overridden,
                "is_active": has_active,
                "override_reason": override_reason,
                "leave_info": leave_entry,
                "wfh_info": wfh_entry,
                "holiday_info": holiday_entry,
                "worked_on_holiday": bool(holiday_entry),
                "is_week_off": bool(is_wo),
                "has_leave_conflict": bool(
                    leave_entry and leave_entry["status"] == "approved" and not leave_entry.get("is_half_day")
                ),
            }
        elif leave_entry and leave_entry["status"] == "approved":
            days[d_iso] = {
                "tag": "LV",
                "work_mode": "leave",
                "total_active": "00h 00m",
                "sessions": "",
                "is_missed": False,
                "is_overridden": False,
                "is_active": False,
                "override_reason": "",
                "leave_info": leave_entry,
                "wfh_info": wfh_entry,
                "holiday_info": holiday_entry,
                "has_leave_conflict": False,
            }
            summary["leave"] += 1
        elif wfh_entry and wfh_entry["status"] == "approved" and d_date >= today:
            days[d_iso] = {
                "tag": "WFH",
                "work_mode": "wfh",
                "total_active": "00h 00m",
                "sessions": "",
                "is_missed": False,
                "is_overridden": False,
                "is_active": False,
                "override_reason": "",
                "leave_info": leave_entry,
                "wfh_info": wfh_entry,
                "holiday_info": holiday_entry,
                "has_leave_conflict": False,
            }
            summary["wfh"] += 1
        elif holiday_entry:
            days[d_iso] = {
                "tag": "HOL",
                "work_mode": "holiday",
                "total_active": "00h 00m",
                "sessions": "",
                "is_missed": False,
                "is_overridden": False,
                "is_active": False,
                "override_reason": "",
                "leave_info": leave_entry,
                "wfh_info": wfh_entry,
                "holiday_info": holiday_entry,
                "has_leave_conflict": False,
            }
            summary["holiday"] += 1
        elif leave_entry or wfh_entry:
            lv_status = leave_entry["status"] if leave_entry else ""
            wf_status = wfh_entry["status"] if wfh_entry else ""
            best_status = lv_status if status_rank.get(lv_status, 0) >= status_rank.get(wf_status, 0) else wf_status
            work_mode = "leave" if (leave_entry and lv_status == best_status) else "wfh"
            if best_status == "pending":
                tag = "PEND"
                summary["pending"] += 1
            elif best_status == "rejected":
                tag = "REJ"
                summary["rejected"] += 1
            else:
                tag = "LAP"
                summary["lapsed"] += 1

            days[d_iso] = {
                "tag": tag,
                "work_mode": work_mode,
                "total_active": "00h 00m",
                "sessions": "",
                "is_missed": False,
                "is_overridden": False,
                "is_active": False,
                "override_reason": "",
                "leave_info": leave_entry,
                "wfh_info": wfh_entry,
                "holiday_info": holiday_entry,
                "has_leave_conflict": False,
            }
        elif d_date < today and not is_wo and (not target_emp.joining_date or d_date >= target_emp.joining_date):
            days[d_iso] = {
                "tag": "ABS",
                "work_mode": "absent",
                "total_active": "00h 00m",
                "sessions": "",
                "is_missed": False,
                "is_overridden": False,
                "is_active": False,
                "override_reason": "",
                "leave_info": None,
                "wfh_info": wfh_entry,
                "holiday_info": None,
            }
            summary["absent"] += 1

    return {
        "year": sel_year,
        "month": sel_month,
        "today": today.strftime("%Y-%m-%d"),
        "employee_id": target_emp_id,
        "employee_name": target_emp_name,
        "week_off_days": week_off_days,
        "days": days,
        "summary": summary,
    }
