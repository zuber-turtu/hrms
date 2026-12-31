import os
from fastapi import APIRouter, Depends, Request, Form, UploadFile, File, HTTPException, BackgroundTasks
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, cast, String, or_
from io import BytesIO
from collections import defaultdict
import datetime
import openpyxl
from typing import Optional, Union

from app.database import get_db
from app.models.employee import (
    Employee,
    EmployeeProfile,
    EmployeeBankAccount,
    EmployeeEmergencyContact,
    SalaryStructure,
)
from app.models.department import Department, Designation
from app.models.attendance import Attendance
from app.models.payroll import Payslip
from app.models.company import Company, CompanyZone
from app.dependencies import require_auth, RoleChecker, get_password_hash, create_access_token
from app.utils.password_policy import validate_password_strength
from app.models.audit import AuditLog
from app.config import settings
from app.utils.timezone import get_ist_today, get_ist_now
from app.utils.security import get_safe_redirect
from app.utils.flash import flash_redirect
from app.services.storage import get_storage_provider
from app.templates_config import templates, format_emp_code
from app.services.excel_exporter import export_employees_excel, export_employee_sample_template
import secrets
from app.services.email_service import (
    send_admin_password_reset_email,
    send_welcome_credentials_email,
    send_password_reset_email,
)
from app.utils.permissions import (
    ROLE_HIERARCHY,
    can_manage_employee,
    can_assign_role,
    assert_can_manage_employee,
    assert_can_assign_role,
    get_role_rank,
    resolve_assigned_hr,
    validate_reporting_assignment,
    validate_hr_assignment,
    clear_subordinate_assignments,
    can_access_subordinate,
    apply_subordinate_scope_filter,
)


def _parse_optional_int(val: Optional[str]) -> Optional[int]:
    if val is None:
        return None
    s = str(val).strip()
    return int(s) if s.isdigit() else None


def _get_assignment_options(db: Session, target_role: str = "employee", exclude_emp_id: Optional[int] = None):
    mgr_q = (
        db.query(Employee)
        .options(joinedload(Employee.department))
        .filter(Employee.is_active == True, Employee.role.in_(["manager", "hr", "hr_admin", "admin", "super_admin"]))
    )
    if exclude_emp_id is not None:
        mgr_q = mgr_q.filter(Employee.id != exclude_emp_id)
    manager_options = mgr_q.order_by(Employee.name.asc()).all()

    hr_q = (
        db.query(Employee)
        .options(joinedload(Employee.zone))
        .filter(Employee.is_active == True, Employee.role.in_(["hr", "hr_admin"]))
    )
    if exclude_emp_id is not None:
        hr_q = hr_q.filter(Employee.id != exclude_emp_id)
    hr_options = hr_q.order_by(Employee.name.asc()).all()
    return manager_options, hr_options


router = APIRouter(prefix="/employees")

allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])
allow_managers = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])

MAX_AVATAR_FILE_SIZE = 2 * 1024 * 1024  # 2 MB
ALLOWED_AVATAR_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}

def clean_str(val):
    if val is None:
        return ""
    if isinstance(val, float):
        if val.is_integer():
            return str(int(val))
    return str(val).strip()


def resolve_dept_and_desig(
    db: Session,
    department_id: Optional[int] = None,
    designation_id: Optional[int] = None,
    department_str: str = "",
    designation_str: str = ""
):
    dept_id = None
    desig_id = None

    if department_id:
        try:
            d_int = int(department_id)
            if d_int > 0:
                dept_id = d_int
        except (ValueError, TypeError):
            pass

    if not dept_id and department_str and department_str.strip():
        clean_dept = department_str.strip()
        dept = db.query(Department).filter(Department.name == clean_dept).first()
        if not dept:
            dept = Department(name=clean_dept)
            db.add(dept)
            db.flush()
        dept_id = dept.id

    if designation_id:
        try:
            ds_int = int(designation_id)
            if ds_int > 0:
                desig_id = ds_int
        except (ValueError, TypeError):
            pass

    if not desig_id and designation_str and designation_str.strip():
        clean_desig = designation_str.strip()
        desig = db.query(Designation).filter(Designation.title == clean_desig).first()
        if not desig:
            desig = Designation(title=clean_desig, department_id=dept_id)
            db.add(desig)
            db.flush()
        desig_id = desig.id

    return dept_id, desig_id


def deactivate_employee_account(
    db: Session,
    employee: Employee,
    actor: Employee,
    leaving_date: Optional[datetime.date] = None,
) -> None:
    """Safely offboards an employee: revokes sessions, clears subordinate links, and lapses pending requests."""
    from app.models.leave import LeaveApplication, WfhRequest

    employee.is_active = False
    employee.leaving_date = leaving_date or get_ist_today()
    employee.token_version = (employee.token_version or 1) + 1

    clear_subordinate_assignments(db, employee.id)

    db.query(LeaveApplication).filter(
        LeaveApplication.employee_id == employee.id,
        LeaveApplication.status == "pending",
    ).update(
        {"status": "lapsed", "rejection_reason": "Auto-lapsed on employee deactivation"},
        synchronize_session=False,
    )
    db.query(WfhRequest).filter(
        WfhRequest.employee_id == employee.id,
        WfhRequest.status == "pending",
    ).update(
        {"status": "lapsed", "rejection_reason": "Auto-lapsed on employee deactivation"},
        synchronize_session=False,
    )

    db.add(AuditLog(
        actor_id=actor.id,
        actor_email=actor.email,
        action="DEACTIVATE_EMPLOYEE",
        entity="Employee",
        entity_id=employee.id,
        old_value="active",
        new_value=f"inactive (leaving_date={employee.leaving_date})",
    ))


def reactivate_employee_account(db: Session, employee: Employee, actor: Employee) -> None:
    """Restores an archived employee account and clears leaving_date."""
    employee.is_active = True
    employee.leaving_date = None
    db.add(AuditLog(
        actor_id=actor.id,
        actor_email=actor.email,
        action="REACTIVATE_EMPLOYEE",
        entity="Employee",
        entity_id=employee.id,
        old_value="inactive",
        new_value="active",
    ))


@router.get("", response_class=HTMLResponse)
@router.get("/", response_class=HTMLResponse)
async def list_employees(
    request: Request,
    page: Optional[Union[int, str]] = 1,
    page_size: Optional[Union[int, str]] = 25,
    q: Optional[str] = None,
    role: Optional[str] = None,
    zone_id: Optional[Union[int, str]] = None,
    sort: Optional[str] = "name_asc",
    letter: Optional[str] = None,
    status: Optional[str] = "active",
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_managers),
):
    from app.utils.pagination import paginate_query

    try:
        page_num = int(page) if page is not None and str(page).strip().isdigit() else 1
    except (ValueError, TypeError):
        page_num = 1

    try:
        page_sz = int(page_size) if page_size is not None and str(page_size).strip().isdigit() else 25
    except (ValueError, TypeError):
        page_sz = 25

    parsed_zone_id: Optional[int] = None
    if zone_id is not None and str(zone_id).strip() and str(zone_id).strip().isdigit():
        parsed_zone_id = int(str(zone_id).strip())

    base_query = db.query(Employee)

    status_clean = (status or "active").strip().lower()
    if status_clean == "inactive":
        base_query = base_query.filter(Employee.is_active == False)
    elif status_clean != "all":
        status_clean = "active"
        base_query = base_query.filter(Employee.is_active == True)

    if current_user.role in ["manager", "hr", "hr_admin"]:
        base_query = apply_subordinate_scope_filter(base_query, current_user, Employee)

    # Calculate letter counts for active A-Z indicators directly in SQL (no full table load)
    total_scoped_count = base_query.count()
    first_char_expr = func.upper(func.substr(func.trim(Employee.name), 1, 1))
    raw_counts = base_query.with_entities(first_char_expr, func.count(Employee.id)).group_by(first_char_expr).all()
    letter_counts = defaultdict(int)
    for char, cnt in raw_counts:
        if char and 'A' <= char <= 'Z':
            letter_counts[char] += cnt
        elif char:
            letter_counts['#'] += cnt

    query = base_query

    # Search filter (Name, Email, Dept, Designation, Employee ID)
    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        
        id_conditions = []
        last_segment = search_raw.rsplit("-", 1)[-1].strip() if "-" in search_raw else ""
        if last_segment and last_segment.isdigit():
            id_conditions.append(Employee.id == int(last_segment))
        digits_only = "".join(filter(str.isdigit, search_raw))
        is_explicit_id = (
            search_raw.startswith("#") or 
            search_raw.lower().startswith("emp") or 
            search_raw.lower().startswith("pay") or
            (digits_only and len(digits_only) > 1 and digits_only.startswith("0"))
        )

        if digits_only:
            try:
                emp_id_num = int(digits_only)
                id_conditions.append(Employee.id == emp_id_num)
            except ValueError:
                pass

        if not is_explicit_id:
            id_conditions.append(cast(Employee.id, String).ilike(search_term))
            if digits_only and len(digits_only) < 4:
                id_conditions.append(cast(Employee.id, String).ilike(f"%{digits_only.lstrip('0') or '0'}%"))

        query = query.outerjoin(Department, Employee.department_id == Department.id)\
                     .outerjoin(Designation, Employee.designation_id == Designation.id)\
                     .filter(
                         (Employee.name.ilike(search_term)) |
                         (Employee.email.ilike(search_term)) |
                         (Department.name.ilike(search_term)) |
                         (Designation.title.ilike(search_term)) |
                         or_(*id_conditions)
                     )

    # Role filter
    if role and role.strip() and role.strip() != "all":
        r = role.strip().lower()
        query = query.filter(func.lower(Employee.role) == r)

    # Zone filter
    if parsed_zone_id:
        query = query.filter(Employee.zone_id == parsed_zone_id)

    # Alphabetical letter filter
    selected_letter = (letter or "").strip().upper()
    if selected_letter and selected_letter != "ALL":
        if selected_letter == "#":
            # Filter non-alphabet characters
            for alpha_char in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
                query = query.filter(~Employee.name.ilike(f"{alpha_char}%"))
        else:
            query = query.filter(Employee.name.ilike(f"{selected_letter}%"))

    # Sorting options
    sort_mode = (sort or "name_asc").lower().strip()
    if sort_mode == "name_desc":
        query = query.order_by(func.lower(Employee.name).desc())
    elif sort_mode == "dept_asc":
        query = query.outerjoin(Department, Employee.department_id == Department.id).order_by(func.lower(Department.name).asc(), func.lower(Employee.name).asc())
    elif sort_mode == "dept_desc":
        query = query.outerjoin(Department, Employee.department_id == Department.id).order_by(func.lower(Department.name).desc(), func.lower(Employee.name).asc())
    elif sort_mode == "role_asc":
        query = query.order_by(Employee.role.asc(), func.lower(Employee.name).asc())
    elif sort_mode == "id_desc":
        query = query.order_by(Employee.id.desc())
    elif sort_mode == "id_asc":
        query = query.order_by(Employee.id.asc())
    else:  # default: name_asc (A-Z)
        query = query.order_by(func.lower(Employee.name).asc())

    page_data = paginate_query(query, page=page_num, page_size=page_sz)

    zones = db.query(CompanyZone).filter(CompanyZone.is_active == True).order_by(CompanyZone.name.asc()).all()
    departments_count = db.query(func.count(Department.id)).scalar() or 0

    # Compact scoped staff summary counts (Active vs Inactive)
    scope_all_q = db.query(Employee)
    if current_user.role in ["manager", "hr", "hr_admin"]:
        scope_all_q = apply_subordinate_scope_filter(scope_all_q, current_user, Employee)
    active_staff_count = scope_all_q.filter(Employee.is_active == True).count()
    inactive_staff_count = scope_all_q.filter(Employee.is_active == False).count()

    context = {
        "request": request,
        "user": current_user,
        "page_data": page_data,
        "employees": page_data.items,
        "total_employees_count": total_scoped_count,
        "active_staff_count": active_staff_count,
        "inactive_staff_count": inactive_staff_count,
        "departments_count": departments_count,
        "zones_count": len(zones),
        "letter_counts": dict(letter_counts),
        "current_sort": sort_mode,
        "current_letter": selected_letter if selected_letter else "ALL",
        "current_role": (role.strip().lower() if role and role.strip() else "all"),
        "current_zone_id": parsed_zone_id,
        "zones": zones,
        "current_q": q or "",
        "current_status": status_clean,
    }

    if request.headers.get("HX-Request"):
        return templates.TemplateResponse(
            request=request,
            name="employees/partials/_table_rows.html",
            context=context
        )

    return templates.TemplateResponse(
        request=request,
        name="employees/list.html",
        context=context
    )



@router.get("/create", response_class=HTMLResponse)
async def create_employee_form(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    departments = db.query(Department).all()
    designations = db.query(Designation).all()
    zones = db.query(CompanyZone).filter(CompanyZone.is_active == True).order_by(CompanyZone.name.asc()).all()
    manager_options, hr_options = _get_assignment_options(db, "employee")
    return templates.TemplateResponse(
        request=request,
        name="employees/create_or_edit.html",
        context={
            "user": current_user,
            "employee": None,
            "departments": departments,
            "designations": designations,
            "zones": zones,
            "manager_options": manager_options,
            "hr_options": hr_options,
            "today": get_ist_today(),
        },
    )


@router.post("/create")
async def create_employee(
    request: Request,
    background_tasks: BackgroundTasks,
    name: str = Form(...),
    password: str = Form(...),
    role: str = Form(...),
    personal_email: Optional[str] = Form(None),
    company_email: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    zone_id: Optional[int] = Form(None),
    hr_zone_scope: Optional[str] = Form("all"),
    reporting_manager_id: Optional[str] = Form(None),
    assigned_hr_id: Optional[str] = Form(None),
    department_id: Optional[int] = Form(None),
    designation_id: Optional[int] = Form(None),
    joining_date: Optional[str] = Form(None),
    department: str = Form(""),
    designation: str = Form(""),
    base_salary: float = Form(0.0),
    hra: float = Form(0.0),
    custom_allowances: float = Form(0.0),
    pf_deduction: float = Form(0.0),
    tax_deduction: float = Form(0.0),
    phone_number: str = Form(None),
    home_address: str = Form(None),
    city: str = Form(None),
    state: str = Form(None),
    country: str = Form(None),
    gender: str = Form(None),
    qualification: str = Form(None),
    experience: str = Form(None),
    emergency_contact: str = Form(None),
    emergency_contact_name: str = Form(None),
    emergency_contact_relation: str = Form(None),
    aadhar_number: str = Form(None),
    pan_number: str = Form(None),
    uan_number: str = Form(None),
    bank_name: str = Form(None),
    account_number: str = Form(None),
    ifsc_code: str = Form(None),
    is_geofence_exempt: bool = Form(False),
    photo: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    from urllib.parse import quote_plus

    # Hierarchical Privilege Escalation Defense: lower role cannot create/assign equal or higher role
    assert_can_assign_role(current_user, role)

    # Resolve and validate emails
    clean_personal = (personal_email or email or "").strip().lower()
    clean_company = company_email.strip().lower() if company_email and company_email.strip() else None

    if not clean_personal:
        return RedirectResponse(
            url=f"/employees/create?error={quote_plus('Personal email address is required.')}",
            status_code=302
        )

    # Check collision for personal email
    existing_personal = db.query(Employee).filter(
        or_(
            Employee.personal_email == clean_personal,
            Employee.company_email == clean_personal,
            Employee.email == clean_personal,
        )
    ).first()
    if existing_personal:
        return RedirectResponse(
            url=f"/employees/create?error={quote_plus(f'Email «{clean_personal}» is already registered to another account.')}",
            status_code=302
        )

    # Check collision for company email (if provided)
    if clean_company:
        existing_company = db.query(Employee).filter(
            or_(
                Employee.personal_email == clean_company,
                Employee.company_email == clean_company,
                Employee.email == clean_company,
            )
        ).first()
        if existing_company:
            return RedirectResponse(
                url=f"/employees/create?error={quote_plus(f'Company work email «{clean_company}» is already registered.')}",
                status_code=302
            )

    canonical_email = clean_company if clean_company else clean_personal

    pw_err = validate_password_strength(password)
    if pw_err:
        return flash_redirect(url="/employees/create", message=pw_err, category="error")

    hashed_password = get_password_hash(password)
    resolved_dept_id, resolved_desig_id = resolve_dept_and_desig(
        db, department_id, designation_id, department, designation
    )

    parsed_joining_date = get_ist_today()
    if joining_date and joining_date.strip():
        try:
            parsed_joining_date = datetime.datetime.strptime(joining_date.strip(), "%Y-%m-%d").date()
        except ValueError:
            parsed_joining_date = get_ist_today()

    if (role or "").strip().lower() in ("super_admin", "admin"):
        parsed_mgr_id, parsed_hr_id = None, None
    else:
        parsed_mgr_id, mgr_err = validate_reporting_assignment(db, None, _parse_optional_int(reporting_manager_id), role)
        if mgr_err:
            raise HTTPException(status_code=400, detail=mgr_err)
        parsed_hr_id, hr_err = validate_hr_assignment(db, None, _parse_optional_int(assigned_hr_id), role)
        if hr_err:
            raise HTTPException(status_code=400, detail=hr_err)

    # 1. Create Core Employee
    emp = Employee(
        name=name.strip(),
        email=canonical_email,
        personal_email=clean_personal,
        company_email=clean_company,
        zone_id=zone_id,
        hr_zone_scope=hr_zone_scope or "all",
        reporting_manager_id=parsed_mgr_id,
        assigned_hr_id=parsed_hr_id,
        hashed_password=hashed_password,
        role=role,
        department_id=resolved_dept_id,
        designation_id=resolved_desig_id,
        joining_date=parsed_joining_date,
    )
    db.add(emp)
    db.flush()

    # Handle Photo Upload if present
    avatar_url = None
    photo_file_id = None
    if photo and photo.filename:
        ext = photo.filename.split(".")[-1].lower() if "." in photo.filename else ""
        if ext in ALLOWED_AVATAR_EXTENSIONS:
            file_bytes = await photo.read(MAX_AVATAR_FILE_SIZE + 1)
            if 0 < len(file_bytes) <= MAX_AVATAR_FILE_SIZE:
                try:
                    storage = get_storage_provider()
                    avatar_url, photo_file_id = storage.upload_file(
                        file_bytes,
                        filename=photo.filename,
                        content_type=photo.content_type or "image/jpeg",
                        folder="avatars",
                    )
                except Exception as e:
                    print(f"[create_employee Photo Upload Error] {e}")

    # 2. Create Profile
    profile = EmployeeProfile(
        employee_id=emp.id,
        avatar_url=avatar_url,
        photo_file_id=photo_file_id,
        phone_number=phone_number,
        home_address=home_address,
        city=city,
        state=state,
        country=country,
        gender=gender,
        qualification=qualification,
        experience=experience,
        aadhar_number=aadhar_number,
        pan_number=pan_number,
        uan_number=uan_number,
        is_geofence_exempt=is_geofence_exempt,
    )
    db.add(profile)

    # 3. Create Bank Details
    if bank_name or account_number or ifsc_code:
        bank = EmployeeBankAccount(
            employee_id=emp.id,
            bank_name=bank_name,
            account_number=account_number,
            ifsc_code=ifsc_code,
        )
        db.add(bank)

    # 4. Create Emergency Contact
    if emergency_contact or emergency_contact_name or emergency_contact_relation:
        contact = EmployeeEmergencyContact(
            employee_id=emp.id,
            contact_name=emergency_contact_name,
            relationship=emergency_contact_relation,
            phone_number=emergency_contact,
            is_primary=True,
        )
        db.add(contact)

    # 5. Create Salary Structure
    salary = SalaryStructure(
        employee_id=emp.id,
        base_salary=base_salary,
        hra=hra,
        custom_allowances=custom_allowances,
        pf_deduction=pf_deduction,
        tax_deduction=tax_deduction,
    )
    db.add(salary)
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="CREATE_EMPLOYEE",
        entity="Employee",
        entity_id=emp.id,
        new_value=f"{emp.name} ({emp.email}, role={emp.role})",
    ))
    db.commit()

    # Dispatch welcome credentials email
    base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
    login_url = f"{base_url}/login"
    background_tasks.add_task(
        send_welcome_credentials_email,
        to_email=emp.email,
        recipient_name=emp.name,
        password=password,
        login_url=login_url,
        role=emp.role,
    )

    return RedirectResponse(url="/employees", status_code=302)




@router.get("/export-excel")
async def export_employees(
    q: Optional[str] = None,
    dept_id: Optional[Union[int, str]] = None,
    zone_id: Optional[Union[int, str]] = None,
    role: Optional[str] = None,
    status: Optional[str] = "all",
    letter: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Exports workforce roster to a styled Excel spreadsheet matching active filters."""
    query = db.query(Employee)

    parsed_zone_id: Optional[int] = None
    if zone_id is not None and str(zone_id).strip() and str(zone_id).strip().isdigit():
        parsed_zone_id = int(str(zone_id).strip())

    parsed_dept_id: Optional[int] = None
    if dept_id is not None and str(dept_id).strip() and str(dept_id).strip().isdigit():
        parsed_dept_id = int(str(dept_id).strip())

    if current_user.role != "super_admin":
        query = query.filter(Employee.role != "super_admin")

    if current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(query, current_user, Employee)

    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        id_conditions = []
        digits_only = "".join(filter(str.isdigit, search_raw))
        if digits_only:
            try:
                emp_id_num = int(digits_only)
                id_conditions.append(Employee.id == emp_id_num)
            except ValueError:
                pass
        id_conditions.append(cast(Employee.id, String).ilike(search_term))
        query = query.outerjoin(Department, Employee.department_id == Department.id)\
                     .outerjoin(Designation, Employee.designation_id == Designation.id)\
                     .filter(
                         (Employee.name.ilike(search_term)) |
                         (Employee.email.ilike(search_term)) |
                         (Department.name.ilike(search_term)) |
                         (Designation.title.ilike(search_term)) |
                         or_(*id_conditions)
                     )

    if parsed_dept_id and parsed_dept_id > 0:
        query = query.filter(Employee.department_id == parsed_dept_id)

    if parsed_zone_id and parsed_zone_id > 0:
        query = query.filter(Employee.zone_id == parsed_zone_id)

    if role and role.strip() and role.strip().lower() != "all":
        r = role.strip().lower()
        if r in ["hr", "hr_admin"]:
            query = query.filter(Employee.role.in_(["hr", "hr_admin"]))
        else:
            query = query.filter(func.lower(Employee.role) == r)

    if status and status.strip() and status.lower() != "all":
        if status.lower() == "active":
            query = query.filter(Employee.is_active == True)
        elif status.lower() == "inactive":
            query = query.filter(Employee.is_active == False)

    if letter and letter.strip() and letter.upper() != "ALL":
        query = query.filter(Employee.name.ilike(f"{letter.strip()}%"))

    employees = query.order_by(Employee.name.asc()).all()
    company = db.query(Company).first()
    return export_employees_excel(employees, company)


@router.get("/sample-template")
async def download_sample_template(
    current_user: Employee = Depends(allow_hr_admin),
):
    """Downloads sample employee import template spreadsheet."""
    return export_employee_sample_template()


@router.get("/api/search")
async def search_employees_api(
    q: str = "",
    limit: int = 15,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Fast async autocomplete/typeahead search endpoint for employee selectors and modal dropdowns.
    Returns JSON list of active non-super-admin employees with preformatted employee code,
    name, department, and role.
    """
    query = (
        db.query(Employee)
        .options(joinedload(Employee.department))
        .filter(Employee.is_active == True, Employee.role != "super_admin")
    )

    if current_user.role in ["manager", "hr", "hr_admin"]:
        query = apply_subordinate_scope_filter(query, current_user, Employee)

    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        digits_only = "".join(filter(str.isdigit, search_raw))
        id_conditions = []
        if digits_only:
            try:
                emp_id_num = int(digits_only)
                id_conditions.append(Employee.id == emp_id_num)
            except ValueError:
                pass
        id_conditions.append(cast(Employee.id, String).ilike(search_term))
        query = query.outerjoin(Department, Employee.department_id == Department.id).filter(
            (Employee.name.ilike(search_term))
            | (Employee.email.ilike(search_term))
            | (Department.name.ilike(search_term))
            | or_(*id_conditions)
        )

    safe_limit = min(max(1, limit), 50)
    employees = query.order_by(Employee.name.asc()).limit(safe_limit).all()
    company = db.query(Company).first()
    results = []
    for emp in employees:
        dept_name = emp.department.name if emp.department else "General"
        results.append({
            "id": emp.id,
            "name": emp.name,
            "code": format_emp_code(emp, company),
            "department": dept_name,
            "role": (emp.role or "").replace("_", " "),
        })
    return results


@router.get("/{emp_id}/avatar")
async def get_employee_avatar(
    emp_id: int,
    db: Session = Depends(get_db),
):
    """
    Serves employee avatar or redirects to a secure presigned download URL.
    Works seamlessly across all storage backends (Local, AWS S3, Cloudflare R2, Supabase, Google Drive)
    even when private cloud buckets enforce Block All Public Access.
    """
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee or not employee.profile or not employee.profile.avatar_url:
        raise HTTPException(status_code=404, detail="Avatar not found")

    avatar_url = employee.profile.avatar_url

    # 1. Local disk storage
    if avatar_url.startswith("/static/"):
        return RedirectResponse(url=avatar_url)

    # 2. External public avatar (e.g. Google OAuth profile picture)
    if "googleusercontent.com" in avatar_url or "google.com" in avatar_url:
        return RedirectResponse(url=avatar_url)

    # 3. Cloud storage provider (S3 / R2 / Supabase / GDrive)
    storage = get_storage_provider()

    # Try presigned URL first (fast, offloads bandwidth to S3/CDN, valid for 24 hours)
    signed_url = storage.get_signed_download_url(avatar_url, expires_in_seconds=86400)
    if signed_url:
        return RedirectResponse(
            url=signed_url,
            status_code=307,
            headers={"Cache-Control": "public, max-age=3600"}
        )

    # Fallback: stream file bytes directly
    file_bytes = storage.get_file_bytes(avatar_url)
    if not file_bytes:
        base_name = os.path.basename(avatar_url.replace("\\", "/"))
        file_bytes = storage.get_file_bytes(base_name)

    if file_bytes:
        ext = avatar_url.split(".")[-1].split("?")[0].lower() if "." in avatar_url else "jpeg"
        media_type = f"image/{ext}" if ext in ["png", "webp", "gif", "svg+xml"] else "image/jpeg"
        return Response(
            content=file_bytes,
            media_type=media_type,
            headers={"Cache-Control": "public, max-age=86400"}
        )

    # Ultimate fallback: redirect to raw stored URL
    return RedirectResponse(url=avatar_url)


@router.post("/{emp_id}/avatar/remove")
async def remove_employee_avatar(
    emp_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Removes the employee profile photo and deletes it from storage."""
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    from app.utils.permissions import can_access_subordinate
    if current_user.id != emp_id and not can_access_subordinate(current_user, employee):
        raise HTTPException(status_code=403, detail="Permission denied")

    if employee.profile and (employee.profile.avatar_url or employee.profile.photo_file_id):
        storage = get_storage_provider()
        old_id = employee.profile.photo_file_id or employee.profile.avatar_url
        if old_id:
            try:
                storage.delete_file(old_id)
            except Exception:
                pass
        employee.profile.avatar_url = None
        employee.profile.photo_file_id = None
        db.commit()

    referer = request.headers.get("referer") or f"/employees/{emp_id}/view"
    return RedirectResponse(url=referer, status_code=302)


@router.get("/{emp_id}", response_class=HTMLResponse)
@router.get("/{emp_id}/view", response_class=HTMLResponse)
async def view_employee(
    emp_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    if current_user.id != emp_id and not can_access_subordinate(current_user, employee):
        raise HTTPException(status_code=403, detail="Operation not permitted")

    resolved_assigned_hr = resolve_assigned_hr(db, employee)
    can_assign_team = (
        current_user.role in ["super_admin", "admin", "hr", "hr_admin"]
        and employee.role in ["manager", "hr", "hr_admin"]
    )
    assigned_team_members = []
    team_departments = []
    team_zones = []
    if can_assign_team:
        if employee.role == "manager":
            assigned_team_members = (
                db.query(Employee)
                .options(joinedload(Employee.department), joinedload(Employee.zone))
                .filter(Employee.is_active == True, Employee.reporting_manager_id == employee.id)
                .order_by(Employee.name.asc())
                .all()
            )
        else:
            assigned_team_members = (
                db.query(Employee)
                .options(joinedload(Employee.department), joinedload(Employee.zone))
                .filter(Employee.is_active == True, Employee.assigned_hr_id == employee.id)
                .order_by(Employee.name.asc())
                .all()
            )
        team_departments = db.query(Department).order_by(Department.name.asc()).all()
        team_zones = db.query(CompanyZone).filter(CompanyZone.is_active == True).order_by(CompanyZone.name.asc()).all()

    can_view_sensitive = (
        current_user.id == emp_id
        or current_user.role in ["super_admin", "admin", "hr", "hr_admin"]
    )

    # 1. Fetch payslips for this employee (only for self or HR/Admin)
    payslips = []
    if can_view_sensitive:
        payslips = (
            db.query(Payslip)
            .filter(Payslip.employee_id == emp_id)
            .order_by(Payslip.year.desc(), Payslip.month.desc())
            .all()
        )

    # 2. Fetch and group attendance logs for this employee (only for non-super-admin workforce)
    attendance_data = []
    if employee.role != "super_admin":
        raw_logs = (
            db.query(Attendance)
            .filter(Attendance.employee_id == emp_id)
            .order_by(Attendance.date.desc(), Attendance.check_in.desc(), Attendance.id.desc())
            .all()
        )
        grouped = defaultdict(list)
        for log in raw_logs:
            grouped[log.date].append(log)

        today = get_ist_today()
        now_ist = get_ist_now()
        for date, group_logs in grouped.items():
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
                        end = log.check_in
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

            # Latest punch session is at index 0 due to check_in.desc()
            latest_log = group_logs[0]
            latest_dist = latest_log.check_in_distance_m if latest_log.check_in_distance_m is not None else latest_log.check_out_distance_m
            latest_in_range = latest_log.check_in_in_range if latest_log.check_in_in_range is not None else latest_log.check_out_in_range
            is_exempt = bool(employee and employee.profile and employee.profile.is_geofence_exempt)
            loc_name = latest_log.check_in_location_name or latest_log.check_out_location_name

            attendance_data.append({
                "id": latest_log.id,
                "date": date,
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
                "location_name": loc_name,
            })
        
    # 3. Fetch Document & KYC checklist (only for self or HR/Admin)
    if can_view_sensitive:
        from app.routers.documents import get_employee_document_checklist
        doc_data = get_employee_document_checklist(employee, db)
    else:
        doc_data = {"checklist": [], "unmapped_docs": [], "mandatory_verified": 0, "mandatory_total": 0, "compliance_percent": 0}

    # 4. Fetch Leave Entitlements, Quotas & History
    from app.routers.leaves import ensure_employee_leave_balances, auto_lapse_pending_requests
    from app.models.leave import LeaveApplication, WfhRequest
    from app.models.letter import LetterTemplate, LetterDraft
    from app.utils.permissions import can_manage_employee
    auto_lapse_pending_requests(db)
    current_year = get_ist_today().year
    employee_leave_balances = ensure_employee_leave_balances(db, emp_id, current_year)
    employee_leaves = (
        db.query(LeaveApplication)
        .filter(LeaveApplication.employee_id == emp_id)
        .order_by(LeaveApplication.created_at.desc())
        .all()
    )
    employee_wfh = (
        db.query(WfhRequest)
        .filter(WfhRequest.employee_id == emp_id)
        .order_by(WfhRequest.created_at.desc())
        .all()
    )

    can_issue_letters = (
        current_user.role in ["super_admin", "admin", "hr_admin", "hr"]
        and can_manage_employee(current_user, employee)
    )
    letter_templates = []
    letter_drafts = []
    issued_letters = []
    if can_issue_letters:
        letter_templates = (
            db.query(LetterTemplate)
            .filter(LetterTemplate.is_active.is_(True))
            .order_by(LetterTemplate.name.asc())
            .all()
        )
        letter_drafts = (
            db.query(LetterDraft)
            .filter(LetterDraft.employee_id == emp_id, LetterDraft.status == "draft")
            .order_by(LetterDraft.updated_at.desc())
            .all()
        )
        issued_letters = (
            db.query(LetterDraft)
            .filter(LetterDraft.employee_id == emp_id, LetterDraft.status == "issued")
            .order_by(LetterDraft.issued_at.desc())
            .all()
        )

    return templates.TemplateResponse(
        request=request,
        name="employees/view.html",
        context={
            "user": current_user,
            "employee": employee,
            "payslips": payslips,
            "attendance_logs": attendance_data,
            "doc_checklist": doc_data["checklist"],
            "doc_unmapped": doc_data["unmapped_docs"],
            "doc_summary": doc_data,
            "leave_balances": employee_leave_balances,
            "employee_leaves": employee_leaves,
            "employee_wfh": employee_wfh,
            "current_year": current_year,
            "resolved_assigned_hr": resolved_assigned_hr,
            "can_view_sensitive": can_view_sensitive,
            "can_assign_team": can_assign_team,
            "assigned_team_members": assigned_team_members,
            "team_departments": team_departments,
            "team_zones": team_zones,
            "can_issue_letters": can_issue_letters,
            "letter_templates": letter_templates,
            "letter_drafts": letter_drafts,
            "issued_letters": issued_letters,
        },
    )


@router.get("/{emp_id}/assignable-candidates")
async def get_assignable_candidates_json(
    emp_id: int,
    q: Optional[str] = None,
    department_id: Optional[str] = None,
    zone_id: Optional[str] = None,
    unassigned_only: bool = True,
    page: int = 1,
    limit: int = 20,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(RoleChecker(["super_admin", "admin", "hr", "hr_admin"])),
):
    leader = db.query(Employee).filter(Employee.id == emp_id, Employee.is_active == True).first()
    if not leader or leader.role not in ["manager", "hr", "hr_admin"]:
        raise HTTPException(status_code=400, detail="Target user must be an active Manager or HR.")

    page = max(1, page)
    limit = min(50, max(5, limit))

    if leader.role == "manager":
        eligible_roles = [r for r, rk in ROLE_HIERARCHY.items() if rk < get_role_rank(leader.role)]
        query = (
            db.query(Employee)
            .options(
                joinedload(Employee.department),
                joinedload(Employee.zone),
                joinedload(Employee.reporting_manager),
            )
            .filter(
                Employee.is_active == True,
                Employee.id != leader.id,
                Employee.role.in_(eligible_roles),
                or_(Employee.reporting_manager_id.is_(None), Employee.reporting_manager_id != leader.id),
            )
        )
        if unassigned_only:
            query = query.filter(Employee.reporting_manager_id.is_(None))
    else:
        query = (
            db.query(Employee)
            .options(
                joinedload(Employee.department),
                joinedload(Employee.zone),
                joinedload(Employee.assigned_hr),
            )
            .filter(
                Employee.is_active == True,
                Employee.id != leader.id,
                Employee.role.in_(["manager", "employee", "intern"]),
                or_(Employee.assigned_hr_id.is_(None), Employee.assigned_hr_id != leader.id),
            )
        )
        if unassigned_only:
            query = query.filter(Employee.assigned_hr_id.is_(None))

    parsed_dept = _parse_optional_int(department_id)
    if parsed_dept:
        query = query.filter(Employee.department_id == parsed_dept)

    parsed_zone = _parse_optional_int(zone_id)
    if parsed_zone:
        query = query.filter(Employee.zone_id == parsed_zone)

    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        id_conds = []
        last_seg = search_raw.rsplit("-", 1)[-1].strip() if "-" in search_raw else ""
        if last_seg and last_seg.isdigit():
            id_conds.append(Employee.id == int(last_seg))
        digits_only = "".join(filter(str.isdigit, search_raw))
        if digits_only:
            try:
                id_conds.append(Employee.id == int(digits_only))
            except ValueError:
                pass
        query = query.filter(
            (Employee.name.ilike(search_term))
            | (Employee.email.ilike(search_term))
            | (or_(*id_conds) if id_conds else False)
        )

    total = query.count()
    rows = query.order_by(Employee.name.asc()).offset((page - 1) * limit).limit(limit).all()

    items = []
    for emp in rows:
        owner = emp.reporting_manager if leader.role == "manager" else emp.assigned_hr
        items.append({
            "id": emp.id,
            "name": emp.name,
            "code": format_emp_code(emp),
            "role": emp.role.replace("_", " ").title(),
            "department": emp.department.name if emp.department else "",
            "zone": emp.zone.name if emp.zone else "",
            "current_owner_name": owner.name if owner else None,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "has_next": (page * limit) < total,
    }


@router.post("/{emp_id}/assign-team")
async def assign_team_members_to_leader(
    emp_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(RoleChecker(["super_admin", "admin", "hr", "hr_admin"])),
):
    leader = db.query(Employee).filter(Employee.id == emp_id, Employee.is_active == True).first()
    if not leader or leader.role not in ["manager", "hr", "hr_admin"]:
        raise HTTPException(status_code=400, detail="Target user must be an active Manager or HR.")

    form_data = await request.form()
    raw_ids = form_data.getlist("member_ids")
    member_ids = [int(x) for x in raw_ids if str(x).strip().isdigit()]
    if not member_ids:
        return RedirectResponse(url=f"/employees/{emp_id}/view?tab=team#team", status_code=302)

    updated = 0
    for mid in member_ids:
        sub = db.query(Employee).filter(Employee.id == mid, Employee.is_active == True).first()
        if not sub or sub.id == leader.id:
            continue
        if leader.role == "manager":
            valid_mgr, err = validate_reporting_assignment(db, sub.id, leader.id, sub.role)
            if not err and valid_mgr:
                sub.reporting_manager_id = valid_mgr
                updated += 1
        else:
            if get_role_rank(sub.role) < get_role_rank(leader.role):
                sub.assigned_hr_id = leader.id
                updated += 1

    db.add(AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="ASSIGN_TEAM_MEMBERS",
        entity="Employee",
        entity_id=emp_id,
        new_value=f"Assigned {updated} member(s) to {leader.name}",
    ))
    db.commit()
    return RedirectResponse(url=f"/employees/{emp_id}/view#team", status_code=302)


@router.post("/{emp_id}/unassign-member/{member_id}")
async def unassign_team_member_from_leader(
    emp_id: int,
    member_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(RoleChecker(["super_admin", "admin", "hr", "hr_admin"])),
):
    leader = db.query(Employee).filter(Employee.id == emp_id).first()
    sub = db.query(Employee).filter(Employee.id == member_id).first()
    if not leader or not sub:
        raise HTTPException(status_code=404, detail="Employee not found")

    if leader.role == "manager" and sub.reporting_manager_id == leader.id:
        sub.reporting_manager_id = None
    elif leader.role in ["hr", "hr_admin"] and sub.assigned_hr_id == leader.id:
        sub.assigned_hr_id = None

    db.add(AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="UNASSIGN_TEAM_MEMBER",
        entity="Employee",
        entity_id=member_id,
        old_value=f"Unassigned from {leader.name}",
    ))
    db.commit()
    return RedirectResponse(url=f"/employees/{emp_id}/view#team", status_code=302)


@router.post("/{emp_id}/deactivate")
async def deactivate_employee_route(
    emp_id: int,
    leaving_date: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    if current_user.id == emp_id:
        raise HTTPException(status_code=403, detail="You cannot deactivate your own account.")
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_can_manage_employee(current_user, employee, "deactivate")

    parsed_leaving = get_ist_today()
    if leaving_date and leaving_date.strip():
        try:
            parsed_leaving = datetime.date.fromisoformat(leaving_date.strip())
        except ValueError:
            pass

    deactivate_employee_account(db, employee, current_user, leaving_date=parsed_leaving)
    db.commit()
    return RedirectResponse(url=f"/employees/{emp_id}/view", status_code=302)


@router.post("/{emp_id}/reactivate")
async def reactivate_employee_route(
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_can_manage_employee(current_user, employee, "reactivate")

    reactivate_employee_account(db, employee, current_user)
    db.commit()
    return RedirectResponse(url=f"/employees/{emp_id}/view", status_code=302)


@router.get("/{emp_id}/edit", response_class=HTMLResponse)
async def edit_employee_form(
    emp_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    if current_user.id != emp_id:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"]:
            raise HTTPException(status_code=403, detail="Operation not permitted")
        assert_can_manage_employee(current_user, employee, "edit")

        
    departments = db.query(Department).all()
    designations = db.query(Designation).all()
    zones = db.query(CompanyZone).filter(CompanyZone.is_active == True).order_by(CompanyZone.name.asc()).all()
    manager_options, hr_options = _get_assignment_options(db, employee.role, exclude_emp_id=emp_id)
    return templates.TemplateResponse(
        request=request,
        name="employees/create_or_edit.html",
        context={
            "user": current_user,
            "employee": employee,
            "departments": departments,
            "designations": designations,
            "zones": zones,
            "manager_options": manager_options,
            "hr_options": hr_options,
            "today": get_ist_today(),
        },
    )


@router.post("/{emp_id}/edit")
async def edit_employee(
    emp_id: int,
    request: Request,
    name: str = Form(...),
    personal_email: Optional[str] = Form(None),
    company_email: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    zone_id: Optional[int] = Form(None),
    hr_zone_scope: Optional[str] = Form("all"),
    reporting_manager_id: Optional[str] = Form(None),
    assigned_hr_id: Optional[str] = Form(None),
    role: str = Form(None),
    department_id: Optional[int] = Form(None),
    designation_id: Optional[int] = Form(None),
    joining_date: Optional[str] = Form(None),
    department: str = Form(""),
    designation: str = Form(""),
    base_salary: float = Form(0.0),
    hra: float = Form(0.0),
    custom_allowances: float = Form(0.0),
    pf_deduction: float = Form(0.0),
    tax_deduction: float = Form(0.0),
    phone_number: str = Form(None),
    home_address: str = Form(None),
    city: str = Form(None),
    state: str = Form(None),
    country: str = Form(None),
    gender: str = Form(None),
    qualification: str = Form(None),
    experience: str = Form(None),
    emergency_contact: str = Form(None),
    emergency_contact_name: str = Form(None),
    emergency_contact_relation: str = Form(None),
    aadhar_number: str = Form(None),
    pan_number: str = Form(None),
    uan_number: str = Form(None),
    bank_name: str = Form(None),
    account_number: str = Form(None),
    ifsc_code: str = Form(None),
    is_geofence_exempt: bool = Form(False),
    photo: Optional[UploadFile] = File(None),
    remove_photo: Optional[str] = Form("0"),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    from urllib.parse import quote_plus

    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    clean_role = role.strip().lower() if role and role.strip() else None

    # Hierarchical Protection: Self-edit vs Administrative edit
    if current_user.id == emp_id:
        if clean_role and clean_role != employee.role.strip().lower():
            raise HTTPException(status_code=403, detail="Operation not permitted: You cannot change your own role.")
    else:
        if current_user.role not in ["super_admin", "admin", "hr", "hr_admin"]:
            raise HTTPException(status_code=403, detail="Operation not permitted")
        assert_can_manage_employee(current_user, employee, "modify")
        if clean_role and clean_role != employee.role.strip().lower():
            assert_can_assign_role(current_user, clean_role)


    # Resolve emails
    clean_personal = (personal_email or email or employee.personal_email or employee.email or "").strip().lower()
    clean_company = company_email.strip().lower() if company_email and company_email.strip() else None

    # Check for email collisions with other accounts
    if clean_personal:
        existing_personal = db.query(Employee).filter(
            or_(
                Employee.personal_email == clean_personal,
                Employee.company_email == clean_personal,
                Employee.email == clean_personal,
            ),
            Employee.id != emp_id
        ).first()
        if existing_personal:
            return RedirectResponse(
                url=f"/employees/{emp_id}/edit?error={quote_plus(f'Personal email «{clean_personal}» is already in use by another account.')}",
                status_code=302
            )

    if clean_company:
        existing_company = db.query(Employee).filter(
            or_(
                Employee.personal_email == clean_company,
                Employee.company_email == clean_company,
                Employee.email == clean_company,
            ),
            Employee.id != emp_id
        ).first()
        if existing_company:
            return RedirectResponse(
                url=f"/employees/{emp_id}/edit?error={quote_plus(f'Company work email «{clean_company}» is already in use by another account.')}",
                status_code=302
            )

    old_email = employee.email
    canonical_email = clean_company if clean_company else clean_personal
    employee.name = name.strip()
    employee.personal_email = clean_personal
    employee.company_email = clean_company
    employee.email = canonical_email
    
    # Only administrative actors who have hierarchical authority over this target can modify role, department, designation, joining_date, and salary components
    if current_user.id != emp_id and can_manage_employee(current_user, employee):
        old_role = employee.role
        if clean_role and clean_role != employee.role:
            assert_can_assign_role(current_user, clean_role)
            employee.role = clean_role
            if get_role_rank(clean_role) < get_role_rank(old_role):
                clear_subordinate_assignments(db, employee.id)

        if current_user.id != emp_id and current_user.role in ["super_admin", "admin", "hr", "hr_admin"]:
            if (employee.role or "").strip().lower() in ("super_admin", "admin"):
                employee.reporting_manager_id = None
                employee.assigned_hr_id = None
            else:
                parsed_mgr_id, mgr_err = validate_reporting_assignment(
                    db, emp_id, _parse_optional_int(reporting_manager_id), employee.role
                )
                if mgr_err:
                    raise HTTPException(status_code=400, detail=mgr_err)
                parsed_hr_id, hr_err = validate_hr_assignment(
                    db, emp_id, _parse_optional_int(assigned_hr_id), employee.role
                )
                if hr_err:
                    raise HTTPException(status_code=400, detail=hr_err)
                employee.reporting_manager_id = parsed_mgr_id
                employee.assigned_hr_id = parsed_hr_id
            
        resolved_dept_id, resolved_desig_id = resolve_dept_and_desig(
            db, department_id, designation_id, department, designation
        )
        employee.department_id = resolved_dept_id
        employee.designation_id = resolved_desig_id
        employee.zone_id = zone_id

        # HR Zone Scoping permissions
        if current_user.role in ["super_admin", "admin"]:
            employee.hr_zone_scope = hr_zone_scope or "all"
        elif current_user.role in ["hr", "hr_admin"] and hr_zone_scope and employee.role not in ["super_admin", "admin"]:
            employee.hr_zone_scope = hr_zone_scope
        
        # Joining Date update
        if joining_date and joining_date.strip():
            try:
                new_joining_date = datetime.datetime.strptime(joining_date.strip(), "%Y-%m-%d").date()
                old_joining_date = employee.joining_date
                if old_joining_date != new_joining_date:
                    employee.joining_date = new_joining_date
                    audit = AuditLog(
                        actor_id=current_user.id,
                        actor_email=current_user.email,
                        action="JOINING_DATE_CHANGE",
                        entity="Employee",
                        entity_id=emp_id,
                        old_value=str(old_joining_date) if old_joining_date else "None",
                        new_value=str(new_joining_date),
                    )
                    db.add(audit)
            except ValueError:
                pass

        # Salary Structure update
        if not employee.salary_structure:
            employee.salary_structure = SalaryStructure(employee_id=employee.id)
            db.add(employee.salary_structure)
        old_salary = {
            "base": employee.salary_structure.base_salary or 0.0,
            "hra": employee.salary_structure.hra or 0.0,
            "allowances": employee.salary_structure.custom_allowances or 0.0,
            "pf": employee.salary_structure.pf_deduction or 0.0,
            "tax": employee.salary_structure.tax_deduction or 0.0,
        }
        new_salary = {
            "base": base_salary or 0.0,
            "hra": hra or 0.0,
            "allowances": custom_allowances or 0.0,
            "pf": pf_deduction or 0.0,
            "tax": tax_deduction or 0.0,
        }
        employee.salary_structure.base_salary = base_salary
        employee.salary_structure.hra = hra
        employee.salary_structure.custom_allowances = custom_allowances
        employee.salary_structure.pf_deduction = pf_deduction
        employee.salary_structure.tax_deduction = tax_deduction
        sal_old_parts = [f"{k}={old_salary[k]}" for k in old_salary if old_salary[k] != new_salary[k]]
        sal_new_parts = [f"{k}={new_salary[k]}" for k in new_salary if old_salary[k] != new_salary[k]]
        if sal_new_parts:
            db.add(AuditLog(
                actor_id=current_user.id,
                actor_email=current_user.email,
                action="UPDATE_EMPLOYEE_FINANCIALS",
                entity="SalaryStructure",
                entity_id=emp_id,
                old_value=f"{employee.name}: " + ", ".join(sal_old_parts),
                new_value=f"{employee.name}: " + ", ".join(sal_new_parts),
            ))
        
        # Audit if role changed
        if role and old_role != role:
            audit = AuditLog(
                actor_id=current_user.id,
                actor_email=current_user.email,
                action="ROLE_CHANGE",
                entity="Employee",
                entity_id=emp_id,
                old_value=old_role,
                new_value=role,
            )
            db.add(audit)
            
    # Profile Update
    if not employee.profile:
        employee.profile = EmployeeProfile(employee_id=employee.id)
        db.add(employee.profile)
    
    employee.profile.phone_number = phone_number
    employee.profile.home_address = home_address
    employee.profile.city = city
    employee.profile.state = state
    employee.profile.country = country
    employee.profile.gender = gender
    employee.profile.qualification = qualification
    employee.profile.experience = experience
    employee.profile.aadhar_number = aadhar_number
    employee.profile.pan_number = pan_number
    employee.profile.uan_number = uan_number
    
    if current_user.role in ["super_admin", "admin", "hr", "hr_admin"]:
        employee.profile.is_geofence_exempt = is_geofence_exempt

    # Handle Photo Upload or Removal if present
    storage = get_storage_provider()
    if photo and photo.filename:
        ext = photo.filename.split(".")[-1].lower() if "." in photo.filename else ""
        if ext not in ALLOWED_AVATAR_EXTENSIONS:
            return RedirectResponse(
                url=f"/employees/{emp_id}/edit?error=Invalid+image+format.+Allowed+formats:+JPG,+PNG,+WEBP.",
                status_code=302
            )
        file_bytes = await photo.read(MAX_AVATAR_FILE_SIZE + 1)
        if len(file_bytes) > MAX_AVATAR_FILE_SIZE:
            return RedirectResponse(
                url=f"/employees/{emp_id}/edit?error=Avatar+image+exceeds+the+maximum+allowed+size+of+2MB.",
                status_code=302
            )
        if len(file_bytes) > 0:
            try:
                # Delete old avatar from storage if replacing
                if employee.profile:
                    old_id = employee.profile.photo_file_id or employee.profile.avatar_url
                    if old_id:
                        storage.delete_file(old_id)

                avatar_url, photo_file_id = storage.upload_file(
                    file_bytes,
                    filename=photo.filename,
                    content_type=photo.content_type or "image/jpeg",
                    folder="avatars",
                )
                if not employee.profile:
                    employee.profile = EmployeeProfile(employee_id=employee.id)
                    db.add(employee.profile)
                employee.profile.avatar_url = avatar_url
                employee.profile.photo_file_id = photo_file_id
            except Exception as e:
                pass
    elif remove_photo in ("1", "true", "yes", "on"):
        if employee.profile and (employee.profile.avatar_url or employee.profile.photo_file_id):
            try:
                old_id = employee.profile.photo_file_id or employee.profile.avatar_url
                if old_id:
                    storage.delete_file(old_id)
                employee.profile.avatar_url = None
                employee.profile.photo_file_id = None
            except Exception:
                pass

    # Bank Account Update
    if not employee.bank_account:
        employee.bank_account = EmployeeBankAccount(employee_id=employee.id)
        db.add(employee.bank_account)
    def _mask_acct(val):
        s = (val or "").strip()
        return f"****{s[-4:]}" if len(s) >= 4 else ("set" if s else "None")
    old_bank = {
        "bank_name": (employee.bank_account.bank_name or "").strip(),
        "account_number": (employee.bank_account.account_number or "").strip(),
        "ifsc_code": (employee.bank_account.ifsc_code or "").strip(),
    }
    new_bank = {
        "bank_name": (bank_name or "").strip(),
        "account_number": (account_number or "").strip(),
        "ifsc_code": (ifsc_code or "").strip(),
    }
    employee.bank_account.bank_name = bank_name
    employee.bank_account.account_number = account_number
    employee.bank_account.ifsc_code = ifsc_code
    bank_old_parts = []
    bank_new_parts = []
    if old_bank["bank_name"] != new_bank["bank_name"]:
        bank_old_parts.append(f"bank={old_bank['bank_name'] or 'None'}")
        bank_new_parts.append(f"bank={new_bank['bank_name'] or 'None'}")
    if old_bank["account_number"] != new_bank["account_number"]:
        bank_old_parts.append(f"acct={_mask_acct(old_bank['account_number'])}")
        bank_new_parts.append(f"acct={_mask_acct(new_bank['account_number'])}")
    if old_bank["ifsc_code"] != new_bank["ifsc_code"]:
        bank_old_parts.append(f"ifsc={old_bank['ifsc_code'] or 'None'}")
        bank_new_parts.append(f"ifsc={new_bank['ifsc_code'] or 'None'}")
    if bank_new_parts:
        db.add(AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="UPDATE_EMPLOYEE_FINANCIALS",
            entity="EmployeeBankAccount",
            entity_id=emp_id,
            old_value=f"{employee.name}: " + ", ".join(bank_old_parts),
            new_value=f"{employee.name}: " + ", ".join(bank_new_parts),
        ))

    # Emergency Contact Update
    if not employee.emergency_contacts:
        contact = EmployeeEmergencyContact(employee_id=employee.id)
        employee.emergency_contacts.append(contact)
        db.add(contact)
    employee.emergency_contacts[0].contact_name = emergency_contact_name
    employee.emergency_contacts[0].relationship = emergency_contact_relation
    employee.emergency_contacts[0].phone_number = emergency_contact
    db.commit()

    response = RedirectResponse(url=f"/employees/{emp_id}/view", status_code=302)
    if current_user.id == emp_id and canonical_email and canonical_email != old_email:
        access_token_expires = datetime.timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        new_token = create_access_token(
            data={"sub": employee.email, "ver": employee.token_version or 1}, expires_delta=access_token_expires
        )
        response.set_cookie(
            key=settings.COOKIE_NAME,
            value=new_token,
            httponly=True,
            samesite=settings.COOKIE_SAMESITE,
            secure=settings.COOKIE_SECURE,
            path="/",
            max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            expires=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )
    return response



MAX_IMPORT_FILE_SIZE = 2 * 1024 * 1024  # 2 MB


@router.post("/import")
async def import_employees(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin)
):
    if not file.filename or not file.filename.lower().endswith(".xlsx"):
        return RedirectResponse(
            url="/employees?error=Invalid+file+format.+Only+.xlsx+spreadsheets+are+allowed.",
            status_code=302
        )

    contents = await file.read(MAX_IMPORT_FILE_SIZE + 1)
    if len(contents) > MAX_IMPORT_FILE_SIZE:
        return RedirectResponse(
            url="/employees?error=File+exceeds+the+maximum+allowed+size+of+2MB.",
            status_code=302
        )

    try:
        wb = openpyxl.load_workbook(BytesIO(contents), data_only=True)
        sheet = wb.active
    except Exception:
        return RedirectResponse(
            url="/employees?error=Could+not+parse+the+uploaded+Excel+file.+Please+ensure+it+is+a+valid+.xlsx+spreadsheet.",
            status_code=302
        )
    
    imported_count = 0
    skipped_count = 0
    seen_emails_in_batch = set()
    
    rows = list(sheet.iter_rows(values_only=True))

    def _cell(r, idx):
        return clean_str(r[idx]) if idx is not None and idx < len(r) else ""

    if len(rows) > 1:
        # Locate header row (Row 3 in official sample template, Row 1 in plain exports)
        header_idx = 0
        for r_i, candidate in enumerate(rows[:5]):
            joined = " ".join(str(c or "").lower() for c in candidate)
            if "email" in joined and ("name" in joined or "employee" in joined):
                header_idx = r_i
                break

        headers_norm = [str(c or "").strip().lower() for c in rows[header_idx]]
        def _col(*needles):
            for idx, h in enumerate(headers_norm):
                if any(n in h for n in needles):
                    return idx
            return None

        c_name = _col("full name", "name")
        c_email = _col("email")
        c_phone = _col("phone", "mobile")
        c_dept = _col("department")
        c_desig = _col("designation", "title")
        c_role = _col("role")
        c_addr = _col("address")
        c_city = _col("city")
        c_state = _col("state")
        c_country = _col("country")
        c_gender = _col("gender")
        c_qual = _col("qualification")
        c_exp = _col("experience")
        c_em_phone = _col("emergency phone", "emergency contact number")
        c_em_name = _col("emergency name", "emergency contact name")
        c_em_rel = _col("emergency relation", "relationship")
        c_aadhar = _col("aadhar", "aadhaar")
        c_pan = _col("pan")
        c_bank = _col("bank name")
        c_acct = _col("account")
        c_ifsc = _col("ifsc")
        c_uan = _col("uan")

        # Fallback only if header row wasn't recognized and row looks like legacy 19-col format
        is_header_mapped = c_email is not None
        if not is_header_mapped:
            c_name, c_email, c_phone = 1, 2, 3

        for row in rows[header_idx + 1:]:
            email = _cell(row, c_email).strip().lower()
            if not email or "@" not in email:
                continue

            # Check 1: Duplicate inside the uploaded Excel sheet itself
            if email in seen_emails_in_batch:
                skipped_count += 1
                continue
            seen_emails_in_batch.add(email)

            # Check 2: Duplicate in Database across email/personal_email/company_email
            existing = db.query(Employee).filter(
                or_(
                    func.lower(Employee.email) == email,
                    func.lower(Employee.personal_email) == email,
                    func.lower(Employee.company_email) == email,
                )
            ).first()
            if existing:
                skipped_count += 1
                continue

            full_name = _cell(row, c_name)
            name = full_name if full_name else "Employee"
            phone = _cell(row, c_phone)

            # Validate role safely against caller's privilege rank
            raw_role = _cell(row, c_role).strip().lower() or "employee"
            safe_role = raw_role if raw_role in ROLE_HIERARCHY else "employee"
            if not can_assign_role(current_user, safe_role):
                safe_role = "employee"

            resolved_dept_id, resolved_desig_id = resolve_dept_and_desig(
                db, None, None, _cell(row, c_dept) or None, _cell(row, c_desig) or None
            )

            # Secure random temporary password (staff use Welcome Email / Forgot Password / Admin Reset)
            hashed_pw = get_password_hash(secrets.token_urlsafe(16))

            emp = Employee(
                email=email,
                personal_email=email,
                hashed_password=hashed_pw,
                name=name,
                role=safe_role,
                department_id=resolved_dept_id,
                designation_id=resolved_desig_id,
            )
            db.add(emp)
            db.flush()

            profile = EmployeeProfile(
                employee_id=emp.id,
                phone_number=phone or None,
                home_address=_cell(row, c_addr) or None,
                city=_cell(row, c_city) or None,
                state=_cell(row, c_state) or None,
                country=_cell(row, c_country) or "India",
                gender=_cell(row, c_gender) or None,
                qualification=_cell(row, c_qual) or None,
                experience=_cell(row, c_exp) or None,
                aadhar_number=_cell(row, c_aadhar) or None,
                pan_number=_cell(row, c_pan) or None,
                uan_number=_cell(row, c_uan) or None,
            )
            db.add(profile)

            bank_n = _cell(row, c_bank)
            acct_n = _cell(row, c_acct)
            ifsc_c = _cell(row, c_ifsc)
            if bank_n or acct_n or ifsc_c:
                db.add(EmployeeBankAccount(
                    employee_id=emp.id,
                    bank_name=bank_n or None,
                    account_number=acct_n or None,
                    ifsc_code=ifsc_c or None,
                ))

            em_n = _cell(row, c_em_name)
            em_r = _cell(row, c_em_rel)
            em_p = _cell(row, c_em_phone)
            if em_n or em_r or em_p:
                db.add(EmployeeEmergencyContact(
                    employee_id=emp.id,
                    contact_name=em_n or None,
                    relationship=em_r or None,
                    phone_number=em_p or None,
                    is_primary=True,
                ))

            db.add(SalaryStructure(
                employee_id=emp.id,
                base_salary=0.0,
                hra=0.0,
                custom_allowances=0.0,
                pf_deduction=0.0,
                tax_deduction=0.0,
            ))

            imported_count += 1
            
        db.commit()

        # Audit Log entry for the batch import
        audit = AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="BULK_EMPLOYEE_IMPORT",
            entity="Employee",
            entity_id=0,
            old_value="[EXCEL_FILE_UPLOAD]",
            new_value=f"Imported {imported_count} new employees, skipped {skipped_count} duplicates",
        )
        db.add(audit)
        db.commit()
        
    return RedirectResponse(url=f"/employees?imported={imported_count}&skipped={skipped_count}", status_code=302)


@router.post("/{emp_id}/reset-password")
async def admin_reset_password(
    emp_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    reset_mode: str = Form("direct"),
    new_password: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    # Hierarchical Privilege Enforcement: Lower role cannot reset credentials for equal or higher roles
    assert_can_manage_employee(current_user, employee, "reset credentials for")

    base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
    safe_target = get_safe_redirect(request, default=f"/employees/{emp_id}/view")
    separator = "&" if "?" in safe_target else "?"

    # Higher Authority Option A: Send Password Reset Verification Link via Email
    if reset_mode == "email_link" or not new_password:
        token = secrets.token_urlsafe(32)
        expire_minutes = settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
        expiry = datetime.datetime.utcnow() + datetime.timedelta(minutes=expire_minutes)

        employee.reset_token = token
        employee.reset_token_expiry = expiry
        db.commit()

        reset_url = f"{base_url}/reset-password?token={token}"
        background_tasks.add_task(
            send_password_reset_email,
            to_email=employee.email,
            recipient_name=employee.name,
            reset_url=reset_url,
        )

        audit = AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="ADMIN_SENT_PASSWORD_RESET_LINK",
            entity="Employee",
            entity_id=emp_id,
            old_value=None,
            new_value=f"Verification reset link dispatched to {employee.email}",
        )
        db.add(audit)
        db.commit()

        redirect_url = f"{safe_target}{separator}reset_email_sent=1"
        return RedirectResponse(url=redirect_url, status_code=302)

    # Higher Authority Option B: Directly Set New Password & Email Employee
    pw_err = validate_password_strength(new_password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)

    employee.hashed_password = get_password_hash(new_password)
    employee.token_version = (employee.token_version or 1) + 1
    employee.reset_token = None
    employee.reset_token_expiry = None
    
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="ADMIN_PASSWORD_RESET",
        entity="Employee",
        entity_id=emp_id,
        old_value="[REDACTED]",
        new_value="[PASSWORD_RESET_BY_ADMIN]",
    )
    db.add(audit)
    db.commit()

    login_url = f"{base_url}/login"
    background_tasks.add_task(
        send_admin_password_reset_email,
        to_email=employee.email,
        recipient_name=employee.name,
        new_password=new_password,
        login_url=login_url,
    )

    if "reset_success=1" not in safe_target:
        redirect_url = f"{safe_target}{separator}reset_success=1"
    else:
        redirect_url = safe_target
    return RedirectResponse(url=redirect_url, status_code=302)


# =========================================================================
# EXCEL EXPORT & TEMPLATE ENDPOINTS

