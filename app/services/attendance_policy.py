import datetime
from typing import Iterable, Optional, Tuple
from sqlalchemy.orm import Session

from app.config import settings
from app.models.attendance import Attendance
from app.models.company import Company


def get_company_hour_targets(db: Session, company: Optional[Company] = None) -> Tuple[float, float]:
    """Return (standard_hours_per_day, half_day_threshold_hours) with safe config fallbacks."""
    if company is None:
        company = db.query(Company).first()

    default_std = float(getattr(settings, "COMPANY_STANDARD_HOURS_PER_DAY", 8.0) or 8.0)
    default_half = float(getattr(settings, "COMPANY_HALF_DAY_HOURS", 4.0) or (default_std / 2.0))

    std_hours = (
        float(company.standard_hours_per_day)
        if company and company.standard_hours_per_day
        else default_std
    )
    half_hours = (
        float(company.half_day_threshold_hours)
        if company and company.half_day_threshold_hours
        else (default_half if default_half else std_hours / 2.0)
    )
    return std_hours, half_hours


def get_snapshot_hours_for_day(
    db: Session,
    employee_id: int,
    target_date: datetime.date,
    company: Optional[Company] = None,
) -> Tuple[float, float]:
    """
    Lock the first punch's expected hours for the entire day.
    If the employee already has an Attendance row on target_date with saved snapshot values,
    reuse those values even if Company settings changed mid-day.
    """
    default_std, default_half = get_company_hour_targets(db, company)
    existing_logs = (
        db.query(Attendance.expected_hours, Attendance.expected_half_day_hours)
        .filter(
            Attendance.employee_id == employee_id,
            Attendance.date == target_date,
        )
        .order_by(Attendance.check_in.asc(), Attendance.id.asc())
        .all()
    )
    first_std = next((float(r[0]) for r in existing_logs if r[0] is not None), None)
    first_half = next((float(r[1]) for r in existing_logs if r[1] is not None), None)
    return (
        first_std if first_std is not None else default_std,
        first_half if first_half is not None else default_half,
    )


def resolve_group_hour_targets(
    group_logs: Iterable[Attendance],
    default_std: float,
    default_half: float,
) -> Tuple[float, float]:
    """
    Resolve (expected_hours, expected_half_day_hours) from a day's Attendance rows,
    always preferring the earliest punch's saved snapshot and falling back to company defaults.
    """
    ordered = sorted(
        group_logs,
        key=lambda l: (
            l.check_in if l.check_in is not None else datetime.datetime.max,
            l.id if l.id is not None else 0,
        ),
    )
    day_std = next((float(l.expected_hours) for l in ordered if l.expected_hours is not None), None)
    day_half = next(
        (float(l.expected_half_day_hours) for l in ordered if l.expected_half_day_hours is not None),
        None,
    )
    return (
        day_std if day_std is not None else float(default_std),
        day_half if day_half is not None else float(default_half),
    )
