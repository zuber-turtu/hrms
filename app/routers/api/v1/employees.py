from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, BackgroundTasks, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import cast, String, or_, func
from typing import List, Optional
from io import BytesIO
import openpyxl
import datetime

from app.database import get_db
from app.templates_config import format_emp_code
from app.models.employee import (
    Employee,
    EmployeeProfile,
    EmployeeBankAccount,
    EmployeeEmergencyContact,
    SalaryStructure,
)
from app.models.department import Department, Designation
from app.models.audit import AuditLog
from app.dependencies import (
    require_auth,
    RoleChecker,
    get_password_hash,
)
from app.utils.password_policy import validate_password_strength
from app.schemas.employee import (
    EmployeeCreate,
    EmployeeUpdate,
    EmployeeOut,
    AdminPasswordReset,
)
from app.routers.employees import resolve_dept_and_desig, deactivate_employee_account, reactivate_employee_account
from app.services.storage import get_storage_provider
from app.config import settings
from app.services.email_service import (
    send_admin_password_reset_email,
    send_welcome_credentials_email,
)
from app.utils.permissions import (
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


router = APIRouter(prefix="/employees", tags=["Employees"])

allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])
allow_managers = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])


def _format_employee_out(emp: Employee, db: Optional[Session] = None, mask_sensitive: bool = False) -> EmployeeOut:
    is_top_admin = (emp.role or "").strip().lower() in ("super_admin", "admin")
    hr_user = None if is_top_admin else (resolve_assigned_hr(db, emp) if db is not None else emp.assigned_hr)
    return EmployeeOut(
        id=emp.id,
        employee_code=format_emp_code(emp),
        name=emp.name,
        email=emp.email,
        personal_email=emp.personal_email,
        company_email=emp.company_email,
        role=emp.role,
        zone_id=emp.zone_id,
        hr_zone_scope=emp.hr_zone_scope,
        reporting_manager_id=None if is_top_admin else emp.reporting_manager_id,
        reporting_manager_name=None if is_top_admin else (emp.reporting_manager.name if emp.reporting_manager else None),
        reporting_manager_role=None if is_top_admin else (emp.reporting_manager.role if emp.reporting_manager else None),
        assigned_hr_id=None if is_top_admin else (hr_user.id if hr_user else emp.assigned_hr_id),
        assigned_hr_name=None if is_top_admin else (hr_user.name if hr_user else None),
        assigned_hr_email=None if is_top_admin else ((hr_user.company_email or hr_user.email) if hr_user else None),
        department_id=emp.department_id,
        designation_id=emp.designation_id,
        department_name=emp.department.name if emp.department else None,
        designation_title=emp.designation.title if emp.designation else None,
        joining_date=emp.joining_date,
        leaving_date=emp.leaving_date,
        is_active=emp.is_active,
        avatar_url=emp.avatar_url,
        phone_number=emp.phone_number,
        gender=emp.gender,
        home_address=emp.home_address,
        city=emp.city,
        state=emp.state,
        country=emp.country,
        qualification=emp.qualification,
        experience=emp.experience,
        aadhar_number=None if mask_sensitive else emp.aadhar_number,
        pan_number=None if mask_sensitive else emp.pan_number,
        uan_number=None if mask_sensitive else emp.uan_number,
        bank_name=None if mask_sensitive else emp.bank_name,
        account_number=None if mask_sensitive else emp.account_number,
        ifsc_code=None if mask_sensitive else emp.ifsc_code,
        emergency_contact_name=emp.emergency_contact_name,
        emergency_contact=emp.emergency_contact,
        emergency_contact_relation=emp.emergency_contact_relation,
        base_salary=0.0 if mask_sensitive else emp.base_salary,
        hra=0.0 if mask_sensitive else emp.hra,
        custom_allowances=0.0 if mask_sensitive else emp.custom_allowances,
        pf_deduction=0.0 if mask_sensitive else emp.pf_deduction,
        tax_deduction=0.0 if mask_sensitive else emp.tax_deduction,
        is_geofence_exempt=emp.is_geofence_exempt,
        profile=None if mask_sensitive else emp.profile,
        salary_structure=None if mask_sensitive else emp.salary_structure,
        bank_account=None if mask_sensitive else emp.bank_account,
    )


@router.get("", response_model=List[EmployeeOut])
@router.get("/", response_model=List[EmployeeOut])
async def api_list_employees(
    q: Optional[str] = None,
    role: Optional[str] = None,
    department_id: Optional[int] = None,
    manageable_only: bool = Query(False),
    status: Optional[str] = Query("active"),
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_managers),
):
    """
    List all employees with optional search, role, and department filters.
    Managers are automatically scoped to their own department.
    """
    eff_offset = (page - 1) * limit if page is not None else offset
    query = db.query(Employee)

    status_clean = (status or "active").strip().lower()
    if status_clean == "inactive":
        query = query.filter(Employee.is_active == False)
    elif status_clean != "all":
        query = query.filter(Employee.is_active == True)

    # Subordinate / Zone Scoping
    if current_user.role in ["manager", "hr", "hr_admin"] and not manageable_only:
        query = apply_subordinate_scope_filter(query, current_user, Employee)
    elif department_id:
        query = query.filter(Employee.department_id == department_id)

    if manageable_only:
        query = query.filter(Employee.id != current_user.id)
        if current_user.role != "super_admin" and not getattr(current_user, "is_super_admin", False):
            query = apply_subordinate_scope_filter(query, current_user, Employee)

    if q and q.strip():
        search_raw = q.strip()
        search_term = f"%{search_raw}%"
        id_conditions = []
        digits_only = "".join(filter(str.isdigit, search_raw))
        is_explicit_id = (
            search_raw.startswith("#") or 
            search_raw.lower().startswith("emp") or 
            search_raw.lower().startswith("pay") or
            (digits_only and len(digits_only) > 1 and digits_only.startswith("0"))
        )

        if digits_only:
            try:
                id_conditions.append(Employee.id == int(digits_only))
            except ValueError:
                pass

        if not is_explicit_id:
            id_conditions.append(cast(Employee.id, String).ilike(search_term))
            if digits_only and len(digits_only) < 4:
                id_conditions.append(cast(Employee.id, String).ilike(f"%{digits_only.lstrip('0') or '0'}%"))

        query = (
            query.outerjoin(Department, Employee.department_id == Department.id)
            .outerjoin(Designation, Employee.designation_id == Designation.id)
            .filter(
                (Employee.name.ilike(search_term))
                | (Employee.email.ilike(search_term))
                | (Department.name.ilike(search_term))
                | (Designation.title.ilike(search_term))
                | or_(*id_conditions)
            )
        )

    if role and role.strip() and role.strip() != "all":
        query = query.filter(Employee.role == role.strip())

    total_count = query.count()
    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Has-Next"] = "true" if (eff_offset + limit) < total_count else "false"

    employees = query.order_by(Employee.id.asc()).offset(eff_offset).limit(limit).all()
    mask = current_user.role == "manager"
    return [_format_employee_out(emp, db=db, mask_sensitive=mask and emp.id != current_user.id) for emp in employees]


@router.post("", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
async def api_create_employee(
    payload: EmployeeCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Onboard a new employee with optional profile details and salary structure (Admin / HR Admin only).
    """
    clean_company = (payload.company_email or "").strip().lower() or None
    clean_personal = (payload.personal_email or "").strip().lower() or None
    clean_email = (payload.email or "").strip().lower() or clean_company or clean_personal
    if not clean_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one email address (company_email, personal_email, or email) is required.",
        )
    target_role = (payload.role or "employee").strip().lower()
    assert_can_assign_role(current_user, target_role)

    existing = db.query(Employee).filter(func.lower(Employee.email) == clean_email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An employee with this email address already exists.",
        )

    dept_id, desig_id = resolve_dept_and_desig(
        db,
        payload.department_id,
        payload.designation_id,
        payload.department_name,
        payload.designation_title,
    )

    pw_err = validate_password_strength(payload.password)
    if pw_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=pw_err)

    new_employee = Employee(
        name=payload.name.strip(),
        email=clean_email,
        hashed_password=get_password_hash(payload.password),
        role=payload.role or "employee",
        department_id=dept_id,
        designation_id=desig_id,
        joining_date=payload.joining_date,
    )
    if payload.zone_id:
        new_employee.zone_id = payload.zone_id
    if payload.hr_zone_scope:
        new_employee.hr_zone_scope = payload.hr_zone_scope
    if (payload.role or "employee").strip().lower() in ("super_admin", "admin"):
        new_employee.reporting_manager_id = None
        new_employee.assigned_hr_id = None
    else:
        if payload.reporting_manager_id:
            valid_mgr_id, mgr_err = validate_reporting_assignment(
                db, None, payload.reporting_manager_id, payload.role or "employee"
            )
            if mgr_err:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=mgr_err)
            new_employee.reporting_manager_id = valid_mgr_id
        if payload.assigned_hr_id:
            valid_hr_id, hr_err = validate_hr_assignment(
                db, None, payload.assigned_hr_id, payload.role or "employee"
            )
            if hr_err:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=hr_err)
            new_employee.assigned_hr_id = valid_hr_id
    if payload.company_email:
        new_employee.company_email = payload.company_email.strip().lower()
    if payload.personal_email:
        new_employee.personal_email = payload.personal_email.strip().lower()
    db.add(new_employee)
    db.flush()

    # Profile Creation (support both nested and flat fields)
    profile_data = payload.profile.dict(exclude_unset=True) if payload.profile else {}
    phone = payload.phone_number or payload.phone
    if phone:
        profile_data["phone_number"] = phone
    if payload.gender:
        profile_data["gender"] = payload.gender
    if payload.home_address:
        profile_data["home_address"] = payload.home_address
    if payload.city:
        profile_data["city"] = payload.city
    if payload.state:
        profile_data["state"] = payload.state
    if payload.country:
        profile_data["country"] = payload.country
    if payload.qualification:
        profile_data["qualification"] = payload.qualification
    if payload.experience:
        profile_data["experience"] = payload.experience
    if payload.aadhar_number:
        profile_data["aadhar_number"] = payload.aadhar_number
    if payload.pan_number:
        profile_data["pan_number"] = payload.pan_number
    if payload.uan_number:
        profile_data["uan_number"] = payload.uan_number
    if payload.avatar_url:
        profile_data["avatar_url"] = payload.avatar_url
    if payload.is_geofence_exempt is not None:
        profile_data["is_geofence_exempt"] = payload.is_geofence_exempt

    profile = EmployeeProfile(employee_id=new_employee.id, **profile_data)
    db.add(profile)

    # Bank Account
    if payload.bank_name or payload.account_number or payload.ifsc_code:
        bank = EmployeeBankAccount(
            employee_id=new_employee.id,
            bank_name=payload.bank_name,
            account_number=payload.account_number,
            ifsc_code=payload.ifsc_code,
        )
        db.add(bank)

    # Emergency Contact
    emer_phone = payload.emergency_contact_phone or getattr(payload, "emergency_contact", None)
    if payload.emergency_contact_name or emer_phone or payload.emergency_contact_relation:
        contact = EmployeeEmergencyContact(
            employee_id=new_employee.id,
            contact_name=payload.emergency_contact_name.strip() if payload.emergency_contact_name else None,
            phone_number=emer_phone.strip() if emer_phone else None,
            relationship=payload.emergency_contact_relation.strip() if payload.emergency_contact_relation else None,
            is_primary=True,
        )
        db.add(contact)

    # Salary Structure Creation
    salary_data = payload.salary.dict(exclude_unset=True) if payload.salary else {}
    if payload.base_salary is not None:
        salary_data["base_salary"] = payload.base_salary
    if payload.hra is not None:
        salary_data["hra"] = payload.hra
    if payload.custom_allowances is not None:
        salary_data["custom_allowances"] = payload.custom_allowances
    if payload.pf_deduction is not None:
        salary_data["pf_deduction"] = payload.pf_deduction
    if payload.tax_deduction is not None:
        salary_data["tax_deduction"] = payload.tax_deduction

    salary = SalaryStructure(employee_id=new_employee.id, **salary_data)
    db.add(salary)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="CREATE_EMPLOYEE",
        entity="Employee",
        entity_id=new_employee.id,
        new_value=f"{new_employee.name} ({new_employee.email}) - {new_employee.role}",
    )
    db.add(audit)
    db.commit()
    db.refresh(new_employee)

    # Dispatch welcome credentials email
    base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
    login_url = f"{base_url}/login"
    background_tasks.add_task(
        send_welcome_credentials_email,
        to_email=new_employee.email,
        recipient_name=new_employee.name,
        password=payload.password,
        login_url=login_url,
        role=new_employee.role,
    )

    return _format_employee_out(new_employee)


@router.get("/{emp_id}", response_model=EmployeeOut)
async def api_get_employee(
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Get detailed employee information including profile and salary structure.
    """
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    if current_user.id != emp_id and not can_access_subordinate(current_user, employee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Access denied"
        )

    mask = current_user.role == "manager" and current_user.id != emp_id
    return _format_employee_out(employee, db=db, mask_sensitive=mask)


@router.put("/{emp_id}", response_model=EmployeeOut)
async def api_update_employee(
    emp_id: int,
    payload: EmployeeUpdate,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Update employee record. Basic contact details can be updated by self or admins.
    Roles, departments, joining date, and salaries can only be updated by Admins / HR Admins.
    """
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    if current_user.id == emp_id:
        if payload.role and payload.role.strip().lower() != employee.role.strip().lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted: You cannot change your own role.",
            )
        if payload.is_active is not None and payload.is_active != employee.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted: You cannot change your own active status.",
            )
    else:
        # Modifying another employee's account
        assert_can_manage_employee(current_user, employee, "modify")
        if payload.role and payload.role.strip().lower() != employee.role.strip().lower():
            assert_can_assign_role(current_user, payload.role.strip().lower())

    if payload.email:
        clean_email = payload.email.strip().lower()
        if clean_email != employee.email:
            existing = (
                db.query(Employee)
                .filter(Employee.email == clean_email, Employee.id != emp_id)
                .first()
            )
            if existing:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Email already registered to another account.",
                )
            employee.email = clean_email

    if payload.name:
        employee.name = payload.name.strip()

    if payload.personal_email is not None:
        employee.personal_email = payload.personal_email.strip().lower() or None
    if payload.company_email is not None:
        employee.company_email = payload.company_email.strip().lower() or None

    # Administrative and hierarchical management updates
    can_manage = current_user.id != emp_id and can_manage_employee(current_user, employee)
    if can_manage:
        if payload.role:
            clean_role = payload.role.strip().lower()
            if clean_role != employee.role:
                assert_can_assign_role(current_user, clean_role)
                old_role = employee.role
                audit = AuditLog(
                    actor_id=current_user.id,
                    actor_email=current_user.email,
                    action="ROLE_CHANGE",
                    entity="Employee",
                    entity_id=emp_id,
                    old_value=old_role,
                    new_value=clean_role,
                )
                db.add(audit)
                employee.role = clean_role
                if get_role_rank(clean_role) < get_role_rank(old_role):
                    clear_subordinate_assignments(db, employee.id)

        if (employee.role or "").strip().lower() in ("super_admin", "admin"):
            employee.reporting_manager_id = None
            employee.assigned_hr_id = None
        else:
            if payload.reporting_manager_id is not None:
                valid_mgr_id, mgr_err = validate_reporting_assignment(
                    db, emp_id, payload.reporting_manager_id or None, employee.role
                )
                if mgr_err:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=mgr_err)
                employee.reporting_manager_id = valid_mgr_id

            if payload.assigned_hr_id is not None:
                valid_hr_id, hr_err = validate_hr_assignment(
                    db, emp_id, payload.assigned_hr_id or None, employee.role
                )
                if hr_err:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=hr_err)
                employee.assigned_hr_id = valid_hr_id

        if payload.zone_id is not None:
            employee.zone_id = payload.zone_id
        if payload.hr_zone_scope is not None:
            employee.hr_zone_scope = payload.hr_zone_scope
        if payload.is_geofence_exempt is not None:
            employee.is_geofence_exempt = payload.is_geofence_exempt

        if payload.joining_date is not None:
            employee.joining_date = payload.joining_date

        if payload.is_active is not None:
            if payload.is_active is False and employee.is_active:
                deactivate_employee_account(db, employee, current_user, leaving_date=payload.leaving_date)
            elif payload.is_active is True and not employee.is_active:
                reactivate_employee_account(db, employee, current_user)
            else:
                employee.is_active = payload.is_active

        dept_id, desig_id = resolve_dept_and_desig(
            db,
            payload.department_id,
            payload.designation_id,
            payload.department_name,
            payload.designation_title,
        )
        if payload.department_id or payload.department_name:
            employee.department_id = dept_id
        if payload.designation_id or payload.designation_title:
            employee.designation_id = desig_id

        # Salary Structure Update
        if not employee.salary_structure:
            employee.salary_structure = SalaryStructure(employee_id=employee.id)
            db.add(employee.salary_structure)

        if payload.salary:
            salary_data = payload.salary.dict(exclude_unset=True)
            for k, v in salary_data.items():
                setattr(employee.salary_structure, k, v)
        if payload.base_salary is not None:
            employee.salary_structure.base_salary = payload.base_salary
        if payload.hra is not None:
            employee.salary_structure.hra = payload.hra
        if payload.custom_allowances is not None:
            employee.salary_structure.custom_allowances = payload.custom_allowances
        if payload.pf_deduction is not None:
            employee.salary_structure.pf_deduction = payload.pf_deduction
        if payload.tax_deduction is not None:
            employee.salary_structure.tax_deduction = payload.tax_deduction

    # Profile Update
    if not employee.profile:
        employee.profile = EmployeeProfile(employee_id=employee.id)
        db.add(employee.profile)

    if payload.profile:
        profile_data = payload.profile.model_dump(exclude_unset=True)
        allowed_self_profile_fields = {
            "phone_number",
            "gender",
            "home_address",
            "city",
            "state",
            "country",
            "qualification",
            "experience",
            "aadhar_number",
            "pan_number",
            "uan_number",
            "avatar_url",
        }
        for k, v in profile_data.items():
            if k in allowed_self_profile_fields:
                setattr(employee.profile, k, v)
            elif k == "is_geofence_exempt" and can_manage and current_user.role in ["super_admin", "admin", "hr", "hr_admin"]:
                employee.profile.is_geofence_exempt = bool(v)

    phone = payload.phone_number or payload.phone
    if phone is not None:
        employee.profile.phone_number = phone
    if payload.gender is not None:
        employee.profile.gender = payload.gender
    if payload.home_address is not None:
        employee.profile.home_address = payload.home_address
    if payload.city is not None:
        employee.profile.city = payload.city
    if payload.state is not None:
        employee.profile.state = payload.state
    if payload.country is not None:
        employee.profile.country = payload.country
    if payload.qualification is not None:
        employee.profile.qualification = payload.qualification
    if payload.experience is not None:
        employee.profile.experience = payload.experience
    if payload.aadhar_number is not None:
        employee.profile.aadhar_number = payload.aadhar_number
    if payload.pan_number is not None:
        employee.profile.pan_number = payload.pan_number
    if payload.uan_number is not None:
        employee.profile.uan_number = payload.uan_number
    if payload.avatar_url is not None:
        employee.profile.avatar_url = payload.avatar_url

    # Bank Account Update
    if payload.bank_name or payload.account_number or payload.ifsc_code:
        if not employee.bank_account:
            employee.bank_account = EmployeeBankAccount(employee_id=employee.id)
            db.add(employee.bank_account)
        if payload.bank_name is not None:
            employee.bank_account.bank_name = payload.bank_name
        if payload.account_number is not None:
            employee.bank_account.account_number = payload.account_number
        if payload.ifsc_code is not None:
            employee.bank_account.ifsc_code = payload.ifsc_code

    # Emergency Contact Update
    emer_phone = payload.emergency_contact_phone or getattr(payload, "emergency_contact", None)
    if (
        payload.emergency_contact_name is not None
        or emer_phone is not None
        or payload.emergency_contact_relation is not None
    ):
        contact = (
            db.query(EmployeeEmergencyContact)
            .filter(EmployeeEmergencyContact.employee_id == employee.id)
            .first()
        )
        if not contact:
            contact = EmployeeEmergencyContact(employee_id=employee.id, is_primary=True)
            db.add(contact)
        if payload.emergency_contact_name is not None:
            contact.contact_name = payload.emergency_contact_name.strip() if payload.emergency_contact_name else None
        if emer_phone is not None:
            contact.phone_number = emer_phone.strip() if emer_phone else None
        if payload.emergency_contact_relation is not None:
            contact.relationship = payload.emergency_contact_relation.strip() if payload.emergency_contact_relation else None

    db.commit()
    db.refresh(employee)
    return _format_employee_out(employee)


@router.post("/{emp_id}/avatar", response_model=EmployeeOut)
async def api_upload_employee_avatar(
    emp_id: int,
    file: Optional[UploadFile] = File(None),
    photo: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Upload employee profile photo / avatar via pluggable storage engine (Local / Google Drive / S3 / R2).
    Accepts multipart upload under either 'file' or 'photo' field name.
    """
    upload = file or photo
    if not upload:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="No file provided. Please attach a file under 'file' or 'photo' field."
        )

    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    is_admin = current_user.role in ["super_admin", "admin", "hr", "hr_admin"] or getattr(current_user, "is_super_admin", False)
    if current_user.id != emp_id:
        if not is_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="Operation not permitted"
            )
        assert_can_manage_employee(current_user, employee, "update avatar for")

    # Format and Size validation
    filename = upload.filename or "avatar.jpg"
    ext = filename.split(".")[-1].lower() if "." in filename else ""
    allowed_exts = {"jpg", "jpeg", "png", "webp"}
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid image format '.{ext}'. Allowed formats: {', '.join(allowed_exts)}"
        )

    file_bytes = await upload.read(2 * 1024 * 1024 + 1)
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file provided"
        )
    if len(file_bytes) > 2 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar image exceeds maximum allowed size of 2 MB"
        )

    storage = get_storage_provider()
    avatar_url, photo_file_id = storage.upload_file(
        file_bytes,
        filename=filename,
        content_type=upload.content_type or "image/jpeg",
        folder="avatars",
    )

    if not employee.profile:
        employee.profile = EmployeeProfile(employee_id=employee.id)
        db.add(employee.profile)

    employee.profile.avatar_url = avatar_url
    employee.profile.photo_file_id = photo_file_id
    db.commit()
    db.refresh(employee)

    return _format_employee_out(employee)


@router.delete("/{emp_id}/avatar", response_model=EmployeeOut)
async def api_remove_employee_avatar(
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Deletes employee profile photo from storage backend and resets profile avatar."""
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Employee #{emp_id} not found."
        )

    from app.utils.permissions import can_access_subordinate
    if current_user.id != emp_id and not can_access_subordinate(current_user, employee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this employee's avatar."
        )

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
        db.refresh(employee)

    return _format_employee_out(employee)


@router.post("/{emp_id}/reset-password")
async def api_admin_reset_password(
    emp_id: int,
    payload: AdminPasswordReset,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """
    Administrative password reset. A lower role cannot reset credentials for equal or higher roles.
    """
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found"
        )

    # Hierarchical Privilege Protection: Lower role cannot reset credentials for equal or higher roles
    assert_can_manage_employee(current_user, employee, "reset credentials for")


    pw_err = validate_password_strength(payload.new_password)
    if pw_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=pw_err,
        )

    employee.hashed_password = get_password_hash(payload.new_password)
    employee.token_version = (employee.token_version or 1) + 1
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="ADMIN_PASSWORD_RESET",
        entity="Employee",
        entity_id=emp_id,
        old_value="[PROTECTED]",
        new_value="[PROTECTED]",
    )
    db.add(audit)
    db.commit()

    # Dispatch SMTP notification to employee
    base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
    login_url = f"{base_url}/login"
    background_tasks.add_task(
        send_admin_password_reset_email,
        to_email=employee.email,
        recipient_name=employee.name,
        new_password=payload.new_password,
        login_url=login_url,
    )

    return {"message": f"Password for {employee.name} reset successfully."}
