from typing import List, Optional
import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, func, case

from app.database import get_db
from app.models.employee import Employee
from app.models.department import Department
from app.models.payroll import Payslip
from app.models.company import Company
from app.models.audit import AuditLog
from app.dependencies import require_auth, RoleChecker
from app.utils.permissions import assert_can_manage_employee, can_manage_employee, apply_subordinate_scope_filter
from app.utils.timezone import get_ist_now
from app.services.notification_service import notify_payslip_published
from app.services.payroll_calculator import (
    generate_draft_payslip,
    bulk_generate_payslips,
    bulk_update_payslip_status,
    bulk_delete_draft_payslips,
    bulk_generate_payslips_zip,
    freeze_payslip_bank_snapshot,
)
from app.services.pdf_generator import generate_payslip_pdf
from app.services.formatters import get_payslip_pdf_filename
from app.services.email_service import send_payslip_email
from app.schemas.payroll import (
    GenerateDraftRequest,
    GenerateBulkDraftRequest,
    GenerateBulkPayrollRequest,
    BulkStatusUpdateRequest,
    BulkDeleteRequest,
    BulkPayrollResult,
    PayslipOut,
    PayslipUpdate,
    PayrollSummary,
)

router = APIRouter(prefix="/payroll", tags=["Payroll"])
allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])



def _format_payslip_out(payslip: Payslip) -> PayslipOut:
    return PayslipOut(
        id=payslip.id,
        employee_id=payslip.employee_id,
        month=payslip.month,
        year=payslip.year,
        generated_on=payslip.generated_on,
        payable_days=payslip.payable_days or 22,
        days_worked=payslip.days_worked or 0.0,
        basic=payslip.basic or 0.0,
        hra=payslip.hra or 0.0,
        allowances=payslip.allowances or 0.0,
        bonus=payslip.bonus or 0.0,
        pf=payslip.pf or 0.0,
        tax=payslip.tax or 0.0,
        other_deductions=payslip.other_deductions or 0.0,
        net_salary=payslip.net_salary or 0.0,
        status=payslip.status or "draft",
        employee_name=payslip.employee.name if payslip.employee else None,
        employee_email=payslip.employee.email if payslip.employee else None,
        department_name=payslip.employee.department.name if payslip.employee and payslip.employee.department else None,
        designation_title=payslip.employee.designation.title if payslip.employee and payslip.employee.designation else None,
    )


@router.get("", response_model=List[PayslipOut])
@router.get("/", response_model=List[PayslipOut])
async def list_payslips(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    employee_id: Optional[int] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    scope: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(50, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    eff_offset = (page - 1) * limit if page is not None else offset

    query = (
        db.query(Payslip)
        .outerjoin(Employee, Payslip.employee_id == Employee.id)
        .outerjoin(Department, Employee.department_id == Department.id)
        .options(
            joinedload(Payslip.employee).joinedload(Employee.department),
            joinedload(Payslip.employee).joinedload(Employee.designation),
        )
    )

    is_super = current_user.role == "super_admin" or getattr(current_user, "is_super_admin", False)
    is_hr_or_admin = is_super or current_user.role in ["admin", "hr", "hr_admin"]

    if not is_hr_or_admin:
        selected_scope = "my"
    elif is_super:
        selected_scope = "team"
    elif scope in ("my", "team"):
        selected_scope = scope
    elif employee_id == current_user.id:
        selected_scope = "my"
    else:
        selected_scope = "team"

    # Role-based scoping:
    # - Personal ('my'): strictly own finalized or paid payslips
    # - Team ('team'): exclude own payslips, apply hierarchy RBAC for HR roles
    if selected_scope == "my":
        query = query.filter(
            Payslip.employee_id == current_user.id,
            Payslip.status.in_(["finalized", "paid"]),
        )
    else:
        query = query.filter(Payslip.employee_id != current_user.id)
        if current_user.role in ["hr", "hr_admin"]:
            from app.utils.permissions import apply_subordinate_scope_filter

            query = apply_subordinate_scope_filter(query, current_user, Employee)
        if employee_id is not None:
            query = query.filter(Payslip.employee_id == employee_id)

    if month is not None:
        query = query.filter(Payslip.month == month)
    if year is not None:
        query = query.filter(Payslip.year == year)

    if q and q.strip():
        q_clean = q.strip().lower()
        search_term = f"%{q_clean}%"
        month_names = [
            "january", "february", "march", "april", "may", "june",
            "july", "august", "september", "october", "november", "december",
        ]
        matched_months = [
            idx + 1
            for idx, m_name in enumerate(month_names)
            if q_clean in m_name or q_clean in m_name[:3]
        ]
        q_filters = [
            Employee.name.ilike(search_term),
            Employee.email.ilike(search_term),
            Department.name.ilike(search_term),
        ]
        if matched_months:
            q_filters.append(Payslip.month.in_(matched_months))
        if "/" in q_clean:
            parts = q_clean.split("/", 1)
            if parts[0].isdigit():
                q_filters.append(Payslip.month == int(parts[0]))
        query = query.filter(or_(*q_filters))

    norm_status = status_filter.strip().lower() if status_filter and status_filter.strip() else ""
    if norm_status == "all":
        norm_status = ""

    if selected_scope == "team" and not (is_super or current_user.role == "admin"):
        ordered_all = query.order_by(Payslip.year.desc(), Payslip.month.desc(), Payslip.id.desc()).all()
        managed = [p for p in ordered_all if p.employee and can_manage_employee(current_user, p.employee)]
        all_count = len(managed)
        draft_count = sum(1 for p in managed if (p.status or "draft").lower() == "draft")
        finalized_count = sum(1 for p in managed if (p.status or "").lower() == "finalized")
        paid_count = sum(1 for p in managed if (p.status or "").lower() == "paid")

        if norm_status:
            filtered = [p for p in managed if (p.status or "draft").lower() == norm_status]
        else:
            filtered = managed

        total_count = len(filtered)
        records = filtered[eff_offset : eff_offset + limit]
    else:
        counts_row = query.with_entities(
            func.count(Payslip.id),
            func.coalesce(func.sum(case((Payslip.status == "draft", 1), else_=0)), 0),
            func.coalesce(func.sum(case((Payslip.status == "finalized", 1), else_=0)), 0),
            func.coalesce(func.sum(case((Payslip.status == "paid", 1), else_=0)), 0),
        ).first()
        all_count = int(counts_row[0] or 0) if counts_row else 0
        draft_count = int(counts_row[1] or 0) if counts_row else 0
        finalized_count = int(counts_row[2] or 0) if counts_row else 0
        paid_count = int(counts_row[3] or 0) if counts_row else 0

        if norm_status and selected_scope == "team":
            query = query.filter(Payslip.status == norm_status)

        ordered = query.order_by(Payslip.year.desc(), Payslip.month.desc(), Payslip.id.desc())
        total_count = ordered.count()
        records = ordered.offset(eff_offset).limit(limit).all()

    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Has-Next"] = "true" if (eff_offset + limit) < total_count else "false"
        response.headers["X-All-Count"] = str(all_count)
        response.headers["X-Draft-Count"] = str(draft_count)
        response.headers["X-Finalized-Count"] = str(finalized_count)
        response.headers["X-Paid-Count"] = str(paid_count)

    return [_format_payslip_out(p) for p in records]


@router.get("/summary", response_model=PayrollSummary)
async def get_payroll_summary(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    is_super = current_user.role == "super_admin" or getattr(current_user, "is_super_admin", False)
    query = db.query(Payslip).join(Employee, Payslip.employee_id == Employee.id).filter(Payslip.employee_id != current_user.id)
    if not (is_super or current_user.role == "admin"):
        from app.utils.permissions import apply_subordinate_scope_filter

        query = apply_subordinate_scope_filter(query, current_user, Employee)
    if month is not None:
        query = query.filter(Payslip.month == month)
    if year is not None:
        query = query.filter(Payslip.year == year)

    records = query.order_by(Payslip.year.desc(), Payslip.month.desc()).all()

    total_net = sum(p.net_salary or 0.0 for p in records)
    draft_count = sum(1 for p in records if p.status == "draft")
    finalized_count = sum(1 for p in records if p.status in ["finalized", "paid"])

    return PayrollSummary(
        month=month,
        year=year,
        total_records=len(records),
        total_net=round(total_net, 2),
        draft_count=draft_count,
        finalized_count=finalized_count,
        payslips=[_format_payslip_out(p) for p in records],
    )


@router.post("/generate-draft", response_model=PayslipOut, status_code=status.HTTP_201_CREATED)
async def create_draft_payslip(
    req: GenerateDraftRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    # Verify employee exists
    employee = db.query(Employee).filter(Employee.id == req.employee_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Employee with ID {req.employee_id} not found"
        )

    # Hierarchical Protection: lower role cannot generate payslip for equal or higher role
    assert_can_manage_employee(current_user, employee, "generate draft payslip for")

    # Check if payslip already exists for this month/year
    existing = db.query(Payslip).filter(
        Payslip.employee_id == req.employee_id,
        Payslip.month == req.month,
        Payslip.year == req.year,
    ).first()

    if existing:
        return _format_payslip_out(existing)

    draft_data = generate_draft_payslip(db, req.employee_id, req.month, req.year)
    if not draft_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to compute draft payslip data"
        )

    from sqlalchemy.exc import IntegrityError
    payslip = Payslip(**draft_data)
    db.add(payslip)
    try:
        db.commit()
        db.refresh(payslip)
    except IntegrityError:
        db.rollback()
        existing = db.query(Payslip).filter(
            Payslip.employee_id == req.employee_id,
            Payslip.month == req.month,
            Payslip.year == req.year,
        ).first()
        if existing:
            return _format_payslip_out(existing)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A payslip already exists for {req.month}/{req.year}.",
        )

    # Audit log
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="PAYSLIP_DRAFT_GENERATE",
        entity="Payslip",
        entity_id=payslip.id,
        old_value=None,
        new_value=f"Draft generated for employee {employee.name} ({req.month}/{req.year})",
    )
    db.add(audit)
    db.commit()

    return _format_payslip_out(payslip)


@router.post("/bulk-generate", response_model=BulkPayrollResult)
@router.post("/generate-bulk-draft", response_model=BulkPayrollResult)
async def create_bulk_draft_payslips(
    req: GenerateBulkPayrollRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    result = bulk_generate_payslips(
        db=db,
        month=req.month,
        year=req.year,
        department_id=req.department_id,
        overwrite_drafts=req.overwrite_drafts,
        actor=current_user,
    )
    return BulkPayrollResult(**result)


@router.post("/bulk-status")
async def batch_update_status(
    req: BulkStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    try:
        res = bulk_update_payslip_status(
            db=db,
            payslip_ids=req.payslip_ids,
            new_status=req.status,
            actor=current_user,
        )
        return res
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/bulk-delete")
async def batch_delete_drafts(
    req: BulkDeleteRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    try:
        res = bulk_delete_draft_payslips(
            db=db,
            payslip_ids=req.payslip_ids,
            actor=current_user,
        )
        return res
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.get("/bulk-export-zip")
@router.post("/bulk-export-zip")
async def batch_export_zip(
    ids: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    id_list = [int(x.strip()) for x in ids.split(",") if x.strip().isdigit()] if ids else []
    if not id_list:
        scope_q = db.query(Payslip.id).join(Employee, Payslip.employee_id == Employee.id)
        if current_user.role in ["hr", "hr_admin"]:
            scope_q = apply_subordinate_scope_filter(scope_q, current_user, Employee)
        elif current_user.role != "super_admin":
            scope_q = scope_q.filter(Employee.role != "super_admin")
        id_list = [p[0] for p in scope_q.all()]

    if not id_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No payslips available to export")

    try:
        zip_stream = bulk_generate_payslips_zip(db, id_list, actor=current_user)
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    timestamp = datetime.date.today().strftime("%Y%m%d")
    headers = {
        "Content-Disposition": f'attachment; filename="payslips_batch_{timestamp}.zip"'
    }
    return Response(
        content=zip_stream.getvalue(),
        media_type="application/zip",
        headers=headers,
    )



@router.get("/payslips/{payslip_id}", response_model=PayslipOut)
async def get_payslip(
    payslip_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    payslip = db.query(Payslip).filter(Payslip.id == payslip_id).first()
    if not payslip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Payslip with ID {payslip_id} not found"
        )

    if current_user.id != payslip.employee_id:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"] and not getattr(current_user, "is_super_admin", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to access this payslip"
            )
        if not can_manage_employee(current_user, payslip.employee) and current_user.role not in ["super_admin", "admin"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to view payslip of higher or equal corporate tier"
            )
    elif payslip.status == "draft":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorized to access this payslip (in draft review)"
        )

    return _format_payslip_out(payslip)


@router.put("/payslips/{payslip_id}", response_model=PayslipOut)
async def update_payslip(
    payslip_id: int,
    payload: PayslipUpdate,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    payslip = db.query(Payslip).filter(Payslip.id == payslip_id).first()
    if not payslip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Payslip with ID {payslip_id} not found"
        )

    # Hierarchical Protection: lower role cannot edit payslip of equal or higher role
    assert_can_manage_employee(current_user, payslip.employee, "edit payslip for")

    old_val = (
        f"Date: {payslip.generated_on}, Basic: {payslip.basic}, Days: {payslip.days_worked}/{payslip.payable_days}, "
        f"Net: {payslip.net_salary}, Status: {payslip.status}"
    )

    if payload.generated_on is not None:
        payslip.generated_on = payload.generated_on
    if payload.payable_days is not None:
        payslip.payable_days = payload.payable_days
    if payload.days_worked is not None:
        payslip.days_worked = payload.days_worked
    if payload.basic is not None:
        payslip.basic = payload.basic
    if payload.hra is not None:
        payslip.hra = payload.hra
    if payload.allowances is not None:
        payslip.allowances = payload.allowances
    if payload.bonus is not None:
        payslip.bonus = payload.bonus
    if payload.pf is not None:
        payslip.pf = payload.pf
    if payload.tax is not None:
        payslip.tax = payload.tax
    if payload.other_deductions is not None:
        payslip.other_deductions = payload.other_deductions
    if payload.status is not None:
        clean_status = payload.status.strip().lower()
        if clean_status not in ("draft", "finalized", "paid"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status. Allowed values: draft, finalized, paid.",
            )
        payslip.status = clean_status
        if clean_status in ("finalized", "paid"):
            freeze_payslip_bank_snapshot(payslip)
        elif clean_status == "draft":
            payslip.bank_name = None
            payslip.account_number = None
            payslip.ifsc_code = None

    payslip.net_salary = round(
        ((payslip.basic or 0.0) + (payslip.hra or 0.0) + (payslip.allowances or 0.0) + (payslip.bonus or 0.0))
        - ((payslip.pf or 0.0) + (payslip.tax or 0.0) + (payslip.other_deductions or 0.0)),
        2,
    )

    new_val = (
        f"Date: {payslip.generated_on}, Basic: {payslip.basic}, Days: {payslip.days_worked}/{payslip.payable_days}, "
        f"Net: {payslip.net_salary}, Status: {payslip.status}"
    )

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="PAYSLIP_EDIT",
        entity="Payslip",
        entity_id=payslip.id,
        old_value=old_val,
        new_value=new_val,
    )
    db.add(audit)
    db.commit()
    db.refresh(payslip)
    notify_payslip_published(db, payslip)

    return _format_payslip_out(payslip)


@router.get("/payslips/{payslip_id}/pdf")
async def download_payslip_pdf(
    payslip_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    payslip = db.query(Payslip).filter(Payslip.id == payslip_id).first()
    if not payslip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Payslip with ID {payslip_id} not found"
        )

    if current_user.id != payslip.employee_id:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"] and not getattr(current_user, "is_super_admin", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to download this payslip"
            )
        if not can_manage_employee(current_user, payslip.employee) and current_user.role not in ["super_admin", "admin"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to download payslip of higher or equal corporate tier"
            )
    elif payslip.status == "draft":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorized to download this payslip (in draft review)"
        )


    company = db.query(Company).first()
    pdf_buffer = generate_payslip_pdf(payslip, company, payslip.employee)
    filename = get_payslip_pdf_filename(payslip)

    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"'
    }
    return Response(
        content=pdf_buffer.read(),
        media_type="application/pdf",
        headers=headers,
    )


@router.post("/payslips/{payslip_id}/send-email")
async def api_send_payslip_email(
    payslip_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Send the finalized or paid payslip PDF statement directly to the employee's registered email.
    Employees can email their own payslips; HR Admins can send for any employee.
    """
    payslip = db.query(Payslip).filter(Payslip.id == payslip_id).first()
    if not payslip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Payslip with ID {payslip_id} not found."
        )

    if current_user.id != payslip.employee_id:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"] and not getattr(current_user, "is_super_admin", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to email this payslip."
            )
        if not can_manage_employee(current_user, payslip.employee) and current_user.role not in ["super_admin", "admin"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized to email payslip of higher or equal corporate tier."
            )

    if payslip.status not in ["finalized", "paid"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot email draft payslips. Payslip must be finalized or marked as paid first.",
        )

    if not payslip.employee or not payslip.employee.email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No registered email address found for this employee.",
        )

    company = db.query(Company).first()
    try:
        sent = send_payslip_email(payslip, employee=payslip.employee, company=company)
        if not sent:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to dispatch payslip email via SMTP server."
            )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error sending payslip email: {str(e)}"
        )

    payslip.emailed_at = get_ist_now()
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="PAYSLIP_EMAIL_SENT",
        entity="Payslip",
        entity_id=payslip.id,
        old_value=None,
        new_value=f"Payslip #{payslip.id} for month {payslip.month}/{payslip.year} emailed to {payslip.employee.email}.",
    )
    db.add(audit)
    db.commit()

    return {"message": f"Payslip successfully emailed to {payslip.employee.email}."}
