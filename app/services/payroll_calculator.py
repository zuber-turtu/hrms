import io
import zipfile
import datetime
import calendar
from typing import Optional, List, Dict, Any, Set
from sqlalchemy.orm import Session
from sqlalchemy import extract, or_

from app.models.employee import Employee
from app.models.attendance import Attendance
from app.models.company import Company, CompanyHoliday
from app.models.payroll import Payslip
from app.models.audit import AuditLog
from app.models.leave import LeaveApplication, LeaveType
from app.services.pdf_generator import generate_payslip_pdf
from app.services.formatters import get_payslip_pdf_filename, get_month_name
from app.services.notification_service import notify_payslip_published
from app.config import settings
from app.utils.timezone import get_ist_today
from app.utils.permissions import can_manage_employee


def get_company_week_offs(company: Optional[Company]) -> Set[int]:
    """Return set of Python weekday ints (0=Mon..6=Sun) configured as paid week-offs."""
    raw = getattr(company, "week_off_days", None) if company else None
    if raw is None:
        return {5, 6}
    if not str(raw).strip():
        return set()
    return {int(x.strip()) for x in str(raw).split(",") if x.strip() in {"0", "1", "2", "3", "4", "5", "6"}}


def calculate_pro_rata(amount: float, days_worked: float, payable_days: int) -> float:
    if payable_days == 0:
        return 0.0
    return round(amount * (days_worked / payable_days), 2)


def compute_payroll_breakdown(
    db: Session,
    employee: Employee,
    month: int,
    year: int,
    company: Optional[Company] = None,
) -> Dict[str, Any]:
    """
    Compute transparent day-by-day payroll credit breakdown for (employee, month, year):
    - payable_days: calendar days in the month (28/29/30/31)
    - active employment window: max(month_start, employee.joining_date) .. month_end
    - respects attendance hours vs half_day_threshold_hours (1.0 or 0.5),
      paid leaves (1.0 or 0.5), unpaid LWP (deducts 1.0 or 0.5), and paid week-offs.
    """
    if company is None:
        company = db.query(Company).first()

    num_days = calendar.monthrange(year, month)[1]
    start_of_month = datetime.date(year, month, 1)
    end_of_month = datetime.date(year, month, num_days)
    today = get_ist_today()

    half_day_threshold = (
        company.half_day_threshold_hours
        if company and company.half_day_threshold_hours
        else settings.COMPANY_HALF_DAY_HOURS
    )
    week_offs = get_company_week_offs(company)

    # Mandatory company holidays for the employee's zone (or global) in this month
    holiday_q = db.query(CompanyHoliday.date).filter(
        CompanyHoliday.date >= start_of_month,
        CompanyHoliday.date <= end_of_month,
        CompanyHoliday.is_optional == False,
    )
    if employee.zone_id:
        holiday_q = holiday_q.filter(or_(CompanyHoliday.zone_id == None, CompanyHoliday.zone_id == employee.zone_id))
    else:
        holiday_q = holiday_q.filter(CompanyHoliday.zone_id == None)
    holiday_dates: Set[datetime.date] = {row[0] for row in holiday_q.all()}

    # Attendance records for the month
    attendances = db.query(Attendance).filter(
        Attendance.employee_id == employee.id,
        extract('month', Attendance.date) == month,
        extract('year', Attendance.date) == year,
    ).all()

    att_by_day: Dict[datetime.date, float] = {}
    half_day_by_day: Dict[datetime.date, float] = {}
    ordered_attendances = sorted(
        attendances,
        key=lambda a: (
            a.date or datetime.date.max,
            a.check_in if a.check_in is not None else datetime.datetime.max,
            a.id if a.id is not None else 0,
        ),
    )
    for a in ordered_attendances:
        if not a.date:
            continue
        if a.date not in half_day_by_day and a.expected_half_day_hours is not None:
            half_day_by_day[a.date] = float(a.expected_half_day_hours)
        day_half_thr = half_day_by_day.get(a.date, half_day_threshold)
        if a.check_in and a.check_out:
            hrs = max(0.0, (a.check_out - a.check_in).total_seconds() / 3600.0)
            att_by_day[a.date] = att_by_day.get(a.date, 0.0) + hrs
        elif a.check_in:
            # Overridden or active today punch counts as full day; unclosed past punch counts as half-day
            hrs = day_half_thr if (a.is_overridden or a.date == today) else (day_half_thr * 0.5)
            att_by_day[a.date] = att_by_day.get(a.date, 0.0) + hrs

    # Approved leaves overlapping this month
    approved_leaves = (
        db.query(LeaveApplication)
        .join(LeaveType, LeaveApplication.leave_type_id == LeaveType.id)
        .filter(
            LeaveApplication.employee_id == employee.id,
            LeaveApplication.status == "approved",
            LeaveApplication.start_date <= end_of_month,
            LeaveApplication.end_date >= start_of_month,
        )
        .all()
    )

    paid_leave_by_day: Dict[datetime.date, float] = {}
    unpaid_leave_by_day: Dict[datetime.date, float] = {}
    for app in approved_leaves:
        is_paid = bool(app.leave_type.is_paid) if app.leave_type else True
        day_amt = 0.5 if (app.is_half_day and app.start_date == app.end_date) else 1.0
        overlap_start = max(app.start_date, start_of_month)
        overlap_end = min(app.end_date, end_of_month)
        cur = overlap_start
        while cur <= overlap_end:
            target_map = paid_leave_by_day if is_paid else unpaid_leave_by_day
            target_map[cur] = min(1.0, target_map.get(cur, 0.0) + day_amt)
            cur += datetime.timedelta(days=1)

    joining = employee.joining_date
    leaving = getattr(employee, "leaving_date", None)
    active_start = max(start_of_month, joining) if joining else start_of_month
    active_end = min(end_of_month, today) if end_of_month >= today else end_of_month
    if leaving:
        active_end = min(active_end, leaving)

    attended_days = 0.0
    paid_leave_days = 0.0
    week_off_days_paid = 0.0
    holiday_days_paid = 0.0
    unpaid_leave_days = 0.0
    total_days_worked = 0.0

    cur = active_start
    while cur <= active_end:

        hrs = att_by_day.get(cur)
        att_credit = 0.0
        if hrs is not None:
            day_half_thr = half_day_by_day.get(cur, half_day_threshold)
            att_credit = 1.0 if hrs >= day_half_thr else 0.5

        paid_lv = paid_leave_by_day.get(cur, 0.0)
        unpaid_lv = unpaid_leave_by_day.get(cur, 0.0)
        is_week_off = cur.weekday() in week_offs
        is_holiday = cur in holiday_dates

        if att_credit > 0 or paid_lv > 0:
            effective_unpaid = max(0.0, unpaid_lv - att_credit)
            max_allowed = max(0.0, 1.0 - effective_unpaid)
            day_credit = min(max_allowed, att_credit + paid_lv)
            attended_days += min(att_credit, day_credit)
            paid_leave_days += max(0.0, day_credit - min(att_credit, day_credit))
            total_days_worked += day_credit
            if effective_unpaid > 0:
                unpaid_leave_days += effective_unpaid
        elif unpaid_lv > 0:
            unpaid_leave_days += unpaid_lv
        elif is_week_off:
            week_off_days_paid += 1.0
            total_days_worked += 1.0
        elif is_holiday:
            holiday_days_paid += 1.0
            total_days_worked += 1.0

        cur += datetime.timedelta(days=1)

    total_days_worked = min(round(total_days_worked, 1), float(num_days))

    return {
        "payable_days": num_days,
        "days_worked": total_days_worked,
        "attended_days": round(attended_days, 1),
        "paid_leave_days": round(paid_leave_days, 1),
        "week_off_days_paid": round(week_off_days_paid, 1),
        "holiday_days_paid": round(holiday_days_paid, 1),
        "unpaid_leave_days": round(unpaid_leave_days, 1),
        "evaluated_through": active_end.isoformat() if active_start <= active_end else None,
    }


def generate_draft_payslip(db: Session, employee_id: int, month: int, year: int) -> Optional[dict]:
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee or employee.role == "super_admin":
        return None

    company = db.query(Company).first()
    breakdown = compute_payroll_breakdown(db, employee, month, year, company)
    payable_days = breakdown["payable_days"]
    days_worked = breakdown["days_worked"]

    base_salary = employee.base_salary or 0.0
    hra = employee.hra or 0.0
    custom_allowances = employee.custom_allowances or 0.0
    pf_deduction = employee.pf_deduction or 0.0
    tax_deduction = employee.tax_deduction or 0.0

    # Earnings prorated by days_worked / payable_days; statutory PF & TDS remain fixed monthly when days_worked > 0
    basic = calculate_pro_rata(base_salary, days_worked, payable_days)
    hra_val = calculate_pro_rata(hra, days_worked, payable_days)
    allowances = calculate_pro_rata(custom_allowances, days_worked, payable_days)

    pf = round(pf_deduction, 2) if days_worked > 0 else 0.0
    tax = round(tax_deduction, 2) if days_worked > 0 else 0.0

    net_salary = round(basic + hra_val + allowances - pf - tax, 2)

    return {
        "employee_id": employee.id,
        "month": month,
        "year": year,
        "payable_days": payable_days,
        "days_worked": days_worked,
        "basic": basic,
        "hra": hra_val,
        "allowances": allowances,
        "bonus": 0.0,
        "pf": pf,
        "tax": tax,
        "other_deductions": 0.0,
        "net_salary": net_salary,
        "status": "draft"
    }


def _apply_draft_recalc(existing: Payslip, draft_data: dict) -> None:
    """Update a draft Payslip's prorated fields while preserving manual bonus and other_deductions."""
    existing.payable_days = draft_data["payable_days"]
    existing.days_worked = draft_data["days_worked"]
    existing.basic = draft_data["basic"]
    existing.hra = draft_data["hra"]
    existing.allowances = draft_data["allowances"]
    existing.pf = draft_data["pf"]
    existing.tax = draft_data["tax"]
    existing.net_salary = round(
        draft_data["basic"]
        + draft_data["hra"]
        + draft_data["allowances"]
        + (existing.bonus or 0.0)
        - draft_data["pf"]
        - draft_data["tax"]
        - (existing.other_deductions or 0.0),
        2,
    )
    existing.generated_on = get_ist_today()


def refresh_draft_payslip_for_employee(
    db: Session,
    employee_id: int,
    month: int,
    year: int,
    commit: bool = True,
) -> bool:
    """Recalculate an open 'draft' payslip if one exists. Never touches 'finalized' or 'paid'."""
    existing = (
        db.query(Payslip)
        .filter(
            Payslip.employee_id == employee_id,
            Payslip.month == month,
            Payslip.year == year,
            Payslip.status == "draft",
        )
        .first()
    )
    if not existing:
        return False

    draft_data = generate_draft_payslip(db, employee_id, month, year)
    if not draft_data:
        return False

    _apply_draft_recalc(existing, draft_data)
    if commit:
        db.commit()
    return True


def refresh_draft_payslips_for_date_range(
    db: Session,
    start_date: Optional[datetime.date],
    end_date: Optional[datetime.date],
    employee_id: Optional[int] = None,
    zone_id: Optional[int] = None,
) -> int:
    """Refresh all open 'draft' payslips overlapping [start_date, end_date]."""
    if not start_date or not end_date:
        return 0
    if end_date < start_date:
        start_date, end_date = end_date, start_date

    ym_pairs = set()
    cur_y, cur_m = start_date.year, start_date.month
    while (cur_y, cur_m) <= (end_date.year, end_date.month):
        ym_pairs.add((cur_y, cur_m))
        if cur_m == 12:
            cur_y += 1
            cur_m = 1
        else:
            cur_m += 1

    updated = 0
    for y, m in sorted(ym_pairs):
        q = db.query(Payslip).filter(
            Payslip.month == m,
            Payslip.year == y,
            Payslip.status == "draft",
        )
        if employee_id is not None:
            q = q.filter(Payslip.employee_id == employee_id)
        elif zone_id is not None:
            q = q.join(Employee, Payslip.employee_id == Employee.id).filter(Employee.zone_id == zone_id)

        for draft in q.all():
            draft_data = generate_draft_payslip(db, draft.employee_id, m, y)
            if draft_data:
                _apply_draft_recalc(draft, draft_data)
                updated += 1

    if updated > 0:
        db.commit()
    return updated


def bulk_generate_payslips(
    db: Session,
    month: int,
    year: int,
    department_id: Optional[int] = None,
    overwrite_drafts: bool = False,
    actor: Optional[Employee] = None,
) -> Dict[str, Any]:
    """
    Generates draft payslips in bulk for eligible active employees.
    Safe & Idempotent:
      - Never touches or overwrites 'finalized' or 'paid' payslips.
      - If overwrite_drafts is True, recalculates unfinalized 'draft' payslips.
      - If overwrite_drafts is False, skips employees with existing 'draft'.
      - Inserts new 'draft' payslips for employees who don't have one yet.
    """
    query = db.query(Employee).filter(Employee.is_active == True, Employee.role != "super_admin")
    if department_id:
        query = query.filter(Employee.department_id == department_id)

    employees = query.all()

    created_count = 0
    updated_count = 0
    skipped_existing_count = 0
    skipped_finalized_count = 0
    errors = []

    for emp in employees:
        if actor and not can_manage_employee(actor, emp):
            continue
        try:
            existing = db.query(Payslip).filter(
                Payslip.employee_id == emp.id,
                Payslip.month == month,
                Payslip.year == year,
            ).first()

            if existing:
                if existing.status in ["finalized", "paid"]:
                    skipped_finalized_count += 1
                    continue
                elif existing.status == "draft":
                    if overwrite_drafts:
                        draft_data = generate_draft_payslip(db, emp.id, month, year)
                        if draft_data:
                            existing.payable_days = draft_data["payable_days"]
                            existing.days_worked = draft_data["days_worked"]
                            existing.basic = draft_data["basic"]
                            existing.hra = draft_data["hra"]
                            existing.allowances = draft_data["allowances"]
                            existing.pf = draft_data["pf"]
                            existing.tax = draft_data["tax"]
                            existing.net_salary = round(
                                draft_data["basic"]
                                + draft_data["hra"]
                                + draft_data["allowances"]
                                + (existing.bonus or 0.0)
                                - draft_data["pf"]
                                - draft_data["tax"]
                                - (existing.other_deductions or 0.0),
                                2,
                            )
                            existing.generated_on = get_ist_today()
                            updated_count += 1
                    else:
                        skipped_existing_count += 1
                    continue

            draft_data = generate_draft_payslip(db, emp.id, month, year)
            if draft_data:
                from sqlalchemy.exc import IntegrityError
                try:
                    with db.begin_nested():
                        payslip = Payslip(**draft_data)
                        db.add(payslip)
                        db.flush()
                    created_count += 1
                except IntegrityError:
                    skipped_existing_count += 1
            else:
                errors.append(f"Failed to generate draft calculation for employee {emp.name} (ID: {emp.id})")
        except Exception as e:
            errors.append(f"Error processing employee {emp.name}: {str(e)}")

    db.commit()

    if actor:
        audit = AuditLog(
            actor_id=actor.id,
            actor_email=actor.email,
            action="BULK_PAYROLL_GENERATE",
            entity="Payslip",
            old_value=None,
            new_value=(
                f"Bulk Payroll ({month}/{year}) executed. Created: {created_count}, "
                f"Updated: {updated_count}, Skipped Existing: {skipped_existing_count}, "
                f"Skipped Finalized/Paid: {skipped_finalized_count}, Errors: {len(errors)}"
            ),
        )
        db.add(audit)
        db.commit()

    return {
        "total_eligible": len(employees),
        "created": created_count,
        "updated": updated_count,
        "skipped_existing": skipped_existing_count,
        "skipped_finalized": skipped_finalized_count,
        "month": month,
        "year": year,
        "department_id": department_id,
        "errors": errors,
    }


def freeze_payslip_bank_snapshot(payslip: Payslip):
    """
    Snapshots the employee's active bank account details onto the payslip.
    Ensures that once a payslip is finalized or paid, subsequent changes to the employee's
    bank account will not affect this historical payslip.
    """
    if payslip.employee and payslip.employee.bank_account:
        bank = payslip.employee.bank_account
        payslip.bank_name = bank.bank_name or None
        payslip.account_number = bank.account_number or None
        payslip.ifsc_code = bank.ifsc_code or None


def bulk_update_payslip_status(
    db: Session,
    payslip_ids: List[int],
    new_status: str,
    actor: Optional[Employee] = None,
) -> Dict[str, Any]:
    """
    Updates the status of multiple payslips at once.
    Allowed target statuses: 'draft', 'finalized', 'paid'.
    Freezes bank details on 'finalized' or 'paid'.
    Clears frozen snapshot on 'draft' to allow dynamic re-syncing.
    """
    from app.utils.permissions import can_access_subordinate

    if new_status not in ["draft", "finalized", "paid"]:
        raise ValueError(f"Invalid status '{new_status}'. Allowed: draft, finalized, paid.")

    if not payslip_ids:
        return {"updated_count": 0, "status": new_status}

    payslips = db.query(Payslip).filter(Payslip.id.in_(payslip_ids)).all()
    if actor is not None:
        unauthorized = [p for p in payslips if not can_access_subordinate(actor, p.employee)]
        if unauthorized:
            raise PermissionError(
                "Operation not permitted: One or more selected payslips belong to employees outside your scope."
            )
    updated_count = 0

    for p in payslips:
        p.status = new_status
        if new_status in ["finalized", "paid"]:
            freeze_payslip_bank_snapshot(p)
        elif new_status == "draft":
            p.bank_name = None
            p.account_number = None
            p.ifsc_code = None
        updated_count += 1

    db.commit()
    if new_status in ["finalized", "paid"]:
        for p in payslips:
            notify_payslip_published(db, p)

    if actor and updated_count > 0:
        audit = AuditLog(
            actor_id=actor.id,
            actor_email=actor.email,
            action="BULK_PAYSLIP_STATUS_UPDATE",
            entity="Payslip",
            old_value=None,
            new_value=f"Batch updated {updated_count} payslips to status '{new_status}' (IDs: {payslip_ids[:20]})",
        )
        db.add(audit)
        db.commit()

    return {
        "updated_count": updated_count,
        "status": new_status,
    }


def bulk_delete_draft_payslips(
    db: Session,
    payslip_ids: List[int],
    actor: Optional[Employee] = None,
) -> Dict[str, Any]:
    """
    Deletes payslips in bulk.
    Safety rule: ONLY deletes payslips in 'draft' status. Never deletes finalized or paid records.
    """
    from app.utils.permissions import can_access_subordinate

    if not payslip_ids:
        return {"deleted_count": 0, "skipped_locked_count": 0}

    payslips = db.query(Payslip).filter(Payslip.id.in_(payslip_ids)).all()
    if actor is not None:
        unauthorized = [p for p in payslips if not can_access_subordinate(actor, p.employee)]
        if unauthorized:
            raise PermissionError(
                "Operation not permitted: One or more selected payslips belong to employees outside your scope."
            )
    deleted_count = 0
    skipped_count = 0

    for p in payslips:
        if p.status == "draft":
            db.delete(p)
            deleted_count += 1
        else:
            skipped_count += 1

    db.commit()

    if actor and deleted_count > 0:
        audit = AuditLog(
            actor_id=actor.id,
            actor_email=actor.email,
            action="BULK_PAYSLIP_DELETE",
            entity="Payslip",
            old_value=None,
            new_value=f"Batch deleted {deleted_count} draft payslips. Skipped {skipped_count} finalized/paid payslips.",
        )
        db.add(audit)
        db.commit()

    return {
        "deleted_count": deleted_count,
        "skipped_locked_count": skipped_count,
    }


def bulk_generate_payslips_zip(
    db: Session,
    payslip_ids: List[int],
    actor: Optional[Employee] = None,
) -> io.BytesIO:
    """
    Generates PDF documents for each selected payslip and packages them
    into an in-memory ZIP archive with guaranteed unique filenames.
    Uses ultra-fast vector ReportLab rendering to handle batches in milliseconds.
    """
    from app.services.pdf_generator import generate_payslip_pdf_reportlab
    from app.utils.permissions import can_access_subordinate
    import os
    
    company = db.query(Company).first()
    if not payslip_ids:
        raise ValueError("No payslip IDs provided for ZIP export.")
    payslips = db.query(Payslip).filter(Payslip.id.in_(payslip_ids)).all()
    if actor is not None:
        unauthorized = [p for p in payslips if not can_access_subordinate(actor, p.employee)]
        if unauthorized:
            raise PermissionError(
                "Operation not permitted: One or more selected payslips belong to employees outside your scope."
            )

    zip_buffer = io.BytesIO()
    used_names = set()

    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zip_file:
        for payslip in payslips:
            emp = payslip.employee
            if not emp:
                continue
            pdf_buffer = generate_payslip_pdf_reportlab(payslip, company, emp)
            base_filename = get_payslip_pdf_filename(payslip)

            filename = base_filename
            counter = 1
            while filename in used_names:
                name_part, ext = os.path.splitext(base_filename)
                filename = f"{name_part}_{payslip.id or counter}{ext}"
                counter += 1
            used_names.add(filename)

            zip_file.writestr(filename, pdf_buffer.getvalue())

    zip_buffer.seek(0)
    return zip_buffer


