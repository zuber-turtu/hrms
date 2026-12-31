from fastapi import APIRouter, Depends, HTTPException, status, Query, BackgroundTasks, Response
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, and_, cast, String, func
from typing import List, Optional
import datetime
import calendar
import math

from app.database import get_db
from app.models.employee import Employee
from app.models.leave import LeaveType, LeaveBalance, LeaveApplication, WfhRequest
from app.models.payroll import Payslip
from app.models.audit import AuditLog
from app.dependencies import require_auth, RoleChecker
from app.utils.timezone import get_ist_today, get_ist_now
from app.utils.permissions import apply_subordinate_scope_filter, can_access_subordinate
from app.routers.leaves import (
    ensure_employee_leave_balances,
    calculate_leave_days,
    calculate_working_leave_days,
    is_leave_type_applicable,
    auto_lapse_pending_requests,
    can_user_approve_request,
    check_request_date_conflicts,
    get_leave_work_conflicts,
)
from app.services.email_service import send_leave_status_email, send_wfh_status_email
from app.services.notification_service import notify_leave_applied, notify_leave_status
from app.schemas.leave import (
    LeaveTypeOut,
    LeaveBalanceOut,
    LeaveApplicationCreate,
    LeaveApplicationOut,
    LeaveReviewRequest,
    WfhRequestCreate,
    WfhDirectAllocateRequest,
    WfhRequestOut,
    MyLeavesOverviewOut,
    TeamLeavesOverviewOut,
    LeaveStatusOut,
    LeaveLogItem,
    TeamMemberQuotaOut,
    AdjustLeaveQuotaPayload,
)

router = APIRouter(prefix="/leaves", tags=["Leaves & WFH"])
allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])


@router.get("/status", response_model=LeaveStatusOut)
async def api_get_leave_status(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Get current user's active leave & WFH status today, quota balance, and team oversight counts.
    Mirrors /attendance/status for leaves & WFH.
    """
    today = get_ist_today()
    auto_lapse_pending_requests(db)

    # 1. Check if user is on approved leave today
    active_leave = (
        db.query(LeaveApplication)
        .options(joinedload(LeaveApplication.leave_type))
        .filter(
            LeaveApplication.employee_id == current_user.id,
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= today,
            LeaveApplication.end_date >= today,
        )
        .first()
    )

    # 2. Check if user has approved WFH today
    active_wfh = (
        db.query(WfhRequest)
        .filter(
            WfhRequest.employee_id == current_user.id,
            WfhRequest.status == "approved",
            WfhRequest.start_date <= today,
            WfhRequest.end_date >= today,
        )
        .first()
    )

    # 3. Quota balance summary
    balances = ensure_employee_leave_balances(db, current_user.id, today.year)
    total_alloc = sum(b.total_allocated for b in balances)
    used_days = sum(b.used_days for b in balances)
    pending_days = sum(b.pending_days for b in balances)
    rem_days = sum(b.remaining_days for b in balances)

    # 4. Team oversight counts (if manager or admin)
    pending_approvals = 0
    team_leave_today = 0
    team_wfh_today = 0

    if current_user.role in ["super_admin", "admin", "hr", "hr_admin", "manager"]:
        leave_sub_q = db.query(LeaveApplication).join(Employee, LeaveApplication.employee_id == Employee.id).filter(
            LeaveApplication.employee_id != current_user.id
        )
        wfh_sub_q = db.query(WfhRequest).join(Employee, WfhRequest.employee_id == Employee.id).filter(
            WfhRequest.employee_id != current_user.id
        )

        if current_user.role in ["manager", "hr", "hr_admin"]:
            leave_sub_q = apply_subordinate_scope_filter(leave_sub_q, current_user, Employee)
            wfh_sub_q = apply_subordinate_scope_filter(wfh_sub_q, current_user, Employee)
        else:
            if current_user.role != "super_admin":
                leave_sub_q = leave_sub_q.filter(Employee.role != "super_admin")
                wfh_sub_q = wfh_sub_q.filter(Employee.role != "super_admin")

        pending_approvals = (
            leave_sub_q.filter(LeaveApplication.status == "pending").count() +
            wfh_sub_q.filter(WfhRequest.status == "pending").count()
        )
        team_leave_today = leave_sub_q.filter(
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= today,
            LeaveApplication.end_date >= today,
        ).count()
        team_wfh_today = wfh_sub_q.filter(
            WfhRequest.status == "approved",
            WfhRequest.start_date <= today,
            WfhRequest.end_date >= today,
        ).count()

    return LeaveStatusOut(
        is_on_leave=active_leave is not None,
        leave_type_name=active_leave.leave_type.name if active_leave and active_leave.leave_type else None,
        is_wfh=active_wfh is not None,
        wfh_reason=active_wfh.reason if active_wfh else None,
        total_allocated=round(total_alloc, 1),
        used_days=round(used_days, 1),
        remaining_days=round(rem_days, 1),
        pending_days=round(pending_days, 1),
        pending_team_approvals=pending_approvals,
        team_on_leave_today=team_leave_today,
        team_on_wfh_today=team_wfh_today,
    )


@router.get("/types", response_model=List[LeaveTypeOut])
async def api_get_leave_types(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """List all active leave categories/types applicable for current user profile."""
    all_types = db.query(LeaveType).filter(LeaveType.is_active == True).order_by(LeaveType.id.asc()).all()
    return [lt for lt in all_types if is_leave_type_applicable(lt, current_user.gender)]


@router.get("/balances", response_model=List[LeaveBalanceOut])
async def api_get_my_leave_balances(
    year: Optional[int] = None,
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Retrieve annual leave quotas, used, pending, and remaining balances."""
    target_emp_id = current_user.id
    if employee_id and employee_id != current_user.id:
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not target_emp:
            raise HTTPException(status_code=404, detail="Employee not found")
        if not can_access_subordinate(current_user, target_emp):
            raise HTTPException(status_code=403, detail="Not authorized to view this employee's balances")
        target_emp_id = target_emp.id

    target_year = year or get_ist_today().year
    auto_lapse_pending_requests(db)
    raw_balances = ensure_employee_leave_balances(db, target_emp_id, target_year)

    results = []
    for b in raw_balances:
        results.append(
            LeaveBalanceOut(
                id=b.id,
                employee_id=b.employee_id,
                leave_type_id=b.leave_type_id,
                leave_type_name=b.leave_type.name if b.leave_type else "Leave",
                leave_type_code=b.leave_type.code if b.leave_type else "LV",
                color_code=b.leave_type.color_code if b.leave_type else "#008080",
                is_paid=b.leave_type.is_paid if b.leave_type else True,
                year=b.year,
                total_allocated=b.total_allocated,
                used_days=b.used_days,
                pending_days=b.pending_days,
                remaining_days=b.remaining_days,
            )
        )
    return results


@router.get("/balances/team", response_model=List[TeamMemberQuotaOut])
async def api_get_team_leave_and_wfh_quotas(
    year: Optional[int] = None,
    department_id: Optional[int] = None,
    role: Optional[str] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Retrieve subordinate team members' category leave quotas, balances, and WFH utilization.
    Parity with web dashboard Staff Quotas & Balances tab.
    """
    current_year = year or get_ist_today().year
    from app.routers.leaves import bulk_get_team_leave_profiles

    # Resolve team members based on hierarchy jurisdiction
    team_query = db.query(Employee).filter(
        Employee.is_active == True,
        Employee.id != current_user.id
    )

    if current_user.role in ["manager", "hr", "hr_admin"]:
        team_query = apply_subordinate_scope_filter(team_query, current_user, Employee)
    else:
        if current_user.role != "super_admin":
            team_query = team_query.filter(Employee.role != "super_admin")

    if department_id:
        team_query = team_query.filter(Employee.department_id == department_id)
    if role and role.strip() and role.strip() != "all":
        team_query = team_query.filter(Employee.role == role.strip())

    team_members = team_query.order_by(Employee.name.asc()).all()
    if not team_members:
        return []

    profiles = bulk_get_team_leave_profiles(db, team_members, current_year)

    if q and q.strip():
        sq = q.strip().lower()
        profiles = [
            p for p in profiles
            if sq in (p["employee"].name or "").lower()
            or sq in (p["employee"].email or "").lower()
            or sq in (getattr(p["employee"].department, "name", str(p["employee"].department or "")) or "").lower()
            or sq in (str(getattr(p["employee"], "code", "")) or "").lower()
        ]

    results = []
    for p in profiles:
        emp = p["employee"]
        b_outs = [
            LeaveBalanceOut(
                id=b.id,
                employee_id=b.employee_id,
                leave_type_id=b.leave_type_id,
                leave_type_name=b.leave_type.name if b.leave_type else "Leave",
                leave_type_code=b.leave_type.code if b.leave_type else "LV",
                color_code=b.leave_type.color_code if b.leave_type else "#008080",
                is_paid=b.leave_type.is_paid if b.leave_type else True,
                year=b.year,
                total_allocated=b.total_allocated,
                used_days=b.used_days,
                pending_days=b.pending_days,
                remaining_days=b.remaining_days,
            )
            for b in p["balances"]
        ]
        results.append(
            TeamMemberQuotaOut(
                employee_id=emp.id,
                employee_name=emp.name,
                employee_code=getattr(emp, "code", None),
                department_name=emp.department.name if emp.department and hasattr(emp.department, "name") else str(emp.department or ""),
                role=emp.role,
                gender=emp.gender,
                balances=b_outs,
                total_allocated=p["total_allocated"],
                total_used=p["total_used"],
                total_pending=p["total_pending"],
                total_remaining=p["total_remaining"],
                wfh_used_year=p.get("wfh_used_year", 0.0),
                wfh_used_month=p.get("wfh_used_month", 0.0),
                wfh_pending=p.get("wfh_pending", 0.0),
            )
        )

    return results


@router.post("/balances/{balance_id}/adjust", response_model=LeaveBalanceOut)
async def api_adjust_leave_balance(
    balance_id: int,
    payload: AdjustLeaveQuotaPayload,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(RoleChecker(["super_admin", "admin", "hr", "hr_admin"])),
):
    """Adjust individual employee leave quota allocation."""
    bal = (
        db.query(LeaveBalance)
        .options(joinedload(LeaveBalance.employee), joinedload(LeaveBalance.leave_type))
        .filter(LeaveBalance.id == balance_id)
        .first()
    )
    if not bal:
        raise HTTPException(status_code=404, detail="Leave balance record not found")
    if not can_access_subordinate(current_user, bal.employee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to adjust this employee's leave balance.",
        )

    old_alloc = bal.total_allocated
    bal.total_allocated = max(0.0, payload.total_allocated)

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
    db.refresh(bal)

    return LeaveBalanceOut(
        id=bal.id,
        employee_id=bal.employee_id,
        leave_type_id=bal.leave_type_id,
        leave_type_name=bal.leave_type.name if bal.leave_type else "Leave",
        leave_type_code=bal.leave_type.code if bal.leave_type else "LV",
        color_code=bal.leave_type.color_code if bal.leave_type else "#008080",
        is_paid=bal.leave_type.is_paid if bal.leave_type else True,
        year=bal.year,
        total_allocated=bal.total_allocated,
        used_days=bal.used_days,
        pending_days=bal.pending_days,
        remaining_days=bal.remaining_days,
    )


@router.get("/my", response_model=MyLeavesOverviewOut)
async def api_get_my_leaves_overview(
    year: Optional[int] = None,
    month: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Retrieve current user's own leave applications, WFH requests, and leave balances in a single unified call.
    """
    auto_lapse_pending_requests(db)
    target_year = year or get_ist_today().year

    # 1. Balances
    raw_balances = ensure_employee_leave_balances(db, current_user.id, target_year)
    balances_out = [
        LeaveBalanceOut(
            id=b.id,
            employee_id=b.employee_id,
            leave_type_id=b.leave_type_id,
            leave_type_name=b.leave_type.name if b.leave_type else "Leave",
            leave_type_code=b.leave_type.code if b.leave_type else "LV",
            color_code=b.leave_type.color_code if b.leave_type else "#008080",
            is_paid=b.leave_type.is_paid if b.leave_type else True,
            year=b.year,
            total_allocated=b.total_allocated,
            used_days=b.used_days,
            pending_days=b.pending_days,
            remaining_days=b.remaining_days,
        )
        for b in raw_balances
    ]

    # 2. Leave Applications
    app_query = db.query(LeaveApplication).options(
        joinedload(LeaveApplication.employee),
        joinedload(LeaveApplication.reviewed_by),
        joinedload(LeaveApplication.leave_type),
    ).filter(LeaveApplication.employee_id == current_user.id)

    if year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        app_query = app_query.filter(LeaveApplication.start_date <= m_end, LeaveApplication.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        app_query = app_query.filter(LeaveApplication.start_date <= y_end, LeaveApplication.end_date >= y_start)

    apps = app_query.order_by(LeaveApplication.start_date.desc(), LeaveApplication.id.desc()).all()
    my_conflicts = get_leave_work_conflicts(db, apps)
    apps_out = [
        LeaveApplicationOut(
            id=a.id,
            employee_id=a.employee_id,
            employee_name=current_user.name,
            leave_type_id=a.leave_type_id,
            leave_type_name=a.leave_type.name if a.leave_type else None,
            leave_type_code=a.leave_type.code if a.leave_type else None,
            start_date=a.start_date,
            end_date=a.end_date,
            total_days=a.total_days,
            is_half_day=a.is_half_day,
            half_day_session=a.half_day_session,
            reason=a.reason,
            status=a.status,
            reviewed_by_id=a.reviewed_by_id,
            reviewed_by_name=a.reviewed_by.name if a.reviewed_by else None,
            reviewed_at=a.reviewed_at,
            rejection_reason=a.rejection_reason,
            has_work_conflict=bool(my_conflicts.get(a.id)),
            conflict_dates=my_conflicts.get(a.id, []),
            created_at=a.created_at,
        )
        for a in apps
    ]

    # 3. WFH Requests
    wfh_query = db.query(WfhRequest).options(
        joinedload(WfhRequest.employee),
        joinedload(WfhRequest.reviewed_by),
    ).filter(WfhRequest.employee_id == current_user.id)

    if year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        wfh_query = wfh_query.filter(WfhRequest.start_date <= m_end, WfhRequest.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        wfh_query = wfh_query.filter(WfhRequest.start_date <= y_end, WfhRequest.end_date >= y_start)

    wfh_list = wfh_query.order_by(WfhRequest.start_date.desc(), WfhRequest.id.desc()).all()
    wfh_out = [
        WfhRequestOut(
            id=r.id,
            employee_id=r.employee_id,
            employee_name=current_user.name,
            start_date=r.start_date,
            end_date=r.end_date,
            total_days=r.total_days,
            is_half_day=r.is_half_day,
            half_day_session=r.half_day_session,
            reason=r.reason,
            status=r.status,
            is_direct_allocation=r.is_direct_allocation,
            reviewed_by_id=r.reviewed_by_id,
            reviewed_by_name=r.reviewed_by.name if r.reviewed_by else None,
            reviewed_at=r.reviewed_at,
            rejection_reason=r.rejection_reason,
            created_at=r.created_at,
        )
        for r in wfh_list
    ]

    return MyLeavesOverviewOut(
        applications=apps_out,
        wfh=wfh_out,
        balances=balances_out,
    )


@router.get("/team", response_model=TeamLeavesOverviewOut)
async def api_get_team_leaves_overview(
    status_filter: Optional[str] = Query(None, alias="status"),
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Retrieve subordinate team members' leave applications, WFH requests, and live counts.
    """
    auto_lapse_pending_requests(db)
    today = get_ist_today()

    app_query = db.query(LeaveApplication).options(
        joinedload(LeaveApplication.employee),
        joinedload(LeaveApplication.reviewed_by),
        joinedload(LeaveApplication.leave_type),
    ).join(Employee, LeaveApplication.employee_id == Employee.id).filter(
        LeaveApplication.employee_id != current_user.id
    )

    wfh_query = db.query(WfhRequest).options(
        joinedload(WfhRequest.employee),
        joinedload(WfhRequest.reviewed_by),
    ).join(Employee, WfhRequest.employee_id == Employee.id).filter(
        WfhRequest.employee_id != current_user.id
    )

    if current_user.role in ["manager", "hr", "hr_admin"]:
        app_query = apply_subordinate_scope_filter(app_query, current_user, Employee)
        wfh_query = apply_subordinate_scope_filter(wfh_query, current_user, Employee)
    else:
        # Admin / Super Admin
        if current_user.role != "super_admin":
            app_query = app_query.filter(Employee.role != "super_admin")
            wfh_query = wfh_query.filter(Employee.role != "super_admin")

    # Date range filtering
    if year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        app_query = app_query.filter(LeaveApplication.start_date <= m_end, LeaveApplication.end_date >= m_start)
        wfh_query = wfh_query.filter(WfhRequest.start_date <= m_end, WfhRequest.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        app_query = app_query.filter(LeaveApplication.start_date <= y_end, LeaveApplication.end_date >= y_start)
        wfh_query = wfh_query.filter(WfhRequest.start_date <= y_end, WfhRequest.end_date >= y_start)

    # Search filter (q)
    if q and q.strip():
        search_term = f"%{q.strip()}%"
        app_query = app_query.filter(
            or_(
                Employee.name.ilike(search_term),
                Employee.email.ilike(search_term),
                cast(Employee.id, String).ilike(search_term),
                LeaveApplication.reason.ilike(search_term),
            )
        )
        wfh_query = wfh_query.filter(
            or_(
                Employee.name.ilike(search_term),
                Employee.email.ilike(search_term),
                cast(Employee.id, String).ilike(search_term),
                WfhRequest.reason.ilike(search_term),
            )
        )

    # Status filter
    if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
        app_query = app_query.filter(LeaveApplication.status == status_filter.strip().lower())
        wfh_query = wfh_query.filter(WfhRequest.status == status_filter.strip().lower())

    apps = app_query.order_by(LeaveApplication.start_date.desc(), LeaveApplication.id.desc()).all()
    wfh_list = wfh_query.order_by(WfhRequest.start_date.desc(), WfhRequest.id.desc()).all()

    # Calculate metrics
    pending_count = sum(1 for a in apps if a.status == "pending") + sum(1 for w in wfh_list if w.status == "pending")
    active_today = (
        sum(1 for a in apps if a.status == "approved" and a.start_date <= today and a.end_date >= today) +
        sum(1 for w in wfh_list if w.status == "approved" and w.start_date <= today and w.end_date >= today)
    )
    total_taken_days = (
        sum(a.total_days for a in apps if a.status == "approved") +
        sum(w.total_days for w in wfh_list if w.status == "approved")
    )

    team_conflicts = get_leave_work_conflicts(db, apps)
    apps_out = [
        LeaveApplicationOut(
            id=a.id,
            employee_id=a.employee_id,
            employee_name=a.employee.name if a.employee else None,
            leave_type_id=a.leave_type_id,
            leave_type_name=a.leave_type.name if a.leave_type else None,
            leave_type_code=a.leave_type.code if a.leave_type else None,
            start_date=a.start_date,
            end_date=a.end_date,
            total_days=a.total_days,
            is_half_day=a.is_half_day,
            half_day_session=a.half_day_session,
            reason=a.reason,
            status=a.status,
            reviewed_by_id=a.reviewed_by_id,
            reviewed_by_name=a.reviewed_by.name if a.reviewed_by else None,
            reviewed_at=a.reviewed_at,
            rejection_reason=a.rejection_reason,
            has_work_conflict=bool(team_conflicts.get(a.id)),
            conflict_dates=team_conflicts.get(a.id, []),
            created_at=a.created_at,
        )
        for a in apps
    ]

    wfh_out = [
        WfhRequestOut(
            id=r.id,
            employee_id=r.employee_id,
            employee_name=r.employee.name if r.employee else None,
            start_date=r.start_date,
            end_date=r.end_date,
            total_days=r.total_days,
            is_half_day=r.is_half_day,
            half_day_session=r.half_day_session,
            reason=r.reason,
            status=r.status,
            is_direct_allocation=r.is_direct_allocation,
            reviewed_by_id=r.reviewed_by_id,
            reviewed_by_name=r.reviewed_by.name if r.reviewed_by else None,
            reviewed_at=r.reviewed_at,
            rejection_reason=r.rejection_reason,
            created_at=r.created_at,
        )
        for r in wfh_list
    ]

    return TeamLeavesOverviewOut(
        applications=apps_out,
        wfh=wfh_out,
        total_pending=pending_count,
        active_today=active_today,
        total_taken_days=round(total_taken_days, 1),
    )


@router.get("/logs", response_model=List[LeaveLogItem])
async def api_get_leave_logs(
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(20, ge=1, le=100),
    offset: Optional[int] = Query(None, ge=0),
    q: Optional[str] = None,
    scope: Optional[str] = Query(None, description="'my' for personal records, 'team' for subordinate team records"),
    type_filter: Optional[str] = Query(None, alias="type", description="'all', 'leave', or 'wfh'"),
    status_filter: Optional[str] = Query(None, alias="status"),
    employee_id: Optional[int] = None,
    department_id: Optional[int] = None,
    role: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Retrieve unified leaves and WFH records ledger using pagination and headers matching /attendance/logs.
    """
    auto_lapse_pending_requests(db)

    include_leaves = type_filter is None or type_filter.strip().lower() in ["all", "leave", "leaves"]
    include_wfh = type_filter is None or type_filter.strip().lower() in ["all", "wfh"]

    app_records = []
    wfh_records = []

    # Validate explicit employee_id access once up front
    if employee_id and employee_id != current_user.id:
        if current_user.role in ["employee", "intern"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to view other employees' leave or WFH logs.",
            )
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not target_emp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found.")
        if not can_access_subordinate(current_user, target_emp):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to view logs for an employee outside your scope.",
            )

    if include_leaves:
        app_q = db.query(LeaveApplication).options(
            joinedload(LeaveApplication.employee).joinedload(Employee.department),
            joinedload(LeaveApplication.reviewed_by),
            joinedload(LeaveApplication.leave_type),
        ).join(Employee, LeaveApplication.employee_id == Employee.id)

        # Scoping logic
        if scope == "my" or (employee_id and employee_id == current_user.id):
            app_q = app_q.filter(LeaveApplication.employee_id == current_user.id)
        elif current_user.role in ["employee", "intern"]:
            app_q = app_q.filter(LeaveApplication.employee_id == current_user.id)
        elif employee_id and employee_id != current_user.id:
            app_q = app_q.filter(LeaveApplication.employee_id == employee_id)
        elif current_user.role in ["manager", "hr", "hr_admin"]:
            app_q = apply_subordinate_scope_filter(app_q, current_user, Employee)
            if scope == "team":
                app_q = app_q.filter(LeaveApplication.employee_id != current_user.id)
        else:
            if current_user.role != "super_admin":
                app_q = app_q.filter(Employee.role != "super_admin")
            if scope == "team":
                app_q = app_q.filter(LeaveApplication.employee_id != current_user.id)

        if department_id:
            app_q = app_q.filter(Employee.department_id == department_id)
        if role and role.strip() and role.strip() != "all":
            app_q = app_q.filter(Employee.role == role.strip())
        if year and month:
            _, last_day = calendar.monthrange(year, month)
            app_q = app_q.filter(
                LeaveApplication.start_date <= datetime.date(year, month, last_day),
                LeaveApplication.end_date >= datetime.date(year, month, 1),
            )
        elif year:
            app_q = app_q.filter(
                LeaveApplication.start_date <= datetime.date(year, 12, 31),
                LeaveApplication.end_date >= datetime.date(year, 1, 1),
            )
        if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
            app_q = app_q.filter(LeaveApplication.status == status_filter.strip().lower())
        if q and q.strip():
            search_term = f"%{q.strip()}%"
            app_q = app_q.filter(
                or_(
                    Employee.name.ilike(search_term),
                    Employee.email.ilike(search_term),
                    cast(Employee.id, String).ilike(search_term),
                    LeaveApplication.reason.ilike(search_term),
                )
            )

        app_records = app_q.all()

    if include_wfh:
        wfh_q = db.query(WfhRequest).options(
            joinedload(WfhRequest.employee).joinedload(Employee.department),
            joinedload(WfhRequest.reviewed_by),
        ).join(Employee, WfhRequest.employee_id == Employee.id)

        # Scoping logic
        if scope == "my" or (employee_id and employee_id == current_user.id):
            wfh_q = wfh_q.filter(WfhRequest.employee_id == current_user.id)
        elif current_user.role in ["employee", "intern"]:
            wfh_q = wfh_q.filter(WfhRequest.employee_id == current_user.id)
        elif employee_id and employee_id != current_user.id:
            wfh_q = wfh_q.filter(WfhRequest.employee_id == employee_id)
        elif current_user.role in ["manager", "hr", "hr_admin"]:
            wfh_q = apply_subordinate_scope_filter(wfh_q, current_user, Employee)
            if scope == "team":
                wfh_q = wfh_q.filter(WfhRequest.employee_id != current_user.id)
        else:
            if current_user.role != "super_admin":
                wfh_q = wfh_q.filter(Employee.role != "super_admin")
            if scope == "team":
                wfh_q = wfh_q.filter(WfhRequest.employee_id != current_user.id)

        if department_id:
            wfh_q = wfh_q.filter(Employee.department_id == department_id)
        if role and role.strip() and role.strip() != "all":
            wfh_q = wfh_q.filter(Employee.role == role.strip())
        if year and month:
            _, last_day = calendar.monthrange(year, month)
            wfh_q = wfh_q.filter(
                WfhRequest.start_date <= datetime.date(year, month, last_day),
                WfhRequest.end_date >= datetime.date(year, month, 1),
            )
        elif year:
            wfh_q = wfh_q.filter(
                WfhRequest.start_date <= datetime.date(year, 12, 31),
                WfhRequest.end_date >= datetime.date(year, 1, 1),
            )
        if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
            wfh_q = wfh_q.filter(WfhRequest.status == status_filter.strip().lower())
        if q and q.strip():
            search_term = f"%{q.strip()}%"
            wfh_q = wfh_q.filter(
                or_(
                    Employee.name.ilike(search_term),
                    Employee.email.ilike(search_term),
                    cast(Employee.id, String).ilike(search_term),
                    WfhRequest.reason.ilike(search_term),
                )
            )

        wfh_records = wfh_q.all()

    unified_items: List[LeaveLogItem] = []

    for a in app_records:
        dept_name = a.employee.department.name if a.employee and a.employee.department else "General"
        emp_role = a.employee.role if a.employee else "employee"
        unified_items.append(
            LeaveLogItem(
                id=a.id,
                kind="leave",
                employee_id=a.employee_id,
                employee_name=a.employee.name if a.employee else None,
                employee_role=emp_role,
                department_name=dept_name,
                title=a.leave_type.name if a.leave_type else "Leave Application",
                category_code=a.leave_type.code if a.leave_type else None,
                start_date=a.start_date,
                end_date=a.end_date,
                total_days=a.total_days,
                is_half_day=a.is_half_day,
                half_day_session=a.half_day_session,
                reason=a.reason,
                status=a.status,
                is_direct_allocation=False,
                reviewed_by_id=a.reviewed_by_id,
                reviewed_by_name=a.reviewed_by.name if a.reviewed_by else None,
                reviewed_at=a.reviewed_at,
                rejection_reason=a.rejection_reason,
                created_at=a.created_at,
            )
        )

    for w in wfh_records:
        dept_name = w.employee.department.name if w.employee and w.employee.department else "General"
        emp_role = w.employee.role if w.employee else "employee"
        title = "Direct WFH" if w.is_direct_allocation else "WFH Request"
        unified_items.append(
            LeaveLogItem(
                id=w.id,
                kind="wfh",
                employee_id=w.employee_id,
                employee_name=w.employee.name if w.employee else None,
                employee_role=emp_role,
                department_name=dept_name,
                title=title,
                category_code="WFH",
                start_date=w.start_date,
                end_date=w.end_date,
                total_days=w.total_days,
                is_half_day=w.is_half_day,
                half_day_session=w.half_day_session,
                reason=w.reason,
                status=w.status,
                is_direct_allocation=w.is_direct_allocation,
                reviewed_by_id=w.reviewed_by_id,
                reviewed_by_name=w.reviewed_by.name if w.reviewed_by else None,
                reviewed_at=w.reviewed_at,
                rejection_reason=w.rejection_reason,
                created_at=w.created_at,
            )
        )

    unified_items.sort(
        key=lambda x: (
            x.start_date or datetime.date.min,
            x.created_at.replace(tzinfo=None) if x.created_at else datetime.datetime.min,
        ),
        reverse=True,
    )

    total_records = len(unified_items)
    size = max(1, min(int(limit or 20), 100))
    if page is not None and page >= 1:
        calc_offset = (page - 1) * size
        current_page = page
    else:
        calc_offset = max(0, int(offset or 0))
        current_page = (calc_offset // size) + 1

    total_pages = max(1, math.ceil(total_records / size)) if total_records > 0 else 1
    has_next = (calc_offset + size) < total_records

    paginated_items = unified_items[calc_offset : calc_offset + size]

    if response:
        response.headers["X-Total-Count"] = str(total_records)
        response.headers["X-Total-Pages"] = str(total_pages)
        response.headers["X-Current-Page"] = str(current_page)
        response.headers["X-Has-Next"] = "true" if has_next else "false"

    return paginated_items


@router.get("/preview-days")
async def api_preview_leave_days(
    start_date: datetime.date,
    end_date: datetime.date,
    is_half_day: bool = False,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="Start date cannot be after end date")
    return calculate_working_leave_days(
        db, current_user, start_date, end_date, is_half_day if start_date == end_date else False
    )


@router.post("/apply", response_model=LeaveApplicationOut, status_code=status.HTTP_201_CREATED)
async def api_apply_leave(
    payload: LeaveApplicationCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Submit a new leave application."""
    auto_lapse_pending_requests(db)
    if payload.start_date < get_ist_today():
        raise HTTPException(
            status_code=400,
            detail="Past dates cannot be selected. Start date must be today or later.",
        )
    if payload.start_date > payload.end_date:
        raise HTTPException(status_code=400, detail="Start date cannot be after end date")

    leave_type = db.query(LeaveType).filter(LeaveType.id == payload.leave_type_id, LeaveType.is_active == True).first()
    if not leave_type:
        raise HTTPException(status_code=404, detail="Invalid leave type")

    # Gender-specific eligibility check
    if not is_leave_type_applicable(leave_type, current_user.gender):
        if leave_type.code == "ML":
            raise HTTPException(status_code=400, detail="Maternity leave is applicable for female employees only")
        elif leave_type.code == "PL_PAT":
            raise HTTPException(status_code=400, detail="Paternity leave is applicable for male employees only")
        else:
            raise HTTPException(status_code=400, detail=f"{leave_type.name} is not applicable for your profile")

    effective_half_day = bool(payload.is_half_day and payload.start_date == payload.end_date)
    calc = calculate_working_leave_days(
        db,
        current_user,
        payload.start_date,
        payload.end_date,
        effective_half_day,
    )
    total_days = calc["working_days"]
    if total_days <= 0:
        raise HTTPException(
            status_code=400,
            detail="Selected dates fall only on week-offs or declared company holidays. No leave days needed.",
        )
    year = payload.start_date.year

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
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient leave balance for {leave_type.name}. You have {avail_days:g} day(s) remaining in your quota, but requested {total_days:g} day(s).",
            )

    conflict_msg = check_request_date_conflicts(
        db=db,
        employee_id=current_user.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        is_half_day=effective_half_day,
        half_day_session=payload.half_day_session if effective_half_day else None,
        request_kind="leave",
    )
    if conflict_msg:
        raise HTTPException(status_code=400, detail=conflict_msg)

    application = LeaveApplication(
        employee_id=current_user.id,
        leave_type_id=leave_type.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        total_days=total_days,
        is_half_day=effective_half_day,
        half_day_session=payload.half_day_session if effective_half_day else None,
        reason=payload.reason.strip(),
        status="pending",
    )
    db.add(application)

    if balance:
        balance.pending_days += total_days

    db.commit()
    db.refresh(application)

    background_tasks.add_task(
        send_leave_status_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        leave_type_name=leave_type.name,
        start_date=str(payload.start_date),
        end_date=str(payload.end_date),
        total_days=total_days,
        status="applied",
        reason=payload.reason.strip(),
    )
    notify_leave_applied(db, current_user, "leave", payload.start_date, payload.end_date, background_tasks)

    return LeaveApplicationOut(
        id=application.id,
        employee_id=application.employee_id,
        employee_name=current_user.name,
        leave_type_id=application.leave_type_id,
        leave_type_name=leave_type.name,
        leave_type_code=leave_type.code,
        start_date=application.start_date,
        end_date=application.end_date,
        total_days=application.total_days,
        is_half_day=application.is_half_day,
        half_day_session=application.half_day_session,
        reason=application.reason,
        status=application.status,
        reviewed_by_id=None,
        reviewed_by_name=None,
        reviewed_at=None,
        rejection_reason=None,
        created_at=application.created_at,
    )


@router.get("/applications", response_model=List[LeaveApplicationOut])
async def api_get_leave_applications(
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(50, ge=1, le=500),
    offset: Optional[int] = Query(None, ge=0),
    status_filter: Optional[str] = Query(None, alias="status"),
    employee_id: Optional[int] = None,
    department_id: Optional[int] = None,
    role: Optional[str] = None,
    scope: Optional[str] = Query(None, description="'my' for user's own applications, 'team' for subordinate team applications"),
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    q: Optional[str] = None,
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Get leave applications with role-based scoping ('my' vs 'team'), department/role filtering, date filtering, and two-stage headers."""
    auto_lapse_pending_requests(db)
    query = db.query(LeaveApplication).options(
        joinedload(LeaveApplication.employee),
        joinedload(LeaveApplication.reviewed_by),
        joinedload(LeaveApplication.leave_type),
    )

    is_emp_joined = False

    # 1. Explicitly personal scope or querying own ID
    if scope == "my" or (employee_id and employee_id == current_user.id):
        query = query.filter(LeaveApplication.employee_id == current_user.id)
    # 2. Regular employees and interns strictly see their own
    elif current_user.role in ["employee", "intern"]:
        query = query.filter(LeaveApplication.employee_id == current_user.id)
    # 3. Requesting a specific other employee's leaves
    elif employee_id and employee_id != current_user.id:
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not target_emp:
            raise HTTPException(status_code=404, detail="Employee not found")
        if current_user.role in ["manager", "hr", "hr_admin", "admin"]:
            if not can_access_subordinate(current_user, target_emp):
                raise HTTPException(status_code=403, detail="Not authorized to view this employee's records")
        query = query.filter(LeaveApplication.employee_id == employee_id)
    # 4. Team Scope (or default for Higher Roles)
    elif current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(
            query.join(Employee, LeaveApplication.employee_id == Employee.id),
            current_user,
            Employee,
        )
        is_emp_joined = True
        if scope == "team":
            query = query.filter(LeaveApplication.employee_id != current_user.id)
    else:
        # Admin / Super Admin
        query = query.join(Employee, LeaveApplication.employee_id == Employee.id)
        is_emp_joined = True
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")
        if scope == "team":
            query = query.filter(LeaveApplication.employee_id != current_user.id)

    # Department and Role filters (Team mode)
    if department_id:
        if not is_emp_joined:
            query = query.join(Employee, LeaveApplication.employee_id == Employee.id)
            is_emp_joined = True
        query = query.filter(Employee.department_id == department_id)

    if role and role.strip() and role.strip() != "all":
        if not is_emp_joined:
            query = query.join(Employee, LeaveApplication.employee_id == Employee.id)
            is_emp_joined = True
        query = query.filter(Employee.role == role.strip())

    # Date range filtering (Exact Date or Month / Year)
    if date is not None:
        query = query.filter(LeaveApplication.start_date <= date, LeaveApplication.end_date >= date)
    elif year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        query = query.filter(LeaveApplication.start_date <= m_end, LeaveApplication.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        query = query.filter(LeaveApplication.start_date <= y_end, LeaveApplication.end_date >= y_start)

    # Search filter (q)
    if q and q.strip():
        if not is_emp_joined:
            query = query.join(Employee, LeaveApplication.employee_id == Employee.id)
            is_emp_joined = True
        search_term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Employee.name.ilike(search_term),
                Employee.email.ilike(search_term),
                cast(Employee.id, String).ilike(search_term),
                LeaveApplication.reason.ilike(search_term),
            )
        )

    if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
        query = query.filter(LeaveApplication.status == status_filter.strip().lower())

    total_count = query.count()

    size = max(1, min(int(limit or 50), 500))
    if page is not None and page >= 1:
        calc_offset = (page - 1) * size
        current_page = page
    else:
        calc_offset = max(0, int(offset or 0))
        current_page = (calc_offset // size) + 1

    total_pages = max(1, math.ceil(total_count / size)) if total_count > 0 else 1
    has_next = (calc_offset + size) < total_count

    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Total-Pages"] = str(total_pages)
        response.headers["X-Current-Page"] = str(current_page)
        response.headers["X-Has-Next"] = "true" if has_next else "false"

    apps = query.order_by(LeaveApplication.start_date.desc(), LeaveApplication.id.desc()).offset(calc_offset).limit(size).all()
    results = []
    for a in apps:
        results.append(
            LeaveApplicationOut(
                id=a.id,
                employee_id=a.employee_id,
                employee_name=a.employee.name if a.employee else None,
                leave_type_id=a.leave_type_id,
                leave_type_name=a.leave_type.name if a.leave_type else None,
                leave_type_code=a.leave_type.code if a.leave_type else None,
                start_date=a.start_date,
                end_date=a.end_date,
                total_days=a.total_days,
                is_half_day=a.is_half_day,
                half_day_session=a.half_day_session,
                reason=a.reason,
                status=a.status,
                reviewed_by_id=a.reviewed_by_id,
                reviewed_by_name=a.reviewed_by.name if a.reviewed_by else None,
                reviewed_at=a.reviewed_at,
                rejection_reason=a.rejection_reason,
                created_at=a.created_at,
            )
        )
    return results


@router.post("/applications/{application_id}/review")
async def api_review_leave(
    application_id: int,
    payload: LeaveReviewRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Approve or Reject a pending leave application (Managers and Admins)."""
    app = db.query(LeaveApplication).filter(LeaveApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Leave application not found")

    today = get_ist_today()
    if app.status != "pending" or app.start_date < today:
        if app.status == "pending" and app.start_date < today:
            auto_lapse_pending_requests(db)
        raise HTTPException(status_code=400, detail="This application has already been processed or has lapsed")

    if not can_user_approve_request(current_user, app.employee):
        raise HTTPException(
            status_code=403,
            detail="Not authorized to review this application under corporate hierarchy / zonal policy.",
        )

    if payload.status == "approved":
        update_vals = {
            LeaveApplication.status: "approved",
            LeaveApplication.reviewed_by_id: current_user.id,
            LeaveApplication.reviewed_at: get_ist_now(),
        }
    elif payload.status == "rejected":
        update_vals = {
            LeaveApplication.status: "rejected",
            LeaveApplication.rejection_reason: payload.rejection_reason,
            LeaveApplication.reviewed_by_id: current_user.id,
            LeaveApplication.reviewed_at: get_ist_now(),
        }
    else:
        raise HTTPException(status_code=400, detail="Status must be 'approved' or 'rejected'")

    # Atomic conditional status transition prevents double-review / double-deduction races
    updated = (
        db.query(LeaveApplication)
        .filter(LeaveApplication.id == application_id, LeaveApplication.status == "pending")
        .update(update_vals, synchronize_session=False)
    )
    if updated != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="This application has already been processed.")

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

    if payload.status == "approved":
        if balance:
            balance.pending_days = max(0.0, balance.pending_days - app.total_days)
            balance.used_days += app.total_days
    elif payload.status == "rejected":
        if balance:
            balance.pending_days = max(0.0, balance.pending_days - app.total_days)

    db.commit()
    db.refresh(app)

    background_tasks.add_task(
        send_leave_status_email,
        to_email=app.employee.email,
        recipient_name=app.employee.name,
        leave_type_name=app.leave_type.name,
        start_date=str(app.start_date),
        end_date=str(app.end_date),
        total_days=app.total_days,
        status=app.status,
        reason=app.reason,
        reviewer_remarks=app.rejection_reason,
    )
    notify_leave_status(db, app.employee_id, "leave", app.status, app.start_date, app.end_date, current_user.name, background_tasks)
    from app.services.payroll_calculator import refresh_draft_payslips_for_date_range
    refresh_draft_payslips_for_date_range(db, app.start_date, app.end_date, employee_id=app.employee_id)

    return {"message": f"Leave application {payload.status} successfully.", "application_id": app.id}


@router.post("/applications/{application_id}/cancel", response_model=LeaveApplicationOut)
async def api_cancel_leave(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Cancel a pending or approved leave application.
    Employees can cancel their own requests; HR Admins can cancel for any employee.
    Reverts used or pending quota balance immediately.
    """
    app = db.query(LeaveApplication).options(joinedload(LeaveApplication.employee)).filter(LeaveApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Leave application not found.")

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
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to cancel this leave application.",
        )

    if app.status not in ["pending", "approved"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot cancel a leave application with status '{app.status}'. Only pending or approved leaves can be cancelled.",
        )

    today = get_ist_today()
    if not can_revoke_past:
        if app.start_date < today:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Past leaves cannot be cancelled by employees because the date has already passed. Please contact HR.",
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
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Cannot cancel leave for finalized payroll month {month_name}. Reopen or reset the payslip first.",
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
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This leave application was already modified or cancelled.",
        )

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

    return LeaveApplicationOut(
        id=app.id,
        employee_id=app.employee_id,
        employee_name=app.employee.name if app.employee else None,
        leave_type_id=app.leave_type_id,
        leave_type_name=app.leave_type.name if app.leave_type else None,
        leave_type_code=app.leave_type.code if app.leave_type else None,
        start_date=app.start_date,
        end_date=app.end_date,
        total_days=app.total_days,
        is_half_day=app.is_half_day,
        half_day_session=app.half_day_session,
        reason=app.reason,
        status=app.status,
        reviewed_by_id=app.reviewed_by_id,
        reviewed_by_name=app.reviewed_by.name if app.reviewed_by else None,
        reviewed_at=app.reviewed_at,
        rejection_reason=app.rejection_reason,
        created_at=app.created_at,
    )


# =========================================================================
# WFH REST ENDPOINTS
# =========================================================================

@router.post("/wfh/apply", response_model=WfhRequestOut, status_code=status.HTTP_201_CREATED)
async def api_apply_wfh(
    payload: WfhRequestCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Apply for Work From Home (WFH)."""
    auto_lapse_pending_requests(db)
    if payload.start_date < get_ist_today():
        raise HTTPException(
            status_code=400,
            detail="Past dates cannot be selected. Start date must be today or later.",
        )
    if payload.start_date > payload.end_date:
        raise HTTPException(status_code=400, detail="Start date cannot be after end date")

    effective_wfh_half_day = bool(payload.is_half_day and payload.start_date == payload.end_date)
    total_days = calculate_leave_days(payload.start_date, payload.end_date, effective_wfh_half_day)

    conflict_msg = check_request_date_conflicts(
        db=db,
        employee_id=current_user.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        is_half_day=effective_wfh_half_day,
        half_day_session=payload.half_day_session if effective_wfh_half_day else None,
        request_kind="wfh",
    )
    if conflict_msg:
        raise HTTPException(status_code=400, detail=conflict_msg)

    wfh = WfhRequest(
        employee_id=current_user.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        total_days=total_days,
        is_half_day=effective_wfh_half_day,
        half_day_session=payload.half_day_session if effective_wfh_half_day else None,
        reason=payload.reason.strip(),
        status="pending",
        is_direct_allocation=False,
    )
    db.add(wfh)
    db.commit()
    db.refresh(wfh)
    background_tasks.add_task(
        send_wfh_status_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        start_date=str(payload.start_date),
        end_date=str(payload.end_date),
        total_days=total_days,
        status="applied",
        reason=payload.reason.strip(),
    )
    notify_leave_applied(db, current_user, "wfh", payload.start_date, payload.end_date, background_tasks)

    return WfhRequestOut(
        id=wfh.id,
        employee_id=wfh.employee_id,
        employee_name=current_user.name,
        start_date=wfh.start_date,
        end_date=wfh.end_date,
        total_days=wfh.total_days,
        is_half_day=wfh.is_half_day,
        half_day_session=wfh.half_day_session,
        reason=wfh.reason,
        status=wfh.status,
        is_direct_allocation=wfh.is_direct_allocation,
        reviewed_by_id=None,
        reviewed_by_name=None,
        reviewed_at=None,
        rejection_reason=None,
        created_at=wfh.created_at,
    )


@router.post("/wfh/allocate", response_model=WfhRequestOut, status_code=status.HTTP_201_CREATED)
async def api_allocate_wfh(
    payload: WfhDirectAllocateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Directly allocate WFH to an employee without requiring prior application (Managers & Admins)."""
    target_emp = db.query(Employee).filter(Employee.id == payload.employee_id, Employee.is_active == True).first()
    if not target_emp:
        raise HTTPException(status_code=404, detail="Employee not found")

    if current_user.role == "manager":
        if (
            not current_user.department_id
            or target_emp.department_id != current_user.department_id
            or target_emp.role in ["super_admin", "admin", "hr", "hr_admin"]
        ):
            raise HTTPException(status_code=403, detail="Not authorized to allocate WFH for this employee")

    if payload.start_date > payload.end_date:
        raise HTTPException(status_code=400, detail="Start date cannot be after end date")

    total_days = calculate_leave_days(payload.start_date, payload.end_date, False)

    wfh = WfhRequest(
        employee_id=target_emp.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        total_days=total_days,
        is_half_day=False,
        reason=payload.reason.strip(),
        status="approved",
        is_direct_allocation=True,
        reviewed_by_id=current_user.id,
        reviewed_at=get_ist_now(),
    )
    db.add(wfh)
    db.commit()
    db.refresh(wfh)

    background_tasks.add_task(
        send_wfh_status_email,
        to_email=target_emp.email,
        recipient_name=target_emp.name,
        start_date=str(payload.start_date),
        end_date=str(payload.end_date),
        total_days=total_days,
        status="allocated",
        reason=payload.reason.strip(),
        reviewer_remarks=f"Directly allocated by {current_user.name}",
    )

    return WfhRequestOut(
        id=wfh.id,
        employee_id=wfh.employee_id,
        employee_name=target_emp.name,
        start_date=wfh.start_date,
        end_date=wfh.end_date,
        total_days=wfh.total_days,
        is_half_day=wfh.is_half_day,
        half_day_session=wfh.half_day_session,
        reason=wfh.reason,
        status=wfh.status,
        is_direct_allocation=wfh.is_direct_allocation,
        reviewed_by_id=current_user.id,
        reviewed_by_name=current_user.name,
        reviewed_at=wfh.reviewed_at,
        rejection_reason=None,
        created_at=wfh.created_at,
    )


@router.get("/wfh", response_model=List[WfhRequestOut])
async def api_get_wfh_requests(
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(50, ge=1, le=500),
    offset: Optional[int] = Query(None, ge=0),
    status_filter: Optional[str] = Query(None, alias="status"),
    employee_id: Optional[int] = None,
    department_id: Optional[int] = None,
    role: Optional[str] = None,
    scope: Optional[str] = Query(None, description="'my' for user's own WFH requests, 'team' for subordinate team WFH requests"),
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    q: Optional[str] = None,
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Retrieve Work From Home (WFH) requests with role-based scoping ('my' vs 'team'), department/role filtering, date filtering, and two-stage headers.
    """
    auto_lapse_pending_requests(db)
    query = db.query(WfhRequest).options(
        joinedload(WfhRequest.employee),
        joinedload(WfhRequest.reviewed_by),
    )

    is_emp_joined = False

    # 1. Explicitly personal scope or querying own ID
    if scope == "my" or (employee_id and employee_id == current_user.id):
        query = query.filter(WfhRequest.employee_id == current_user.id)
    # 2. Regular employees and interns strictly see their own
    elif current_user.role in ["employee", "intern"]:
        query = query.filter(WfhRequest.employee_id == current_user.id)
    # 3. Requesting a specific other employee's WFH
    elif employee_id and employee_id != current_user.id:
        target_emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not target_emp:
            raise HTTPException(status_code=404, detail="Employee not found")
        if current_user.role in ["manager", "hr", "hr_admin", "admin"]:
            if not can_access_subordinate(current_user, target_emp):
                raise HTTPException(status_code=403, detail="Not authorized to view this employee's records")
        query = query.filter(WfhRequest.employee_id == employee_id)
    # 4. Team Scope (or default for Higher Roles)
    elif current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(
            query.join(Employee, WfhRequest.employee_id == Employee.id),
            current_user,
            Employee,
        )
        is_emp_joined = True
        if scope == "team":
            query = query.filter(WfhRequest.employee_id != current_user.id)
    else:
        query = query.join(Employee, WfhRequest.employee_id == Employee.id)
        is_emp_joined = True
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")
        if scope == "team":
            query = query.filter(WfhRequest.employee_id != current_user.id)

    # Department and Role filters (Team mode)
    if department_id:
        if not is_emp_joined:
            query = query.join(Employee, WfhRequest.employee_id == Employee.id)
            is_emp_joined = True
        query = query.filter(Employee.department_id == department_id)

    if role and role.strip() and role.strip() != "all":
        if not is_emp_joined:
            query = query.join(Employee, WfhRequest.employee_id == Employee.id)
            is_emp_joined = True
        query = query.filter(Employee.role == role.strip())

    # Date range filtering (Exact Date or Month / Year)
    if date is not None:
        query = query.filter(WfhRequest.start_date <= date, WfhRequest.end_date >= date)
    elif year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        query = query.filter(WfhRequest.start_date <= m_end, WfhRequest.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        query = query.filter(WfhRequest.start_date <= y_end, WfhRequest.end_date >= y_start)

    # Search filter (q)
    if q and q.strip():
        if not is_emp_joined:
            query = query.join(Employee, WfhRequest.employee_id == Employee.id)
            is_emp_joined = True
        search_term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Employee.name.ilike(search_term),
                Employee.email.ilike(search_term),
                cast(Employee.id, String).ilike(search_term),
                WfhRequest.reason.ilike(search_term),
            )
        )

    if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
        query = query.filter(WfhRequest.status == status_filter.strip().lower())

    total_count = query.count()

    size = max(1, min(int(limit or 50), 500))
    if page is not None and page >= 1:
        calc_offset = (page - 1) * size
        current_page = page
    else:
        calc_offset = max(0, int(offset or 0))
        current_page = (calc_offset // size) + 1

    total_pages = max(1, math.ceil(total_count / size)) if total_count > 0 else 1
    has_next = (calc_offset + size) < total_count

    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Total-Pages"] = str(total_pages)
        response.headers["X-Current-Page"] = str(current_page)
        response.headers["X-Has-Next"] = "true" if has_next else "false"

    requests = query.order_by(WfhRequest.start_date.desc(), WfhRequest.id.desc()).offset(calc_offset).limit(size).all()

    return [
        WfhRequestOut(
            id=r.id,
            employee_id=r.employee_id,
            employee_name=r.employee.name if r.employee else None,
            start_date=r.start_date,
            end_date=r.end_date,
            total_days=r.total_days,
            is_half_day=r.is_half_day,
            half_day_session=r.half_day_session,
            reason=r.reason,
            status=r.status,
            is_direct_allocation=r.is_direct_allocation,
            reviewed_by_id=r.reviewed_by_id,
            reviewed_by_name=r.reviewed_by.name if r.reviewed_by else None,
            reviewed_at=r.reviewed_at,
            rejection_reason=r.rejection_reason,
            created_at=r.created_at,
        )
        for r in requests
    ]


@router.post("/wfh/{request_id}/review")
async def api_review_wfh(
    request_id: int,
    payload: LeaveReviewRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Approve or Reject a pending Work From Home request (Managers and Admins).
    """
    wfh = db.query(WfhRequest).options(joinedload(WfhRequest.employee)).filter(WfhRequest.id == request_id).first()
    if not wfh:
        raise HTTPException(status_code=404, detail="WFH request not found")

    today = get_ist_today()
    if wfh.status != "pending" or wfh.start_date < today:
        if wfh.status == "pending" and wfh.start_date < today:
            auto_lapse_pending_requests(db)
        raise HTTPException(status_code=400, detail="This WFH request has already been processed or has lapsed")

    if not can_user_approve_request(current_user, wfh.employee):
        raise HTTPException(
            status_code=403,
            detail="Not authorized to review this WFH request under corporate hierarchy / zonal policy.",
        )

    if payload.status == "approved":
        wfh.status = "approved"
        wfh.reviewed_by_id = current_user.id
        wfh.reviewed_at = get_ist_now()
        wfh.rejection_reason = None
    elif payload.status == "rejected":
        wfh.status = "rejected"
        wfh.rejection_reason = payload.rejection_reason or "Declined by management"
        wfh.reviewed_by_id = current_user.id
        wfh.reviewed_at = get_ist_now()
    else:
        raise HTTPException(status_code=400, detail="Status must be 'approved' or 'rejected'")

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action=f"WFH_{payload.status.upper()}",
        entity="WfhRequest",
        entity_id=wfh.id,
        old_value="pending",
        new_value=f"{payload.status} by {current_user.name}",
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
        status=wfh.status,
        reason=wfh.reason,
        reviewer_remarks=wfh.rejection_reason,
    )
    notify_leave_status(db, wfh.employee_id, "wfh", wfh.status, wfh.start_date, wfh.end_date, current_user.name, background_tasks)

    return {"message": f"WFH request {payload.status} successfully.", "request_id": wfh.id}


@router.post("/wfh/{request_id}/cancel", response_model=WfhRequestOut)
async def api_cancel_wfh(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Cancel a pending or upcoming Work From Home request.
    Employees can cancel their own requests; HR Admins can cancel for any employee.
    """
    wfh = db.query(WfhRequest).options(joinedload(WfhRequest.employee)).filter(WfhRequest.id == request_id).first()
    if not wfh:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="WFH request not found.")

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
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to cancel this WFH request.",
        )

    if wfh.status not in ["pending", "approved"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot cancel a WFH request with status '{wfh.status}'. Only pending or approved requests can be cancelled.",
        )

    today = get_ist_today()
    if not can_revoke_past:
        if wfh.start_date < today:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Past Work From Home requests cannot be cancelled by employees because the date has already passed. Please contact HR.",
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
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Cannot cancel WFH for finalized payroll month {month_name}. Reopen or reset the payslip first.",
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
    db.refresh(wfh)
    if current_user.id != wfh.employee_id:
        notify_leave_status(db, wfh.employee_id, "wfh", "revoked", wfh.start_date, wfh.end_date, current_user.name)

    return WfhRequestOut(
        id=wfh.id,
        employee_id=wfh.employee_id,
        employee_name=wfh.employee.name if wfh.employee else None,
        start_date=wfh.start_date,
        end_date=wfh.end_date,
        total_days=wfh.total_days,
        is_half_day=wfh.is_half_day,
        half_day_session=wfh.half_day_session,
        reason=wfh.reason,
        status=wfh.status,
        is_direct_allocation=wfh.is_direct_allocation,
        reviewed_by_id=wfh.reviewed_by_id,
        reviewed_by_name=wfh.reviewed_by.name if wfh.reviewed_by else None,
        reviewed_at=wfh.reviewed_at,
        rejection_reason=wfh.rejection_reason,
        created_at=wfh.created_at,
    )


def _count_statuses_for_model(
    db: Session,
    model,
    current_user: Employee,
    scope: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    q: Optional[str] = None,
) -> dict:
    """Compute exact per-status counts via SQL GROUP BY for LeaveApplication or WfhRequest."""
    query = db.query(model.status, func.count(model.id), func.coalesce(func.sum(model.total_days), 0.0))
    is_emp_joined = False

    if scope == "my" or current_user.role in ["employee", "intern"]:
        query = query.filter(model.employee_id == current_user.id)
    elif current_user.role == "manager":
        query = query.join(Employee, model.employee_id == Employee.id).filter(
            Employee.department_id == current_user.department_id,
            Employee.role.notin_(["super_admin", "admin", "hr", "hr_admin"]),
        )
        is_emp_joined = True
        if scope == "team":
            query = query.filter(model.employee_id != current_user.id)
    elif (
        current_user.role in ["hr", "hr_admin"]
        and getattr(current_user, "hr_zone_scope", "all_zones") == "zone_only"
        and current_user.zone_id
    ):
        query = query.join(Employee, model.employee_id == Employee.id).filter(
            Employee.zone_id == current_user.zone_id,
            Employee.role.notin_(["super_admin", "admin", "hr", "hr_admin"]),
        )
        is_emp_joined = True
        if scope == "team":
            query = query.filter(model.employee_id != current_user.id)
    else:
        query = query.join(Employee, model.employee_id == Employee.id)
        is_emp_joined = True
        if current_user.role != "super_admin":
            query = query.filter(Employee.role != "super_admin")
        if scope == "team":
            query = query.filter(model.employee_id != current_user.id)

    if date is not None:
        query = query.filter(model.start_date <= date, model.end_date >= date)
    elif year and month:
        _, last_day = calendar.monthrange(year, month)
        m_start = datetime.date(year, month, 1)
        m_end = datetime.date(year, month, last_day)
        query = query.filter(model.start_date <= m_end, model.end_date >= m_start)
    elif year:
        y_start = datetime.date(year, 1, 1)
        y_end = datetime.date(year, 12, 31)
        query = query.filter(model.start_date <= y_end, model.end_date >= y_start)

    if q and q.strip():
        if not is_emp_joined:
            query = query.join(Employee, model.employee_id == Employee.id)
        search_term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Employee.name.ilike(search_term),
                Employee.email.ilike(search_term),
                cast(Employee.id, String).ilike(search_term),
                model.reason.ilike(search_term),
            )
        )

    rows = query.group_by(model.status).all()
    counts = {"all": 0, "pending": 0, "approved": 0, "rejected": 0, "lapsed": 0}
    approved_days = 0.0
    for st, cnt, total_d in rows:
        key = (st or "").lower()
        n = int(cnt or 0)
        if key in counts:
            counts[key] += n
        if key == "approved":
            approved_days += float(total_d or 0.0)
        counts["all"] += n
    return counts, round(approved_days, 1)


@router.get("/status-counts")
async def api_get_leave_status_counts(
    scope: Optional[str] = Query(None),
    month: Optional[int] = None,
    year: Optional[int] = None,
    date: Optional[datetime.date] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Return exact SQL-aggregated status counts and approved taken days without loading full rows."""
    auto_lapse_pending_requests(db)
    leaves, leave_taken = _count_statuses_for_model(db, LeaveApplication, current_user, scope, month, year, date, q)
    wfh, wfh_taken = _count_statuses_for_model(db, WfhRequest, current_user, scope, month, year, date, q)
    combined = {k: leaves[k] + wfh[k] for k in leaves}
    return {
        "leaves": leaves,
        "wfh": wfh,
        "combined": combined,
        "taken_days": round(leave_taken + wfh_taken, 1),
        "leave_taken_days": leave_taken,
        "wfh_taken_days": wfh_taken,
    }
