from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_auth
from app.models.employee import Employee
from app.models.notification import Notification
from app.templates_config import templates
from app.utils.pagination import paginate_query
from app.utils.security import get_safe_redirect

router = APIRouter(prefix="/notifications")


@router.get("", response_class=HTMLResponse)
@router.get("/", response_class=HTMLResponse)
async def list_notifications(
    request: Request,
    page: Optional[int] = 1,
    page_size: Optional[int] = 20,
    unread_only: Optional[bool] = False,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    query = db.query(Notification).filter(Notification.user_id == current_user.id)
    if unread_only:
        query = query.filter(Notification.is_read == False)
    query = query.order_by(Notification.created_at.desc(), Notification.id.desc())

    page_data = paginate_query(query, page=page, page_size=page_size or 20)
    unread_count = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read == False)
        .count()
    )
    return templates.TemplateResponse(
        request=request,
        name="notifications/list.html",
        context={
            "user": current_user,
            "notifications": page_data.items,
            "page_data": page_data,
            "unread_count": unread_count,
            "unread_only": bool(unread_only),
        },
    )


@router.get("/bell", response_class=HTMLResponse)
async def notifications_bell_partial(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    unread_count = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read == False)
        .count()
    )
    latest = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(8)
        .all()
    )
    return templates.TemplateResponse(
        request=request,
        name="notifications/partials/_bell.html",
        context={
            "user": current_user,
            "unread_count": unread_count,
            "latest_notifications": latest,
        },
    )


@router.post("/{notif_id}/read")
async def mark_notification_read(
    notif_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    notif = (
        db.query(Notification)
        .filter(Notification.id == notif_id, Notification.user_id == current_user.id)
        .first()
    )
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    if not notif.is_read:
        notif.is_read = True
        db.commit()

    target = notif.target_url if notif.target_url and notif.target_url.startswith("/") else "/notifications"
    return RedirectResponse(url=target, status_code=303)


@router.post("/mark-all-read")
async def mark_all_notifications_read(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).update({"is_read": True}, synchronize_session=False)
    db.commit()

    safe_target = get_safe_redirect(request, default="/notifications")
    return RedirectResponse(url=safe_target, status_code=303)
