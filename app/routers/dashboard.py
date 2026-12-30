import datetime
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy import distinct, func, or_
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.dependencies import require_auth
from app.models.attendance import Attendance
from app.models.company import Company, CompanyHoliday
from app.models.document import EmployeeDocument
from app.models.employee import Employee
from app.models.leave import LeaveApplication, LeaveBalance, LeaveType, WfhRequest
from app.models.payroll import Payslip
from app.routers.leaves import auto_lapse_pending_requests
from app.services.attendance_policy import get_company_hour_targets, resolve_group_hour_targets
from app.services.payroll_calculator import compute_payroll_breakdown
from app.templates_config import templates
from app.utils.permissions import apply_subordinate_scope_filter
from app.utils.timezone import get_ist_now, get_ist_today

router = APIRouter()


def _get_greeting() -> str:
    hr = get_ist_now().hour
    if hr < 12:
        return "Good morning"
    if hr < 17:
        return "Good afternoon"
    return "Good evening"


def _compute_pending_counts(db: Session, current_user: Employee) -> Dict[str, int]:
    """Compute RBAC-scoped pending counts for Dashboard cards & sidebar badges."""
    counts = {"pending_approvals": 0, "pending_docs": 0, "draft_payslips": 0}
    role = current_user.role

    if role in ("super_admin", "admin", "hr", "hr_admin", "manager"):
        lv_q = (
            db.query(LeaveApplication.id)
            .join(Employee, LeaveApplication.employee_id == Employee.id)
            .filter(
                LeaveApplication.status == "pending",
                LeaveApplication.employee_id != current_user.id,
            )
        )
        wfh_q = (
            db.query(WfhRequest.id)
            .join(Employee, WfhRequest.employee_id == Employee.id)
            .filter(
                WfhRequest.status == "pending",
                WfhRequest.employee_id != current_user.id,
            )
        )
        if role in ("hr", "hr_admin", "manager"):
            lv_q = apply_subordinate_scope_filter(lv_q, current_user, Employee)
            wfh_q = apply_subordinate_scope_filter(wfh_q, current_user, Employee)
        counts["pending_approvals"] = lv_q.count() + wfh_q.count()

    if role in ("super_admin", "admin", "hr", "hr_admin"):
        doc_q = (
            db.query(EmployeeDocument.id)
            .join(Employee, EmployeeDocument.employee_id == Employee.id)
            .filter(EmployeeDocument.status == "pending")
        )
        pay_q = (
            db.query(Payslip.id)
            .join(Employee, Payslip.employee_id == Employee.id)
            .filter(Payslip.status == "draft")
        )
        if role in ("hr", "hr_admin"):
            doc_q = apply_subordinate_scope_filter(doc_q, current_user, Employee)
            pay_q = apply_subordinate_scope_filter(pay_q, current_user, Employee)
        counts["pending_docs"] = doc_q.count()
        counts["draft_payslips"] = pay_q.count()

    return counts


def _build_attendance_chart_data(
    db: Session,
    scoped_emp_ids: List[int],
    today: datetime.date,
) -> Dict[str, Any]:
    """Build today's donut breakdown and last-7-days trend in 3 batch queries."""
    total_staff = len(scoped_emp_ids)
    start_7 = today - datetime.timedelta(days=6)

    if not scoped_emp_ids:
        empty_days = [
            {
                "label": (start_7 + datetime.timedelta(days=i)).strftime("%a %d"),
                "office": 0,
                "wfh": 0,
                "remote": 0,
                "leave": 0,
            }
            for i in range(7)
        ]
        return {
            "today_breakdown": {
                "office": 0,
                "wfh": 0,
                "remote": 0,
                "on_leave": 0,
                "not_checked_in": 0,
                "total": 0,
            },
            "last_7_days": empty_days,
        }

    att_rows = (
        db.query(Attendance.date, Attendance.employee_id, Attendance.work_mode)
        .filter(
            Attendance.employee_id.in_(scoped_emp_ids),
            Attendance.date >= start_7,
            Attendance.date <= today,
            Attendance.check_in.isnot(None),
        )
        .all()
    )
    day_office: Dict[datetime.date, Set[int]] = {}
    day_wfh_punch: Dict[datetime.date, Set[int]] = {}
    day_remote: Dict[datetime.date, Set[int]] = {}
    for d, emp_id, wmode in att_rows:
        mode = (wmode or "office").lower()
        if mode == "wfh":
            day_wfh_punch.setdefault(d, set()).add(emp_id)
        elif mode == "remote":
            day_remote.setdefault(d, set()).add(emp_id)
        else:
            day_office.setdefault(d, set()).add(emp_id)

    wfh_req_rows = (
        db.query(WfhRequest.employee_id, WfhRequest.start_date, WfhRequest.end_date)
        .filter(
            WfhRequest.employee_id.in_(scoped_emp_ids),
            WfhRequest.status == "approved",
            WfhRequest.start_date <= today,
            WfhRequest.end_date >= start_7,
        )
        .all()
    )
    day_wfh_req: Dict[datetime.date, Set[int]] = {}
    for emp_id, s_date, e_date in wfh_req_rows:
        cur = max(s_date, start_7)
        end_d = min(e_date, today)
        while cur <= end_d:
            day_wfh_req.setdefault(cur, set()).add(emp_id)
            cur += datetime.timedelta(days=1)

    lv_rows = (
        db.query(LeaveApplication.employee_id, LeaveApplication.start_date, LeaveApplication.end_date)
        .filter(
            LeaveApplication.employee_id.in_(scoped_emp_ids),
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= today,
            LeaveApplication.end_date >= start_7,
        )
        .all()
    )
    day_leave: Dict[datetime.date, Set[int]] = {}
    for emp_id, s_date, e_date in lv_rows:
        cur = max(s_date, start_7)
        end_d = min(e_date, today)
        while cur <= end_d:
            day_leave.setdefault(cur, set()).add(emp_id)
            cur += datetime.timedelta(days=1)

    def _resolve_day(d: datetime.date):
        # Matches attendance calendar: approved WFH request counts as WFH
        # even if HR allocated WFH after the employee already checked in.
        wfh_set = day_wfh_punch.get(d, set()) | day_wfh_req.get(d, set())
        rem_set = day_remote.get(d, set()) - wfh_set
        off_set = day_office.get(d, set()) - wfh_set - rem_set
        lv_set = day_leave.get(d, set()) - wfh_set - rem_set - off_set
        return off_set, wfh_set, rem_set, lv_set

    last_7_days: List[Dict[str, Any]] = []
    for i in range(7):
        d = start_7 + datetime.timedelta(days=i)
        off_set, wfh_set, rem_set, lv_set = _resolve_day(d)
        last_7_days.append(
            {
                "label": d.strftime("%a %d"),
                "office": len(off_set),
                "wfh": len(wfh_set),
                "remote": len(rem_set),
                "leave": len(lv_set),
            }
        )

    today_off, today_wfh, today_rem, today_lv = _resolve_day(today)
    not_in = max(
        0, total_staff - len(today_off) - len(today_wfh) - len(today_rem) - len(today_lv)
    )

    return {
        "today_breakdown": {
            "office": len(today_off),
            "wfh": len(today_wfh),
            "remote": len(today_rem),
            "on_leave": len(today_lv),
            "not_checked_in": not_in,
            "total": total_staff,
        },
        "last_7_days": last_7_days,
    }


def _get_upcoming_holidays(
    db: Session,
    current_user: Employee,
    today: datetime.date,
    limit: int = 3,
) -> List[Dict[str, Any]]:
    q = db.query(CompanyHoliday).filter(
        CompanyHoliday.is_optional == False,
        CompanyHoliday.date >= today,
    )
    if current_user.role not in ("super_admin", "admin"):
        if current_user.zone_id:
            q = q.filter(
                or_(
                    CompanyHoliday.zone_id.is_(None),
                    CompanyHoliday.zone_id == current_user.zone_id,
                )
            )
        else:
            q = q.filter(CompanyHoliday.zone_id.is_(None))
    rows = q.order_by(CompanyHoliday.date.asc()).limit(limit).all()
    items: List[Dict[str, Any]] = []
    for h in rows:
        days_away = (h.date - today).days
        items.append(
            {
                "name": h.name,
                "date_label": h.date.strftime("%a, %d %b %Y"),
                "days_away": days_away,
                "when_label": "Today" if days_away == 0 else ("Tomorrow" if days_away == 1 else f"In {days_away} days"),
            }
        )
    return items


def _get_missed_punches_count(
    db: Session,
    scoped_emp_ids: List[int],
    today: datetime.date,
) -> int:
    if not scoped_emp_ids:
        return 0
    return (
        db.query(func.count(distinct(Attendance.id)))
        .filter(
            Attendance.employee_id.in_(scoped_emp_ids),
            Attendance.date < today,
            Attendance.check_in.isnot(None),
            Attendance.check_out.is_(None),
            Attendance.is_overridden == False,
        )
        .scalar()
        or 0
    )


def _format_period(s_date: datetime.date, e_date: datetime.date) -> str:
    if s_date == e_date:
        return s_date.strftime("%d %b")
    if s_date.year == e_date.year and s_date.month == e_date.month:
        return f"{s_date.strftime('%d')}–{e_date.strftime('%d %b')}"
    return f"{s_date.strftime('%d %b')}–{e_date.strftime('%d %b')}"


def _get_action_required_items(
    db: Session,
    current_user: Employee,
    include_kyc: bool = True,
    limit: int = 5,
) -> List[Dict[str, Any]]:
    """Return top RBAC-scoped pending Leave, WFH, and (optionally) KYC items."""
    items: List[Dict[str, Any]] = []
    role = current_user.role

    lv_q = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.employee), joinedload(LeaveApplication.leave_type))
        .join(Employee, LeaveApplication.employee_id == Employee.id)
        .filter(
            LeaveApplication.status == "pending",
            LeaveApplication.employee_id != current_user.id,
        )
    )
    wfh_q = (
        db.query(WfhRequest)
        .options(joinedload(WfhRequest.employee))
        .join(Employee, WfhRequest.employee_id == Employee.id)
        .filter(
            WfhRequest.status == "pending",
            WfhRequest.employee_id != current_user.id,
        )
    )
    if role in ("hr", "hr_admin", "manager"):
        lv_q = apply_subordinate_scope_filter(lv_q, current_user, Employee)
        wfh_q = apply_subordinate_scope_filter(wfh_q, current_user, Employee)

    for lv in lv_q.order_by(LeaveApplication.created_at.desc()).limit(limit).all():
        d_val = lv.total_days or 1.0
        d_txt = f"{int(d_val)}" if float(d_val).is_integer() else f"{d_val:.1f}"
        lt_name = lv.leave_type.name if lv.leave_type else "Leave"
        items.append(
            {
                "kind": "Leave",
                "employee_name": lv.employee.name if lv.employee else "Employee",
                "summary": f"{lt_name} · {d_txt}d ({_format_period(lv.start_date, lv.end_date)})",
                "sort_ts": lv.created_at or datetime.datetime.min,
                "url": "/leaves?scope=team&tab=approvals",
                "badge_cls": "bg-amber-50 text-amber-800 border-amber-200",
            }
        )

    for wf in wfh_q.order_by(WfhRequest.created_at.desc()).limit(limit).all():
        d_val = wf.total_days or 1.0
        d_txt = f"{int(d_val)}" if float(d_val).is_integer() else f"{d_val:.1f}"
        items.append(
            {
                "kind": "WFH",
                "employee_name": wf.employee.name if wf.employee else "Employee",
                "summary": f"Work From Home · {d_txt}d ({_format_period(wf.start_date, wf.end_date)})",
                "sort_ts": wf.created_at or datetime.datetime.min,
                "url": "/leaves?scope=team&tab=approvals",
                "badge_cls": "bg-teal-50 text-teal-800 border-teal-200",
            }
        )

    if include_kyc and role in ("super_admin", "admin", "hr", "hr_admin"):
        doc_q = (
            db.query(EmployeeDocument)
            .options(joinedload(EmployeeDocument.employee), joinedload(EmployeeDocument.document_type))
            .join(Employee, EmployeeDocument.employee_id == Employee.id)
            .filter(EmployeeDocument.status == "pending")
        )
        if role in ("hr", "hr_admin"):
            doc_q = apply_subordinate_scope_filter(doc_q, current_user, Employee)
        for doc in doc_q.order_by(EmployeeDocument.uploaded_at.desc()).limit(limit).all():
            title = doc.document_type.title if doc.document_type else (doc.custom_title or doc.file_name)
            items.append(
                {
                    "kind": "KYC",
                    "employee_name": doc.employee.name if doc.employee else "Employee",
                    "summary": f"Document pending review · {title}",
                    "sort_ts": doc.uploaded_at or datetime.datetime.min,
                    "url": "/documents/compliance",
                    "badge_cls": "bg-sky-50 text-sky-800 border-sky-200",
                }
            )

    items.sort(key=lambda x: x["sort_ts"], reverse=True)
    return items[:limit]


def _get_whos_off_today(
    db: Session,
    scoped_emp_ids: List[int],
    today: datetime.date,
    limit: int = 8,
) -> List[Dict[str, str]]:
    if not scoped_emp_ids:
        return []
    result: List[Dict[str, str]] = []
    seen_ids: Set[int] = set()

    lv_rows = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.employee), joinedload(LeaveApplication.leave_type))
        .filter(
            LeaveApplication.employee_id.in_(scoped_emp_ids),
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= today,
            LeaveApplication.end_date >= today,
        )
        .all()
    )
    for lv in lv_rows:
        if lv.employee_id in seen_ids:
            continue
        seen_ids.add(lv.employee_id)
        lt = lv.leave_type.name if lv.leave_type else "Leave"
        if lv.is_half_day:
            lt = f"{lt} (Half Day)"
        result.append(
            {
                "name": lv.employee.name if lv.employee else "Employee",
                "kind": "On Leave",
                "detail": lt,
                "badge_cls": "bg-amber-50 text-amber-800 border-amber-200",
            }
        )

    wfh_rows = (
        db.query(WfhRequest)
        .options(joinedload(WfhRequest.employee))
        .filter(
            WfhRequest.employee_id.in_(scoped_emp_ids),
            WfhRequest.status == "approved",
            WfhRequest.start_date <= today,
            WfhRequest.end_date >= today,
        )
        .all()
    )
    for wf in wfh_rows:
        if wf.employee_id in seen_ids:
            continue
        seen_ids.add(wf.employee_id)
        detail = "Half Day WFH" if wf.is_half_day else "Full Day WFH"
        result.append(
            {
                "name": wf.employee.name if wf.employee else "Employee",
                "kind": "WFH",
                "detail": detail,
                "badge_cls": "bg-teal-50 text-teal-800 border-teal-200",
            }
        )

    result.sort(key=lambda x: (0 if x["kind"] == "On Leave" else 1, x["name"].lower()))
    return result[:limit]


def _get_personal_recent_attendance(
    db: Session,
    employee: Employee,
    company: Optional[Company],
    today: datetime.date,
    limit: int = 5,
) -> List[Dict[str, Any]]:
    std_h, half_h = get_company_hour_targets(db, company)
    rows = (
        db.query(Attendance)
        .filter(Attendance.employee_id == employee.id)
        .order_by(Attendance.date.desc(), Attendance.check_in.desc(), Attendance.id.desc())
        .limit(25)
        .all()
    )
    grouped: Dict[datetime.date, List[Attendance]] = {}
    for r in rows:
        if r.date not in grouped and len(grouped) >= limit:
            break
        grouped.setdefault(r.date, []).append(r)

    now_ist = get_ist_now()
    items: List[Dict[str, Any]] = []
    for d in sorted(grouped.keys(), reverse=True):
        day_logs = grouped[d]
        total_secs = 0.0
        is_missed = False
        is_overridden = any(bool(l.is_overridden) for l in day_logs)
        has_active = False
        first_in = None
        last_out = None
        work_mode = "office"

        for l in sorted(day_logs, key=lambda x: (x.check_in or datetime.datetime.max, x.id or 0)):
            if l.check_in and first_in is None:
                first_in = l.check_in
            if l.check_out:
                last_out = l.check_out
            if l.work_mode:
                work_mode = l.work_mode
            if l.check_in and l.check_out:
                total_secs += max(0.0, (l.check_out - l.check_in).total_seconds())
            elif l.check_in:
                if l.date < today:
                    is_missed = True
                else:
                    has_active = True
                    total_secs += max(0.0, (now_ist - l.check_in).total_seconds())

        day_std, _ = resolve_group_hour_targets(day_logs, std_h, half_h)
        if not is_missed and not has_active and not is_overridden and total_secs < (day_std * 3600):
            is_missed = True

        hrs = int(total_secs // 3600)
        mins = int((total_secs % 3600) // 60)
        items.append(
            {
                "date_label": d.strftime("%a, %d %b"),
                "in_time": first_in.strftime("%I:%M %p") if first_in else "—",
                "out_time": last_out.strftime("%I:%M %p") if last_out else ("Active" if has_active else "—"),
                "hours_label": f"{hrs}h {mins:02d}m",
                "work_mode": (work_mode or "office").lower(),
                "status": "Overridden" if is_overridden else ("Active" if has_active else ("Incomplete" if is_missed else "Verified")),
                "badge_cls": (
                    "bg-amber-50 text-amber-800 border-amber-200"
                    if is_overridden
                    else (
                        "bg-teal-50 text-teal-800 border-teal-200"
                        if has_active
                        else (
                            "bg-rose-50 text-rose-800 border-rose-200"
                            if is_missed
                            else "bg-emerald-50 text-emerald-800 border-emerald-200"
                        )
                    )
                ),
            }
        )
    return items


def _get_personal_recent_requests(
    db: Session,
    employee_id: int,
    limit: int = 5,
) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    leaves = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.leave_type))
        .filter(LeaveApplication.employee_id == employee_id)
        .order_by(LeaveApplication.created_at.desc())
        .limit(limit)
        .all()
    )
    for lv in leaves:
        d_val = lv.total_days or 1.0
        d_txt = f"{int(d_val)}" if float(d_val).is_integer() else f"{d_val:.1f}"
        st = (lv.status or "pending").lower()
        items.append(
            {
                "kind": "Leave",
                "title": lv.leave_type.name if lv.leave_type else "Leave",
                "period": f"{_format_period(lv.start_date, lv.end_date)} · {d_txt}d",
                "status": st.title(),
                "badge_cls": (
                    "bg-emerald-50 text-emerald-800 border-emerald-200"
                    if st == "approved"
                    else (
                        "bg-amber-50 text-amber-800 border-amber-200"
                        if st == "pending"
                        else (
                            "bg-rose-50 text-rose-800 border-rose-200"
                            if st == "rejected"
                            else "bg-slate-100 text-slate-600 border-slate-200"
                        )
                    )
                ),
                "sort_ts": lv.created_at or datetime.datetime.min,
            }
        )

    wfhs = (
        db.query(WfhRequest)
        .filter(WfhRequest.employee_id == employee_id)
        .order_by(WfhRequest.created_at.desc())
        .limit(limit)
        .all()
    )
    for wf in wfhs:
        d_val = wf.total_days or 1.0
        d_txt = f"{int(d_val)}" if float(d_val).is_integer() else f"{d_val:.1f}"
        st = (wf.status or "pending").lower()
        items.append(
            {
                "kind": "WFH",
                "title": "Work From Home",
                "period": f"{_format_period(wf.start_date, wf.end_date)} · {d_txt}d",
                "status": st.title(),
                "badge_cls": (
                    "bg-emerald-50 text-emerald-800 border-emerald-200"
                    if st == "approved"
                    else (
                        "bg-amber-50 text-amber-800 border-amber-200"
                        if st == "pending"
                        else (
                            "bg-rose-50 text-rose-800 border-rose-200"
                            if st == "rejected"
                            else "bg-slate-100 text-slate-600 border-slate-200"
                        )
                    )
                ),
                "sort_ts": wf.created_at or datetime.datetime.min,
            }
        )

    items.sort(key=lambda x: x["sort_ts"], reverse=True)
    return items[:limit]


@router.get("/dashboard/nav-badges", response_class=JSONResponse)
async def dashboard_nav_badges(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Lightweight async endpoint populating sidebar pending counters."""
    return JSONResponse(_compute_pending_counts(db, current_user))


@router.get("/dashboard", response_class=HTMLResponse)
async def dashboard(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    auto_lapse_pending_requests(db)
    today = get_ist_today()
    company = db.query(Company).first()
    role = current_user.role

    attendance_today = (
        db.query(Attendance)
        .filter(Attendance.employee_id == current_user.id, Attendance.date == today)
        .order_by(Attendance.check_in.desc(), Attendance.id.desc())
        .first()
    )

    pending_counts = _compute_pending_counts(db, current_user)
    stats: Dict[str, Any] = dict(pending_counts)
    recent_attendances: List[Attendance] = []
    chart_data: Dict[str, Any] = {}
    action_items: List[Dict[str, Any]] = []
    whos_off_today: List[Dict[str, str]] = []
    my_month_summary: Dict[str, Any] = {}
    my_leave_balances: List[Dict[str, Any]] = []
    my_recent_attendance: List[Dict[str, Any]] = []
    my_recent_requests: List[Dict[str, Any]] = []
    upcoming_holidays = _get_upcoming_holidays(db, current_user, today, limit=3)

    unassigned_zone_notice = (
        role in ("hr", "hr_admin")
        and getattr(current_user, "hr_zone_scope", "all") == "zone_only"
        and not current_user.zone_id
    )

    # 1. Oversight data (Admin / Super Admin / HR / HR Admin)
    if role in ("super_admin", "admin", "hr", "hr_admin"):
        emp_q = db.query(Employee.id).filter(
            Employee.is_active == True, Employee.role != "super_admin"
        )
        if role in ("hr", "hr_admin"):
            emp_q = apply_subordinate_scope_filter(emp_q, current_user, Employee)
        scoped_emp_ids = [row[0] for row in emp_q.all()]
        stats["total_employees"] = len(scoped_emp_ids)
        stats["missed_punches"] = _get_missed_punches_count(db, scoped_emp_ids, today)

        chart_data = _build_attendance_chart_data(db, scoped_emp_ids, today)
        stats["present_today"] = (
            chart_data["today_breakdown"]["office"]
            + chart_data["today_breakdown"]["wfh"]
            + chart_data["today_breakdown"]["remote"]
        )
        stats["wfh_today"] = chart_data["today_breakdown"]["wfh"]
        stats["remote_today"] = chart_data["today_breakdown"]["remote"]
        stats["on_leave_today"] = chart_data["today_breakdown"]["on_leave"]

        rec_att_q = (
            db.query(Attendance)
            .options(
                joinedload(Attendance.employee).joinedload(Employee.department),
                joinedload(Attendance.employee).joinedload(Employee.designation),
                joinedload(Attendance.employee).joinedload(Employee.profile),
            )
            .join(Employee, Attendance.employee_id == Employee.id)
            .filter(Employee.role != "super_admin", Attendance.date == today)
        )
        if role in ("hr", "hr_admin"):
            rec_att_q = apply_subordinate_scope_filter(rec_att_q, current_user, Employee)
        recent_attendances = rec_att_q.order_by(Attendance.check_in.desc()).limit(5).all()
        action_items = _get_action_required_items(db, current_user, include_kyc=True, limit=5)

    # 2. Manager team oversight data
    if role == "manager":
        team_q = apply_subordinate_scope_filter(
            db.query(Employee.id).filter(
                Employee.is_active == True, Employee.id != current_user.id
            ),
            current_user,
            Employee,
        )
        team_ids = [row[0] for row in team_q.all()]
        stats["team_count"] = len(team_ids)
        stats["missed_punches"] = _get_missed_punches_count(db, team_ids, today)
        chart_data = _build_attendance_chart_data(db, team_ids, today)
        action_items = _get_action_required_items(db, current_user, include_kyc=False, limit=5)
        whos_off_today = _get_whos_off_today(db, team_ids, today, limit=8)

    # 3. Personal data (HR / HR Admin / Manager / Employee / Intern)
    if role not in ("super_admin", "admin"):
        stats["my_present_days"] = (
            db.query(func.count(distinct(Attendance.date)))
            .filter(
                Attendance.employee_id == current_user.id,
                Attendance.date >= today.replace(day=1),
                Attendance.date <= today,
                Attendance.check_in.isnot(None),
            )
            .scalar()
            or 0
        )
        stats["my_pending_docs"] = (
            db.query(EmployeeDocument)
            .filter(
                EmployeeDocument.employee_id == current_user.id,
                EmployeeDocument.status == "pending",
            )
            .count()
        )
        stats["latest_payslip"] = (
            db.query(Payslip)
            .filter(
                Payslip.employee_id == current_user.id,
                Payslip.status != "draft",
            )
            .order_by(Payslip.year.desc(), Payslip.month.desc())
            .first()
        )

        my_month_summary = compute_payroll_breakdown(
            db, current_user, today.month, today.year, company=company
        )

        bal_rows = (
            db.query(LeaveBalance)
            .join(LeaveType, LeaveBalance.leave_type_id == LeaveType.id)
            .options(joinedload(LeaveBalance.leave_type))
            .filter(
                LeaveBalance.employee_id == current_user.id,
                LeaveBalance.year == today.year,
                LeaveType.is_active == True,
                LeaveType.is_paid == True,
            )
            .order_by(LeaveType.name.asc())
            .all()
        )
        for bal in bal_rows:
            allocated = float(bal.total_allocated or 0.0)
            remaining = float(bal.remaining_days)
            pct = round(min(100.0, (remaining / allocated) * 100.0), 1) if allocated > 0 else 0.0
            my_leave_balances.append(
                {
                    "name": bal.leave_type.name if bal.leave_type else "Leave",
                    "code": bal.leave_type.code if bal.leave_type else "",
                    "color": (bal.leave_type.color_code if bal.leave_type and bal.leave_type.color_code else "#008080"),
                    "allocated": allocated,
                    "used": float(bal.used_days or 0.0),
                    "pending": float(bal.pending_days or 0.0),
                    "remaining": remaining,
                    "pct_remaining": pct,
                }
            )

        if role not in ("hr", "hr_admin", "manager"):
            my_recent_attendance = _get_personal_recent_attendance(db, current_user, company, today, limit=5)
            my_recent_requests = _get_personal_recent_requests(db, current_user.id, limit=5)

    return templates.TemplateResponse(
        request,
        "dashboard/dashboard.html",
        {
            "user": current_user,
            "company": company,
            "greeting": _get_greeting(),
            "attendance_today": attendance_today,
            "stats": stats,
            "recent_attendances": recent_attendances,
            "action_items": action_items,
            "whos_off_today": whos_off_today,
            "upcoming_holidays": upcoming_holidays,
            "chart_data": chart_data,
            "my_month_summary": my_month_summary,
            "my_leave_balances": my_leave_balances,
            "my_recent_attendance": my_recent_attendance,
            "my_recent_requests": my_recent_requests,
            "unassigned_zone_notice": unassigned_zone_notice,
            "today": today,
        },
    )
