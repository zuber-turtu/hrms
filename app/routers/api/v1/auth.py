from fastapi import APIRouter, Depends, HTTPException, status, Request, BackgroundTasks
from sqlalchemy.orm import Session
from sqlalchemy import or_
from datetime import datetime, timedelta
import secrets

from app.database import get_db
from app.models.employee import Employee
from app.models.audit import AuditLog
from app.dependencies import (
    verify_password,
    get_password_hash,
    create_access_token,
    require_auth,
)
from app.config import settings
from app.utils.rate_limiter import login_rate_limiter
from app.utils.password_policy import validate_password_strength
from app.schemas.auth import (
    LoginRequest,
    TokenResponse,
    UserSummary,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
)
from app.schemas.employee import EmployeeOut
from app.templates_config import format_emp_code
from app.services.email_service import (
    send_password_changed_notification_email,
    send_password_reset_email,
)
from app.utils.timezone import get_ist_now

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=TokenResponse)
async def api_login(
    request: Request,
    payload: LoginRequest,
    db: Session = Depends(get_db),
):
    """
    Authenticate employee via email and password, returning JWT access token.
    Rate limited to 5 attempts per minute per IP/Account.
    """
    clean_email = payload.email.strip().lower()
    login_rate_limiter.check(request, identifier=clean_email)

    # 1. Look up by company_email first
    user = db.query(Employee).filter(Employee.company_email == clean_email).first()

    # 2. If no company_email match, check personal_email
    if not user:
        personal_match = db.query(Employee).filter(Employee.personal_email == clean_email).first()
        if personal_match:
            # STRICT POLICY: If company_email is provisioned, employee MUST log in with company email!
            if personal_match.company_email and personal_match.company_email.strip():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="A company work email has been provisioned for your account. Please log in using your official company email.",
                )
            user = personal_match
        else:
            # Fallback for unmigrated or legacy accounts
            legacy_match = db.query(Employee).filter(Employee.email == clean_email).first()
            if legacy_match:
                if legacy_match.company_email and legacy_match.company_email.strip() and clean_email != legacy_match.company_email.strip().lower():
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="A company work email has been provisioned for your account. Please log in using your official company email.",
                    )
                user = legacy_match

    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    # Reset attempts on successful authentication
    login_rate_limiter.reset(request, identifier=clean_email)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Please contact HR.",
        )

    access_token = create_access_token(
        data={"sub": user.email, "role": user.role, "user_id": user.id, "ver": user.token_version or 1},
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )

    user_summary = UserSummary(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        department_id=user.department_id,
        designation_id=user.designation_id,
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        user=user_summary,
    )


@router.post("/refresh", response_model=TokenResponse)
async def api_refresh_token(
    current_user: Employee = Depends(require_auth),
):
    """
    Refresh the current access token.
    Returns a new JWT bearer token with a renewed expiration window without re-login.
    """
    access_token = create_access_token(
        data={
            "sub": current_user.email,
            "role": current_user.role,
            "user_id": current_user.id,
            "ver": current_user.token_version or 1,
        },
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )

    user_summary = UserSummary(
        id=current_user.id,
        name=current_user.name,
        email=current_user.email,
        role=current_user.role,
        department_id=current_user.department_id,
        designation_id=current_user.designation_id,
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        user=user_summary,
    )


@router.get("/me", response_model=EmployeeOut)
async def api_get_current_user_profile(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Retrieve full profile of the currently authenticated user.
    """
    from app.utils.permissions import resolve_assigned_hr

    out = EmployeeOut.model_validate(current_user)
    out.employee_code = format_emp_code(current_user)
    if current_user.reporting_manager:
        out.reporting_manager_name = current_user.reporting_manager.name
        out.reporting_manager_role = current_user.reporting_manager.role
    hr_user = resolve_assigned_hr(db, current_user)
    if hr_user:
        out.assigned_hr_id = hr_user.id
        out.assigned_hr_name = hr_user.name
        out.assigned_hr_email = hr_user.company_email or hr_user.email
    return out


@router.post("/change-password")
async def api_change_password(
    payload: ChangePasswordRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """
    Change password for the current authenticated user.
    """
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password does not match.",
        )

    pw_err = validate_password_strength(payload.new_password)
    if pw_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=pw_err,
        )

    current_user.hashed_password = get_password_hash(payload.new_password)
    current_user.token_version = (current_user.token_version or 1) + 1
    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="CHANGE_PASSWORD",
        entity="Employee",
        entity_id=current_user.id,
        old_value="[PROTECTED]",
        new_value="[PROTECTED]",
    )
    db.add(audit)
    db.commit()

    # Dispatch security notification email
    timestamp_str = get_ist_now().strftime("%Y-%m-%d %I:%M %p IST")
    background_tasks.add_task(
        send_password_changed_notification_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        changed_at=timestamp_str,
    )

    return {"message": "Password changed successfully. A security confirmation email has been sent."}


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
async def api_forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """
    Request password reset instructions.
    Rate limited and enumeration-safe: returns success message whether account exists or not.
    """
    clean_email = payload.email.strip().lower()
    login_rate_limiter.check(request, identifier=f"forgot_{clean_email}")

    user = (
        db.query(Employee)
        .filter(
            or_(
                Employee.company_email == clean_email,
                Employee.personal_email == clean_email,
                Employee.email == clean_email,
            ),
            Employee.is_active == True,
        )
        .first()
    )

    if user:
        token = secrets.token_urlsafe(32)
        expire_minutes = settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
        expiry = datetime.utcnow() + timedelta(minutes=expire_minutes)

        user.reset_token = token
        user.reset_token_expiry = expiry
        db.commit()

        base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
        reset_url = f"{base_url}/reset-password?token={token}"

        dispatch_email = user.company_email.strip() if (user.company_email and user.company_email.strip()) else (user.personal_email or user.email)

        background_tasks.add_task(
            send_password_reset_email,
            to_email=dispatch_email,
            recipient_name=user.name,
            reset_url=reset_url,
        )

        audit = AuditLog(
            actor_id=user.id,
            actor_email=dispatch_email,
            action="PASSWORD_RESET_REQUESTED",
            entity="Employee",
            old_value=None,
            new_value=f"Password reset requested for {dispatch_email} via mobile API. Valid for {expire_minutes}m.",
        )
        db.add(audit)
        db.commit()

    return ForgotPasswordResponse(
        message=f"If an account is associated with {clean_email}, a secure password reset link has been dispatched to your email."
    )


@router.post("/reset-password", response_model=ResetPasswordResponse)
async def api_reset_password(
    payload: ResetPasswordRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """
    Reset password using a valid 32-byte secure token directly from mobile app.
    Validates token expiration, updates hashed password, invalidates all prior sessions, and dispatches confirmation email.
    """
    clean_token = payload.token.strip() if payload.token else ""
    if not clean_token:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password reset token is required.")

    user = db.query(Employee).filter(Employee.reset_token == clean_token, Employee.is_active == True).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset link. Please request a new one.",
        )

    if user.reset_token_expiry and datetime.utcnow() > user.reset_token_expiry:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link has expired. Please request a new one.",
        )

    pw_err = validate_password_strength(payload.new_password)
    if pw_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=pw_err,
        )

    user.hashed_password = get_password_hash(payload.new_password)
    user.token_version = (user.token_version or 1) + 1
    user.reset_token = None
    user.reset_token_expiry = None

    dispatch_email = user.company_email.strip() if (user.company_email and user.company_email.strip()) else (user.personal_email or user.email)
    audit = AuditLog(
        actor_id=user.id,
        actor_email=dispatch_email,
        action="PASSWORD_RESET_COMPLETED",
        entity="Employee",
        entity_id=user.id,
        old_value="[PROTECTED]",
        new_value=f"Password successfully reset via mobile API for {dispatch_email}.",
    )
    db.add(audit)
    db.commit()

    timestamp_str = get_ist_now().strftime("%Y-%m-%d %I:%M %p IST")
    background_tasks.add_task(
        send_password_changed_notification_email,
        to_email=dispatch_email,
        recipient_name=user.name,
        changed_at=timestamp_str,
    )

    return ResetPasswordResponse(message="Password reset successfully. You can now sign in with your new password.")
