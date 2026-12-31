from fastapi import APIRouter, Depends, HTTPException, status, Request, Form, BackgroundTasks, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.orm import Session
from sqlalchemy import or_
from datetime import datetime, timedelta
from typing import Optional
import secrets

from app.database import get_db
from app.models.employee import Employee
from app.models.audit import AuditLog
from app.dependencies import (
    verify_password,
    create_access_token,
    get_password_hash,
    require_auth,
    get_current_user,
)
from app.config import settings
from app.utils.rate_limiter import login_rate_limiter
from app.templates_config import templates
from app.services.email_service import (
    send_password_reset_email,
    send_password_changed_notification_email,
)
from app.utils.timezone import get_ist_now
from app.utils.password_policy import validate_password_strength

router = APIRouter()


@router.get("/login", response_class=HTMLResponse)
async def login_page(
    request: Request,
    current_user: Optional[Employee] = Depends(get_current_user),
):
    if current_user and current_user.is_active:
        return RedirectResponse(url="/dashboard", status_code=status.HTTP_302_FOUND)
    response = templates.TemplateResponse(request, "auth/login.html")
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response


@router.post("/login")
async def login(
    request: Request,
    email: str = Form(...),
    password: str = Form(...),
    db: Session = Depends(get_db),
):
    clean_email = email.strip().lower()
    try:
        login_rate_limiter.check(request, identifier=clean_email)
    except HTTPException as e:
        return templates.TemplateResponse(
            request=request,
            name="auth/login.html",
            context={"error": e.detail},
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    # 1. Look up by company_email first
    user = db.query(Employee).filter(Employee.company_email == clean_email).first()

    # 2. If no company_email match, check personal_email
    if not user:
        personal_match = db.query(Employee).filter(Employee.personal_email == clean_email).first()
        if personal_match:
            # STRICT POLICY: If company_email is provisioned, employee MUST log in with company email!
            if personal_match.company_email and personal_match.company_email.strip():
                return templates.TemplateResponse(
                    request=request,
                    name="auth/login.html",
                    context={
                        "error": "A company work email has been provisioned for your account. Please log in using your official company email."
                    },
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            user = personal_match
        else:
            # Fallback for unmigrated or legacy accounts
            legacy_match = db.query(Employee).filter(Employee.email == clean_email).first()
            if legacy_match:
                if legacy_match.company_email and legacy_match.company_email.strip() and clean_email != legacy_match.company_email.strip().lower():
                    return templates.TemplateResponse(
                        request=request,
                        name="auth/login.html",
                        context={
                            "error": "A company work email has been provisioned for your account. Please log in using your official company email."
                        },
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                user = legacy_match

    if not user or not verify_password(password, user.hashed_password):
        return templates.TemplateResponse(
            request=request,
            name="auth/login.html",
            context={"error": "Invalid email or password"},
        )

    if not user.is_active:
        return templates.TemplateResponse(
            request=request,
            name="auth/login.html",
            context={"error": "Your account has been deactivated. Please contact HR or your administrator."},
            status_code=status.HTTP_403_FORBIDDEN,
        )

    login_rate_limiter.reset(request, identifier=clean_email)

    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        data={"sub": user.email, "ver": user.token_version or 1}, expires_delta=access_token_expires
    )

    response = RedirectResponse(url="/dashboard", status_code=status.HTTP_302_FOUND)
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=access_token,
        httponly=True,
        samesite=settings.COOKIE_SAMESITE,
        secure=settings.COOKIE_SECURE,
        path="/",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        expires=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return response


@router.get("/logout")
async def logout(request: Request):
    response = RedirectResponse(url="/login", status_code=status.HTTP_302_FOUND)
    response.delete_cookie(settings.COOKIE_NAME, path="/")
    return response


@router.get("/change-password", response_class=HTMLResponse)
async def change_password_page(
    request: Request,
    current_user: Employee = Depends(require_auth)
):
    return templates.TemplateResponse(request, "auth/change_password.html", {"user": current_user})


@router.post("/change-password")
async def change_password(
    request: Request,
    background_tasks: BackgroundTasks,
    current_password: str = Form(...),
    new_password: str = Form(...),
    confirm_password: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth)
):
    if not verify_password(current_password, current_user.hashed_password):
        return templates.TemplateResponse(
            request, 
            "auth/change_password.html", 
            {"user": current_user, "error": "Your current password is incorrect. If you forgot your password, please use the Email Verification link below."}
        )

    pw_err = validate_password_strength(new_password)
    if pw_err:
        return templates.TemplateResponse(
            request,
            "auth/change_password.html",
            {"user": current_user, "error": pw_err},
        )

    if confirm_password is not None and new_password != confirm_password:
        return templates.TemplateResponse(
            request, 
            "auth/change_password.html", 
            {"user": current_user, "error": "New passwords do not match. Please verify and re-enter."}
        )

    current_user.hashed_password = get_password_hash(new_password)
    current_user.token_version = (current_user.token_version or 1) + 1
    db.commit()

    # Re-issue active session cookie for current user with new token version
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    new_token = create_access_token(
        data={"sub": current_user.email, "ver": current_user.token_version}, expires_delta=access_token_expires
    )

    # Dispatch security notification email
    timestamp_str = get_ist_now().strftime("%Y-%m-%d %I:%M %p IST")
    background_tasks.add_task(
        send_password_changed_notification_email,
        to_email=current_user.email,
        recipient_name=current_user.name,
        changed_at=timestamp_str,
    )
    
    response = templates.TemplateResponse(
        request, 
        "auth/change_password.html", 
        {"user": current_user, "success": "Password changed successfully. All previous active sessions have been invalidated."}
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


@router.get("/forgot-password", response_class=HTMLResponse)
async def forgot_password_page(request: Request):
    return templates.TemplateResponse(request, "auth/forgot_password.html")


@router.post("/forgot-password")
async def forgot_password(
    request: Request,
    background_tasks: BackgroundTasks,
    email: str = Form(...),
    db: Session = Depends(get_db),
):
    clean_email = email.strip().lower()
    
    # Rate limit password reset requests
    try:
        login_rate_limiter.check(request, identifier=f"forgot_{clean_email}")
    except HTTPException as e:
        return templates.TemplateResponse(
            request=request,
            name="auth/forgot_password.html",
            context={"error": e.detail},
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        )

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
        # Generate 32-byte cryptographically secure token (url-safe)
        token = secrets.token_urlsafe(32)
        expire_minutes = settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
        expiry = datetime.utcnow() + timedelta(minutes=expire_minutes)

        user.reset_token = token
        user.reset_token_expiry = expiry
        db.commit()

        # Build absolute reset URL
        base_url = settings.APP_BASE_URL.rstrip("/") if settings.APP_BASE_URL else str(request.base_url).rstrip("/")
        reset_url = f"{base_url}/reset-password?token={token}"

        dispatch_email = user.company_email.strip() if (user.company_email and user.company_email.strip()) else (user.personal_email or user.email)

        # Trigger background email dispatch
        background_tasks.add_task(
            send_password_reset_email,
            to_email=dispatch_email,
            recipient_name=user.name,
            reset_url=reset_url,
        )

        # Audit log entry
        audit = AuditLog(
            actor_id=user.id,
            actor_email=dispatch_email,
            action="PASSWORD_RESET_REQUESTED",
            entity="Employee",
            old_value=None,
            new_value=f"Password reset requested for {dispatch_email} (searched via {clean_email}). Valid for {expire_minutes}m."
        )
        db.add(audit)
        db.commit()

    # Always return success message to prevent user enumeration attacks
    success_msg = f"If an account is associated with {clean_email}, we have sent a secure password reset link. Please check your inbox and spam folder."
    return templates.TemplateResponse(
        request=request,
        name="auth/forgot_password.html",
        context={"success": success_msg},
    )


@router.get("/reset-password", response_class=HTMLResponse)
async def reset_password_page(
    request: Request,
    token: str = Query(""),
    db: Session = Depends(get_db),
):
    if not token or not token.strip():
        return RedirectResponse(url="/forgot-password?error=Invalid+or+missing+password+reset+token", status_code=303)

    user = db.query(Employee).filter(Employee.reset_token == token.strip(), Employee.is_active == True).first()
    if not user:
        return RedirectResponse(url="/forgot-password?error=Invalid+or+expired+password+reset+link.+Please+request+a+new+one.", status_code=303)

    if user.reset_token_expiry and datetime.utcnow() > user.reset_token_expiry:
        return RedirectResponse(url="/forgot-password?error=This+password+reset+link+has+expired.+Please+request+a+new+one.", status_code=303)

    return templates.TemplateResponse(
        request=request,
        name="auth/reset_password.html",
        context={
            "token": token.strip(),
            "employee_name": user.name,
            "employee_email": user.email,
        }
    )


@router.post("/reset-password")
async def reset_password(
    request: Request,
    background_tasks: BackgroundTasks,
    token: str = Form(...),
    new_password: str = Form(...),
    confirm_password: str = Form(...),
    db: Session = Depends(get_db),
):
    clean_token = token.strip() if token else ""
    if not clean_token:
        return RedirectResponse(url="/forgot-password?error=Invalid+or+missing+reset+token", status_code=303)

    user = db.query(Employee).filter(Employee.reset_token == clean_token, Employee.is_active == True).first()
    if not user:
        return RedirectResponse(url="/forgot-password?error=Invalid+or+expired+password+reset+link.+Please+request+a+new+one.", status_code=303)

    if user.reset_token_expiry and datetime.utcnow() > user.reset_token_expiry:
        return RedirectResponse(url="/forgot-password?error=This+password+reset+link+has+expired.+Please+request+a+new+one.", status_code=303)

    pw_err = validate_password_strength(new_password)
    if pw_err:
        return templates.TemplateResponse(
            request=request,
            name="auth/reset_password.html",
            context={
                "token": clean_token,
                "employee_name": user.name,
                "employee_email": user.email,
                "error": pw_err,
            },
        )

    if new_password != confirm_password:
        return templates.TemplateResponse(
            request=request,
            name="auth/reset_password.html",
            context={
                "token": clean_token,
                "employee_name": user.name,
                "employee_email": user.email,
                "error": "Passwords do not match. Please verify and re-enter.",
            }
        )

    # Set new password, invalidate reset token, and increment token_version to invalidate all prior active sessions
    user.hashed_password = get_password_hash(new_password)
    user.token_version = (user.token_version or 1) + 1
    user.reset_token = None
    user.reset_token_expiry = None
    
    # Audit log
    audit = AuditLog(
        actor_id=user.id,
        actor_email=user.email,
        action="PASSWORD_RESET_COMPLETED",
        entity="Employee",
        old_value=None,
        new_value=f"Password successfully reset for {user.email}"
    )
    db.add(audit)
    db.commit()

    # Dispatch security confirmation email
    timestamp_str = get_ist_now().strftime("%Y-%m-%d %I:%M %p IST")
    background_tasks.add_task(
        send_password_changed_notification_email,
        to_email=user.email,
        recipient_name=user.name,
        changed_at=timestamp_str,
    )

    return RedirectResponse(
        url="/login?success=Password+reset+successfully!+You+can+now+sign+in+with+your+new+password.",
        status_code=303,
    )



