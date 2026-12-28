from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session
import datetime

from app.database import get_db
from app.dependencies import require_auth
from app.models.employee import Employee
from app.models.attendance import Attendance
from app.models.document import EmployeeDocument
from app.models.payroll import Payslip
from app.models.department import Department
from app.utils.timezone import get_ist_today
from app.templates_config import templates
from app.routers.leaves import auto_lapse_pending_requests

router = APIRouter()


@router.get("/dashboard", response_class=HTMLResponse)
async def dashboard(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    auto_lapse_pending_requests(db)
    today = get_ist_today()
    attendance_today = db.query(Attendance).filter(
        Attendance.employee_id == current_user.id,
        Attendance.date == today
    ).first()
    
    stats = {}
    recent_attendances = []
    unassigned_zone_notice = (
        current_user.role in ['hr', 'hr_admin']
        and getattr(current_user, "hr_zone_scope", "all") == "zone_only"
        and not current_user.zone_id
    )
    if current_user.role in ['super_admin', 'admin', 'hr', 'hr_admin']:
        from app.utils.permissions import apply_subordinate_scope_filter

        emp_q = db.query(Employee).filter(Employee.is_active == True, Employee.role != 'super_admin')
        if current_user.role in ['hr', 'hr_admin']:
            emp_q = apply_subordinate_scope_filter(emp_q, current_user, Employee)
        stats['total_employees'] = emp_q.count()

        att_q = (
            db.query(Attendance)
            .join(Employee, Attendance.employee_id == Employee.id)
            .filter(
                Employee.role != 'super_admin',
                Attendance.date == today,
                Attendance.check_in.isnot(None)
            )
        )
        if current_user.role in ['hr', 'hr_admin']:
            att_q = apply_subordinate_scope_filter(att_q, current_user, Employee)
        stats['present_today'] = att_q.count()

        doc_q = db.query(EmployeeDocument).join(Employee, EmployeeDocument.employee_id == Employee.id).filter(EmployeeDocument.status == 'pending')
        if current_user.role in ['hr', 'hr_admin']:
            doc_q = apply_subordinate_scope_filter(doc_q, current_user, Employee)
        stats['pending_docs'] = doc_q.count()

        stats['draft_payslips'] = db.query(Payslip).filter(
            Payslip.status == 'draft'
        ).count()

        rec_att_q = (
            db.query(Attendance)
            .join(Employee, Attendance.employee_id == Employee.id)
            .filter(
                Employee.role != 'super_admin',
                Attendance.date == today
            )
        )
        if current_user.role in ['hr', 'hr_admin']:
            rec_att_q = apply_subordinate_scope_filter(rec_att_q, current_user, Employee)
        recent_attendances = (
            rec_att_q.order_by(Attendance.check_in.desc())
            .limit(5)
            .all()
        )
    else:
        # For manager/employee, get personal monthly attendance count & latest payslip
        stats['my_present_days'] = db.query(Attendance).filter(
            Attendance.employee_id == current_user.id,
            Attendance.date >= today.replace(day=1),
            Attendance.check_in.isnot(None)
        ).count()
        stats['my_pending_docs'] = db.query(EmployeeDocument).filter(
            EmployeeDocument.employee_id == current_user.id,
            EmployeeDocument.status == 'pending'
        ).count()
        stats['latest_payslip'] = db.query(Payslip).filter(
            Payslip.employee_id == current_user.id
        ).order_by(Payslip.year.desc(), Payslip.month.desc()).first()

        if current_user.role == 'manager':
            from app.utils.permissions import apply_subordinate_scope_filter
            from app.models.leave import LeaveApplication, WfhRequest

            stats['team_count'] = apply_subordinate_scope_filter(
                db.query(Employee).filter(Employee.is_active == True, Employee.id != current_user.id),
                current_user,
                Employee,
            ).count()
            pend_lv = apply_subordinate_scope_filter(
                db.query(LeaveApplication).join(Employee, LeaveApplication.employee_id == Employee.id).filter(
                    LeaveApplication.status == 'pending',
                    LeaveApplication.employee_id != current_user.id,
                ),
                current_user,
                Employee,
            ).count()
            pend_wfh = apply_subordinate_scope_filter(
                db.query(WfhRequest).join(Employee, WfhRequest.employee_id == Employee.id).filter(
                    WfhRequest.status == 'pending',
                    WfhRequest.employee_id != current_user.id,
                ),
                current_user,
                Employee,
            ).count()
            stats['pending_approvals'] = pend_lv + pend_wfh

    return templates.TemplateResponse(
        request, 
        "dashboard/dashboard.html", 
        {
            "user": current_user, 
            "attendance_today": attendance_today,
            "stats": stats,
            "recent_attendances": recent_attendances,
            "unassigned_zone_notice": unassigned_zone_notice,
            "today": today
        }
    )
