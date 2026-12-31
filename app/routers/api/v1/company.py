
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.audit import AuditLog
from app.models.employee import Employee
from app.models.company import Company, CompanyZone
from app.dependencies import require_auth, RoleChecker
from app.schemas.company import CompanyProfileOut, CompanyProfileUpdate, CompanyPublicOut
from app.utils.geofence import get_or_create_company
from app.utils.timezone import get_ist_today

router = APIRouter(prefix="/company", tags=["Company"])
allow_company_settings = RoleChecker(["super_admin", "admin", "hr_admin"])
SCHEDULE_FIELDS = {
    "working_days_per_month",
    "week_off_days",
    "standard_hours_per_day",
    "half_day_threshold_hours",
    "lunch_break_hours",
    "lunch_start_time",
    "lunch_end_time",
}


@router.get("/public", response_model=CompanyPublicOut)
async def get_public_company_info(db: Session = Depends(get_db)):
    """Public unauthenticated endpoint returning organization branding for mobile & web clients."""
    company = get_or_create_company(db)
    return company


@router.get("/zones")
async def get_company_zones(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Return active operating zones configured for the organization."""
    zones = (
        db.query(CompanyZone)
        .filter(CompanyZone.is_active == True)
        .order_by(CompanyZone.name.asc())
        .all()
    )
    return [
        {"id": z.id, "name": z.name, "code": z.code, "description": z.description}
        for z in zones
    ]


@router.get("", response_model=CompanyProfileOut)
@router.get("/", response_model=CompanyProfileOut)
@router.get("/profile", response_model=CompanyProfileOut)
@router.get("/settings", response_model=CompanyProfileOut)
async def get_company_profile(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    company = get_or_create_company(db)
    return company


@router.put("", response_model=CompanyProfileOut)
@router.put("/", response_model=CompanyProfileOut)
@router.put("/profile", response_model=CompanyProfileOut)
@router.put("/settings", response_model=CompanyProfileOut)
async def update_company_profile(
    payload: CompanyProfileUpdate,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_company_settings),
):
    company = get_or_create_company(db)

    update_dict = payload.model_dump(exclude_unset=True)
    if current_user.role == "hr_admin":
        disallowed = sorted(set(update_dict.keys()) - SCHEDULE_FIELDS)
        if disallowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"HR Admin can only update Work Shift & Lunch schedule settings. Disallowed fields: {', '.join(disallowed)}",
            )

    old_changes = []
    new_changes = []
    schedule_changed = False
    for field, value in update_dict.items():
        if field in ["cin", "gstin", "pan", "currency_code"] and isinstance(value, str):
            value = value.strip().upper() if value.strip() else None
        elif isinstance(value, str):
            value = value.strip()
        old_val = getattr(company, field, None)
        if old_val != value:
            old_changes.append(f"{field}={old_val}")
            new_changes.append(f"{field}={value}")
            if field in SCHEDULE_FIELDS:
                schedule_changed = True
        setattr(company, field, value)

    if new_changes:
        db.add(AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="UPDATE_COMPANY_SETTINGS",
            entity="Company",
            entity_id=company.id or 1,
            old_value="; ".join(old_changes),
            new_value="[api] " + "; ".join(new_changes),
        ))

    db.commit()
    if schedule_changed:
        from app.services.payroll_calculator import refresh_draft_payslips_for_date_range
        cur_today = get_ist_today()
        refresh_draft_payslips_for_date_range(db, cur_today.replace(day=1), cur_today)
    db.refresh(company)
    return company
