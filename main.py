from contextlib import asynccontextmanager
import os
import datetime
from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse
from jose import jwt

from app.database import engine, Base, SessionLocal
from app.models import (
    Company,
    CompanyZone,
    Employee,
    Department,
    Designation,
    EmployeeProfile,
    EmployeeBankAccount,
    EmployeeEmergencyContact,
    SalaryStructure,
    Attendance,
    Payslip,
    AuditLog,
    DocumentType,
    EmployeeDocument,
    LeaveType,
    LeaveBalance,
    LeaveApplication,
    WfhRequest,
    Notification,
    DevicePushToken,
    LetterTemplate,
    LetterDraft,
)
from fastapi.middleware.cors import CORSMiddleware
from app.dependencies import get_password_hash, extract_token_from_request
from app.config import settings
from app.routers import auth, dashboard, company, employees, attendance, payroll, audit, departments, documents, leaves, notifications, letters
from app.routers.api.v1 import api_v1_router


def ensure_schema_columns(db_engine):
    """Auto-migrate schema columns that were added after initial table creation across PostgreSQL & SQLite."""
    from sqlalchemy import inspect, text
    try:
        inspector = inspect(db_engine)
        tables = inspector.get_table_names()

        # Table-to-Columns Explicit Schema Migration Map
        schema_definitions = {
            "attendance": {
                "is_overridden": "BOOLEAN DEFAULT FALSE",
                "override_reason": "VARCHAR(500)",
                "check_in_lat": "FLOAT",
                "check_in_lon": "FLOAT",
                "check_in_distance_m": "FLOAT",
                "check_in_in_range": "BOOLEAN DEFAULT FALSE",
                "check_out_lat": "FLOAT",
                "check_out_lon": "FLOAT",
                "check_out_distance_m": "FLOAT",
                "check_out_in_range": "BOOLEAN DEFAULT FALSE",
                "work_mode": "VARCHAR(50) DEFAULT 'office'",
                "wfh_request_id": "INTEGER",
                "expected_hours": "FLOAT",
                "expected_half_day_hours": "FLOAT",
            },
            "company": {
                "tagline": "VARCHAR(255)",
                "currency_code": "VARCHAR(10) DEFAULT 'INR'",
                "support_email": "VARCHAR(255)",
                "website": "VARCHAR(255)",
                "working_days_per_month": "INTEGER DEFAULT 22",
                "week_off_days": "VARCHAR(50) DEFAULT '5,6'",
                "standard_hours_per_day": "FLOAT DEFAULT 8.0",
                "half_day_threshold_hours": "FLOAT DEFAULT 4.5",
                "lunch_break_hours": "FLOAT DEFAULT 1.0",
                "lunch_start_time": "VARCHAR(20) DEFAULT '13:00'",
                "lunch_end_time": "VARCHAR(20) DEFAULT '14:00'",
                "cin": "VARCHAR(100)",
                "gstin": "VARCHAR(100)",
                "pan": "VARCHAR(100)",
                "logo_url": "VARCHAR(500)",
                "logo_file_id": "VARCHAR(255)",
                "signature_url": "VARCHAR(500)",
                "signature_file_id": "VARCHAR(255)",
                "office_latitude": "FLOAT",
                "office_longitude": "FLOAT",
                "geofence_radius_meters": "INTEGER DEFAULT 200",
                "geofence_enabled": "BOOLEAN DEFAULT TRUE",
                "geofence_strict_mode": "BOOLEAN DEFAULT TRUE",
                "role_permissions": "TEXT",
                "employee_id_prefix": "VARCHAR(50)",
            },
            "employee_profiles": {
                "avatar_url": "VARCHAR(500)",
                "photo_file_id": "VARCHAR(255)",
                "uan_number": "VARCHAR(100)",
                "phone_number": "VARCHAR(50)",
                "home_address": "VARCHAR(500)",
                "city": "VARCHAR(100)",
                "state": "VARCHAR(100)",
                "country": "VARCHAR(100)",
                "gender": "VARCHAR(50)",
                "qualification": "VARCHAR(200)",
                "experience": "VARCHAR(200)",
                "aadhar_number": "VARCHAR(100)",
                "pan_number": "VARCHAR(100)",
                "is_geofence_exempt": "BOOLEAN DEFAULT FALSE",
            },
            "employees": {
                "department_id": "INTEGER",
                "designation_id": "INTEGER",
                "zone_id": "INTEGER",
                "hr_zone_scope": "VARCHAR(50) DEFAULT 'all'",
                "personal_email": "VARCHAR(255)",
                "company_email": "VARCHAR(255)",
                "reset_token": "VARCHAR(255)",
                "reset_token_expiry": "TIMESTAMP",
                "is_active": "BOOLEAN DEFAULT TRUE",
                "token_version": "INTEGER DEFAULT 1",
                "role": "VARCHAR(50) DEFAULT 'employee'",
                "joining_date": "DATE",
            },
            "payslips": {
                "generated_on": "DATE",
                "payable_days": "INTEGER DEFAULT 22",
                "days_worked": "FLOAT DEFAULT 0.0",
                "basic": "FLOAT DEFAULT 0.0",
                "hra": "FLOAT DEFAULT 0.0",
                "allowances": "FLOAT DEFAULT 0.0",
                "bonus": "FLOAT DEFAULT 0.0",
                "pf": "FLOAT DEFAULT 0.0",
                "tax": "FLOAT DEFAULT 0.0",
                "other_deductions": "FLOAT DEFAULT 0.0",
                "net_salary": "FLOAT DEFAULT 0.0",
                "status": "VARCHAR(50) DEFAULT 'draft'",
                "bank_name": "VARCHAR(255)",
                "account_number": "VARCHAR(255)",
                "ifsc_code": "VARCHAR(100)",
            },
            "document_types": {
                "category": "VARCHAR(100) DEFAULT 'KYC'",
                "is_mandatory": "BOOLEAN DEFAULT FALSE",
                "who_uploads": "VARCHAR(50) DEFAULT 'employee'",
                "allowed_extensions": "VARCHAR(200) DEFAULT 'pdf,jpg,jpeg,png,webp,docx'",
                "max_file_size_mb": "INTEGER DEFAULT 1",
                "max_file_size_kb": "INTEGER DEFAULT 1024",
                "department_id": "INTEGER",
                "is_active": "BOOLEAN DEFAULT TRUE",
                "display_order": "INTEGER DEFAULT 0",
                "created_at": "TIMESTAMP",
            },
            "employee_documents": {
                "document_type_id": "INTEGER",
                "custom_title": "VARCHAR(200)",
                "file_name": "VARCHAR(500)",
                "file_url": "VARCHAR(1000)",
                "file_size": "INTEGER DEFAULT 0",
                "mime_type": "VARCHAR(100) DEFAULT 'application/pdf'",
                "status": "VARCHAR(50) DEFAULT 'pending'",
                "verified_by_id": "INTEGER",
                "verified_at": "TIMESTAMP",
                "rejection_reason": "TEXT",
                "uploaded_at": "TIMESTAMP",
            },
            "leave_types": {
                "applicable_gender": "VARCHAR(20) DEFAULT 'all'",
            },
        }

        # 1. First run explicit mappings
        with db_engine.begin() as conn:
            for table_name, cols_dict in schema_definitions.items():
                if table_name in tables:
                    existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
                    for col_name, col_type in cols_dict.items():
                        if col_name not in existing_cols:
                            try:
                                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))
                                print(f"[Schema Migration] Added column {col_name} to {table_name}")
                            except Exception as col_err:
                                print(f"[Schema Migration Col Warning] {table_name}.{col_name}: {col_err}")

        # 2. Automatically sync any model columns declared in Base.metadata
        from app.database import Base
        with db_engine.begin() as conn:
            for table_name, table in Base.metadata.tables.items():
                if table_name in tables:
                    existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
                    for col in table.columns:
                        if col.name not in existing_cols:
                            try:
                                col_type_str = col.type.compile(db_engine.dialect)
                                default_str = ""
                                if str(col.type).upper().startswith("BOOL"):
                                    default_str = " DEFAULT FALSE"
                                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col.name} {col_type_str}{default_str}"))
                                print(f"[Dynamic Schema Migration] Added {table_name}.{col.name} ({col_type_str})")
                            except Exception as col_err:
                                print(f"[Dynamic Schema Migration Warning] {table_name}.{col.name}: {col_err}")

        # 3. One-time idempotent backfill for attendance shift-hour snapshots (never overwrites existing values)
        if "attendance" in tables and "company" in tables:
            try:
                from app.config import settings as app_settings
                with db_engine.begin() as conn:
                    comp_row = conn.execute(
                        text("SELECT standard_hours_per_day, half_day_threshold_hours FROM company LIMIT 1")
                    ).first()
                    std_h = (
                        float(comp_row[0])
                        if comp_row and comp_row[0]
                        else float(app_settings.COMPANY_STANDARD_HOURS_PER_DAY or 8.0)
                    )
                    half_h = (
                        float(comp_row[1])
                        if comp_row and comp_row[1]
                        else float(app_settings.COMPANY_HALF_DAY_HOURS or (std_h / 2.0))
                    )
                    res_std = conn.execute(
                        text("UPDATE attendance SET expected_hours = :std_h WHERE expected_hours IS NULL"),
                        {"std_h": std_h},
                    )
                    res_half = conn.execute(
                        text("UPDATE attendance SET expected_half_day_hours = :half_h WHERE expected_half_day_hours IS NULL"),
                        {"half_h": half_h},
                    )
                    if (res_std.rowcount or 0) > 0 or (res_half.rowcount or 0) > 0:
                        print(
                            f"[Schema Backfill] Backfilled attendance snapshots "
                            f"(expected_hours={std_h} on {res_std.rowcount} rows, "
                            f"expected_half_day_hours={half_h} on {res_half.rowcount} rows)"
                        )
            except Exception as bf_err:
                print(f"[Schema Backfill Warning] attendance expected hours: {bf_err}")

        # 4. Ensure unique payslip per (employee_id, month, year) on existing databases
        if "payslips" in tables:
            try:
                existing_indexes = {idx.get("name") for idx in inspector.get_indexes("payslips")}
                existing_uqs = {uq.get("name") for uq in inspector.get_unique_constraints("payslips")}
                if "uq_payslip_emp_month_year" not in existing_indexes and "uq_payslip_emp_month_year" not in existing_uqs:
                    with db_engine.begin() as conn:
                        dup_row = conn.execute(
                            text(
                                "SELECT employee_id, month, year, COUNT(*) AS cnt "
                                "FROM payslips GROUP BY employee_id, month, year "
                                "HAVING COUNT(*) > 1 LIMIT 1"
                            )
                        ).first()
                        if dup_row:
                            print(
                                f"[Schema Constraint Warning] Duplicate payslips detected "
                                f"(employee_id={dup_row[0]}, {dup_row[1]}/{dup_row[2]}, count={dup_row[3]}). "
                                "Clean duplicates to enable uq_payslip_emp_month_year."
                            )
                        else:
                            conn.execute(
                                text(
                                    "CREATE UNIQUE INDEX uq_payslip_emp_month_year "
                                    "ON payslips (employee_id, month, year)"
                                )
                            )
                            print("[Schema Migration] Created unique index uq_payslip_emp_month_year on payslips")
            except Exception as uq_err:
                print(f"[Schema Constraint Warning] uq_payslip_emp_month_year: {uq_err}")

    except Exception as e:
        print(f"[Schema Migration Warning] {e}")


# Run initial column checks on module load
ensure_schema_columns(engine)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: create tables and seed default super admin."""
    Base.metadata.create_all(bind=engine)
    ensure_schema_columns(engine)
    db = SessionLocal()
    try:
        from sqlalchemy import func
        default_super_email = os.getenv("DEFAULT_SUPER_ADMIN_EMAIL", "admin@hrms.local").strip().lower()
        default_super_password = os.getenv("DEFAULT_SUPER_ADMIN_PASSWORD", "Admin@123")
        default_super_name = os.getenv("DEFAULT_SUPER_ADMIN_NAME", "Super Admin").strip()

        # 1. Check if any super admin exists in the system
        existing_super = db.query(Employee).filter(Employee.role == "super_admin").first()

        if not existing_super:
            # Check if an existing admin or account with default_super_email exists to elevate
            target_admin = db.query(Employee).filter(
                (func.lower(Employee.email) == default_super_email) | (Employee.role == "admin")
            ).order_by(Employee.id.asc()).first()

            if target_admin:
                target_admin.role = "super_admin"
                if target_admin.name in ("Admin", "admin"):
                    target_admin.name = default_super_name
                db.commit()
                print(f"[Lifespan] Elevated account '{target_admin.email}' to role 'super_admin'.")
            else:
                dept = db.query(Department).filter(Department.name == "Management").first()
                if not dept:
                    dept = Department(name="Management", code="MGMT")
                    db.add(dept)
                    db.flush()
                desig = db.query(Designation).filter(Designation.title == "System Administrator").first()
                if not desig:
                    desig = Designation(title="System Administrator", department_id=dept.id)
                    db.add(desig)
                    db.flush()
                super_admin = Employee(
                    name=default_super_name,
                    email=default_super_email,
                    hashed_password=get_password_hash(default_super_password),
                    role="super_admin",
                    department_id=dept.id,
                    designation_id=desig.id,
                )
                db.add(super_admin)
                db.flush()
                admin_profile = EmployeeProfile(employee_id=super_admin.id)
                admin_salary = SalaryStructure(employee_id=super_admin.id, base_salary=100000.0)
                db.add(admin_profile)
                db.add(admin_salary)
                db.commit()
                print(f"[Lifespan] Seeded default super admin: {default_super_email} / {default_super_password}")
        else:
            # If a specific super admin email is explicitly set in env, ensure it has super_admin role
            if "DEFAULT_SUPER_ADMIN_EMAIL" in os.environ:
                configured_admin = db.query(Employee).filter(func.lower(Employee.email) == default_super_email).first()
                if configured_admin and configured_admin.role != "super_admin":
                    configured_admin.role = "super_admin"
                    db.commit()
                    print(f"[Lifespan] Configured user '{configured_admin.email}' ensured as 'super_admin'.")

        # Seed standard dynamic document types if empty
        if db.query(DocumentType).count() == 0:
            defaults = [
                DocumentType(
                    title="Aadhaar Card",
                    code="aadhaar_card",
                    description="Upload clear scan of Aadhaar Card front and back in a single PDF or image.",
                    category="KYC",
                    is_mandatory=True,
                    who_uploads="employee",
                    allowed_extensions="pdf,jpg,jpeg,png,webp",
                    display_order=1,
                ),
                DocumentType(
                    title="PAN Card",
                    code="pan_card",
                    description="Mandatory for TDS and payroll taxation processing.",
                    category="KYC",
                    is_mandatory=True,
                    who_uploads="employee",
                    allowed_extensions="pdf,jpg,jpeg,png,webp",
                    display_order=2,
                ),
                DocumentType(
                    title="Highest Degree Certificate",
                    code="highest_degree",
                    description="Graduation / Post-Graduation degree certificate or consolidated marksheets.",
                    category="Education",
                    is_mandatory=True,
                    who_uploads="employee",
                    allowed_extensions="pdf,jpg,jpeg,png,webp",
                    display_order=3,
                ),
                DocumentType(
                    title="Resume / Curriculum Vitae (CV)",
                    code="resume_cv",
                    description="Updated professional resume or CV.",
                    category="Experience",
                    is_mandatory=True,
                    who_uploads="employee",
                    allowed_extensions="pdf,docx,doc",
                    display_order=4,
                ),
                DocumentType(
                    title="Previous Relieving Letter",
                    code="previous_relieving_letter",
                    description="Relieving letter or service certificate from your previous employer (if applicable).",
                    category="Experience",
                    is_mandatory=False,
                    who_uploads="employee",
                    allowed_extensions="pdf,jpg,jpeg,png,webp",
                    display_order=5,
                ),
                DocumentType(
                    title="Signed Offer Letter & NDA",
                    code="signed_offer_letter",
                    description="Official company signed appointment letter and non-disclosure agreement.",
                    category="Company Letters",
                    is_mandatory=True,
                    who_uploads="admin_only",
                    allowed_extensions="pdf,docx,doc",
                    display_order=6,
                ),
            ]
            db.add_all(defaults)
            db.commit()
            print("Seeded 6 default dynamic Document Types.")

        # Seed standard dynamic Leave Types if empty
        if db.query(LeaveType).count() == 0:
            leave_defaults = [
                LeaveType(
                    name="Casual Leave",
                    code="CL",
                    description="Standard paid casual leave for personal or unforeseen commitments.",
                    default_days_per_year=12.0,
                    is_paid=True,
                    color_code="#008080",
                    applicable_gender="all",
                    is_active=True,
                ),
                LeaveType(
                    name="Sick / Medical Leave",
                    code="SL",
                    description="Paid medical leave for illness, medical appointments, or recovery.",
                    default_days_per_year=12.0,
                    is_paid=True,
                    color_code="#E53E3E",
                    applicable_gender="all",
                    is_active=True,
                ),
                LeaveType(
                    name="Earned / Privilege Leave",
                    code="EL",
                    description="Annual accrued paid leave for planned vacations and personal time off.",
                    default_days_per_year=15.0,
                    is_paid=True,
                    color_code="#3B82F6",
                    applicable_gender="all",
                    is_active=True,
                ),
                LeaveType(
                    name="Compensatory Off",
                    code="COMP_OFF",
                    description="Compensatory leave credited for working on non-working days or holidays.",
                    default_days_per_year=0.0,
                    is_paid=True,
                    color_code="#8B5CF6",
                    applicable_gender="all",
                    is_active=True,
                ),
                LeaveType(
                    name="Maternity Leave",
                    code="ML",
                    description="Statutory paid maternity leave for eligible female employees (up to 26 weeks).",
                    default_days_per_year=182.0,
                    is_paid=True,
                    color_code="#EC4899",
                    applicable_gender="female",
                    is_active=True,
                ),
                LeaveType(
                    name="Paternity Leave",
                    code="PL_PAT",
                    description="Paid paternity leave for new fathers upon birth or adoption.",
                    default_days_per_year=15.0,
                    is_paid=True,
                    color_code="#10B981",
                    applicable_gender="male",
                    is_active=True,
                ),
                LeaveType(
                    name="Leave Without Pay (LWP)",
                    code="LWP",
                    description="Unpaid time off taken when all paid quotas are exhausted or for extended leave.",
                    default_days_per_year=0.0,
                    is_paid=False,
                    color_code="#6B7280",
                    applicable_gender="all",
                    is_active=True,
                ),
            ]
            db.add_all(leave_defaults)
            db.commit()
            print("Seeded 7 default Leave Types (CL, SL, EL, COMP_OFF, ML, PL_PAT, LWP).")
        else:
            # Backfill any existing LeaveTypes missing applicable_gender
            for lt in db.query(LeaveType).all():
                if not lt.applicable_gender:
                    if lt.code == "ML":
                        lt.applicable_gender = "female"
                    elif lt.code == "PL_PAT":
                        lt.applicable_gender = "male"
                    else:
                        lt.applicable_gender = "all"
            db.commit()
    finally:
        db.close()
    yield  # app runs


app = FastAPI(
    title="company HRMS API & Portal",
    description="Full-featured enterprise HRMS backend with REST API v1 and interactive web portal.",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# Enable CORS for configured web/SPA origins (never combine wildcard '*' with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "X-Total-Count",
        "X-Total-Pages",
        "X-Current-Page",
        "X-Has-Next",
        "X-All-Count",
        "X-Draft-Count",
        "X-Finalized-Count",
        "X-Paid-Count",
        "X-Unread-Count",
    ],
)

from app.utils.timezone import get_ist_today, get_ist_now

@app.middleware("http")
async def add_attendance_state_middleware(request: Request, call_next):
    request.state.is_checked_in = False
    request.state.active_check_in = None
    request.state.active_check_in_iso = ""
    request.state.last_check_out = None
    request.state.accumulated_seconds = 0
    request.state.accumulated_time_str = "00:00:00"
    
    token = extract_token_from_request(request)
    if token:
        db = SessionLocal()
        try:
            payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
            email = payload.get("sub")
            if email:
                user = db.query(Employee).filter(Employee.email == email).first()
                if user and user.role != "admin":
                    today = get_ist_today()
                    # Query all logs today in Indian Standard Time
                    today_logs = db.query(Attendance).filter(
                        Attendance.employee_id == user.id,
                        Attendance.date == today
                    ).order_by(Attendance.check_in.asc()).all()
                    
                    accumulated = 0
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
                    
                    if active_checkin:
                        request.state.is_checked_in = True
                        request.state.active_check_in = active_checkin
                        request.state.active_check_in_iso = f"{active_checkin.strftime('%Y-%m-%dT%H:%M:%S')}+05:30"
                        request.state.accumulated_seconds = int(accumulated)
                    else:
                        request.state.is_checked_in = False
                        request.state.last_check_out = last_out
                        request.state.accumulated_seconds = int(accumulated)
                        hrs = int(accumulated // 3600)
                        mins = int((accumulated % 3600) // 60)
                        secs = int(accumulated % 60)
                        request.state.accumulated_time_str = f"{hrs:02d}:{mins:02d}:{secs:02d}"
        except Exception:
            pass
        finally:
            db.close()

    response = await call_next(request)
    return response

@app.middleware("http")
async def add_security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(self), microphone=(), camera=()"
    response.headers["X-XSS-Protection"] = "1; mode=block"

    # Prevent browser back-button / bfcache from serving stale HTMX partials or expired-session HTML
    if not request.url.path.startswith("/static") and not request.url.path.startswith("/api/"):
        existing_vary = response.headers.get("Vary", "")
        if "HX-Request" not in existing_vary:
            response.headers["Vary"] = f"{existing_vary}, HX-Request".strip(", ")
        if "text/html" in response.headers.get("content-type", ""):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"

    # Auto-cleanup one-time flash message cookie
    from app.utils.flash import COOKIE_NAME
    if COOKIE_NAME in request.cookies:
        response.delete_cookie(key=COOKIE_NAME, path="/")

    return response

from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.responses import JSONResponse, RedirectResponse, Response
from app.utils.security import get_safe_redirect, append_query_param

# Mount static files
app.mount("/static", StaticFiles(directory="static"), name="static")

# Browser Probe Endpoints (Chrome DevTools, favicon)
@app.get("/favicon.ico", include_in_schema=False)
@app.get("/.well-known/{rest_of_path:path}", include_in_schema=False)
async def browser_probe_handler():
    return Response(status_code=204)

# Global Exception Handlers to Prevent Raw JSON Errors on Web Forms
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    accept = request.headers.get("accept", "")
    path = request.url.path
    is_api = (
        "application/json" in accept
        or path.startswith("/api")
        or "/api/" in path
        or path.startswith("/.well-known")
        or path.startswith("/static")
        or path == "/favicon.ico"
        or path.endswith((".json", ".ico", ".png", ".jpg", ".jpeg", ".svg", ".css", ".js", ".map", ".txt", ".xml"))
    )

    if is_api:
        return JSONResponse(
            status_code=422,
            content={"detail": exc.errors()},
        )

    # Extract friendly missing/invalid field names
    missing_fields = []
    other_errors = []
    for err in exc.errors():
        loc = err.get("loc", [])
        field = str(loc[-1]) if loc else "field"
        clean_field = field.replace("_", " ").title()
        err_type = err.get("type", "")
        if "missing" in err_type or "required" in err.get("msg", "").lower():
            missing_fields.append(clean_field)
        else:
            other_errors.append(f"{clean_field}: {err.get('msg', 'invalid value')}")

    parts = []
    if missing_fields:
        parts.append(f"Required fields missing: {', '.join(missing_fields)}")
    if other_errors:
        parts.append("; ".join(other_errors))

    error_message = ". ".join(parts) if parts else "Please provide all required form inputs."

    safe_target = get_safe_redirect(request, default="/dashboard")
    redirect_url = append_query_param(safe_target, "error", error_message)
    return RedirectResponse(url=redirect_url, status_code=303)


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    accept = request.headers.get("accept", "")
    path = request.url.path
    is_api = (
        "application/json" in accept
        or path.startswith("/api")
        or "/api/" in path
        or path.startswith("/.well-known")
        or path.startswith("/static")
        or path == "/favicon.ico"
        or path.endswith((".json", ".ico", ".png", ".jpg", ".jpeg", ".svg", ".css", ".js", ".map", ".txt", ".xml"))
    )

    if is_api or exc.status_code == 404 and (path.startswith("/.well-known") or path == "/favicon.ico"):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
        )

    if exc.status_code == 401:
        if request.headers.get("HX-Request"):
            return Response(status_code=200, headers={"HX-Redirect": "/login"})
        return RedirectResponse(url="/login", status_code=303)

    if exc.status_code == 403:
        safe_target = get_safe_redirect(request, default="/dashboard")
        redirect_url = append_query_param(safe_target, "error", "Access Denied: You do not have permission for this action.")
        return RedirectResponse(url=redirect_url, status_code=303)

    if exc.status_code == 404:
        safe_target = get_safe_redirect(request, default="/dashboard")
        redirect_url = append_query_param(safe_target, "error", "The requested resource or page was not found.")
        return RedirectResponse(url=redirect_url, status_code=303)

    safe_target = get_safe_redirect(request, default="/dashboard")
    redirect_url = append_query_param(safe_target, "error", str(exc.detail))
    return RedirectResponse(url=redirect_url, status_code=303)


import traceback
import logging

logger = logging.getLogger("uvicorn.error")

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    tb = traceback.format_exc()
    logger.error(f"[500 Error on {request.method} {request.url.path}]:\n{tb}")
    print(f"[500 Error on {request.method} {request.url.path}]:\n{tb}", flush=True)

    accept = request.headers.get("accept", "")
    path = request.url.path
    is_api = (
        "application/json" in accept
        or path.startswith("/api")
        or "/api/" in path
    )

    if is_api:
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred. Please check server logs."},
        )

    safe_target = get_safe_redirect(request, default="/dashboard")
    redirect_url = append_query_param(safe_target, "error", f"Server error: {str(exc) or 'An unexpected error occurred.'}")
    return RedirectResponse(url=redirect_url, status_code=303)


# Include Web Routers (Jinja2 / SSR)
app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(employees.router)
app.include_router(attendance.router)
app.include_router(payroll.router)
app.include_router(company.router)
app.include_router(audit.router)
app.include_router(departments.router)
app.include_router(documents.router)
app.include_router(leaves.router)
app.include_router(notifications.router)
app.include_router(letters.router)

# Include REST API v1 Routers (JSON / Mobile / SPA)
app.include_router(api_v1_router)

@app.get("/health", tags=["Health"])
@app.get("/api/v1/health", tags=["Health"])
def health_check():
    """Health check endpoint for load balancers, container orchestrators, and monitoring."""
    from sqlalchemy import text
    from app.utils.timezone import get_ist_now
    db_ok = True
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
    except Exception as e:
        db_ok = False
    
    return {
        "status": "healthy" if db_ok else "degraded",
        "database": "connected" if db_ok else "unreachable",
        "timestamp": get_ist_now().isoformat(),
        "environment": settings.ENVIRONMENT,
    }

@app.get("/")
def root(request: Request):
    token = extract_token_from_request(request)
    if token:
        return RedirectResponse(url="/dashboard", status_code=302)
    return RedirectResponse(url="/login", status_code=302)

@app.get("/settings", include_in_schema=False)
def settings_shortcut(request: Request):
    return RedirectResponse(url="/company/profile", status_code=302)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
