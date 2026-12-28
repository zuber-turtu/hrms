import math
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.employee import Employee
from app.models.audit import AuditLog
from app.dependencies import RoleChecker
from app.schemas.audit import AuditLogOut

router = APIRouter(prefix="/audit", tags=["Audit Logs"])
allow_admin_only = RoleChecker(["super_admin", "admin"])


@router.get("", response_model=List[AuditLogOut])
@router.get("/", response_model=List[AuditLogOut])
@router.get("/logs", response_model=List[AuditLogOut])
async def list_audit_logs(
    action: Optional[str] = Query(None, description="Filter by action name"),
    entity: Optional[str] = Query(None, description="Filter by entity name"),
    actor_id: Optional[int] = Query(None, description="Filter by actor ID"),
    q: Optional[str] = Query(None, description="Search actor email, action, entity, or values"),
    page: Optional[int] = Query(None, ge=1, description="1-based page number"),
    limit: int = Query(20, ge=1, le=500),
    offset: int = Query(0, ge=0),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_admin_only),
):
    query = db.query(AuditLog)

    if action:
        query = query.filter(AuditLog.action == action)
    if entity:
        query = query.filter(AuditLog.entity == entity)
    if actor_id is not None:
        query = query.filter(AuditLog.actor_id == actor_id)
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                AuditLog.action.ilike(term),
                AuditLog.entity.ilike(term),
                AuditLog.actor_email.ilike(term),
                AuditLog.old_value.ilike(term),
                AuditLog.new_value.ilike(term),
            )
        )

    total_count = query.count()
    size = max(1, min(int(limit or 20), 500))
    if page is not None and page >= 1:
        calc_offset = (page - 1) * size
        current_page = page
    else:
        calc_offset = max(0, int(offset or 0))
        current_page = (calc_offset // size) + 1

    total_pages = max(1, math.ceil(total_count / size)) if total_count > 0 else 1
    has_next = (calc_offset + size) < total_count

    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Total-Pages"] = str(total_pages)
        response.headers["X-Current-Page"] = str(current_page)
        response.headers["X-Has-Next"] = "true" if has_next else "false"

    logs = (
        query.order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        .offset(calc_offset)
        .limit(size)
        .all()
    )
    return logs
