import math
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_auth
from app.models.employee import Employee
from app.models.notification import DevicePushToken, Notification
from app.schemas.notification import NotificationOut, PushTokenRegisterRequest, UnreadCountOut
from app.utils.timezone import get_ist_now

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("", response_model=List[NotificationOut])
@router.get("/", response_model=List[NotificationOut])
async def api_list_notifications(
    unread_only: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    base_q = db.query(Notification).filter(Notification.user_id == current_user.id)
    unread_count = base_q.filter(Notification.is_read == False).count()

    query = base_q
    if unread_only:
        query = query.filter(Notification.is_read == False)

    total_count = query.count()
    size = max(1, min(int(limit or 20), 100))
    total_pages = max(1, math.ceil(total_count / size)) if total_count > 0 else 1
    offset = (page - 1) * size
    has_next = (offset + size) < total_count

    if response:
        response.headers["X-Total-Count"] = str(total_count)
        response.headers["X-Total-Pages"] = str(total_pages)
        response.headers["X-Current-Page"] = str(page)
        response.headers["X-Has-Next"] = "true" if has_next else "false"
        response.headers["X-Unread-Count"] = str(unread_count)

    return (
        query.order_by(Notification.created_at.desc(), Notification.id.desc())
        .offset(offset)
        .limit(size)
        .all()
    )


@router.get("/unread-count", response_model=UnreadCountOut)
async def api_unread_count(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    count = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read == False)
        .count()
    )
    return UnreadCountOut(unread_count=count)


@router.post("/{notif_id}/read", response_model=NotificationOut)
async def api_mark_notification_read(
    notif_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    notif = (
        db.query(Notification)
        .filter(Notification.id == notif_id, Notification.user_id == current_user.id)
        .first()
    )
    if not notif:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    if not notif.is_read:
        notif.is_read = True
        db.commit()
        db.refresh(notif)
    return notif


@router.post("/mark-all-read", response_model=UnreadCountOut)
async def api_mark_all_read(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).update({"is_read": True}, synchronize_session=False)
    db.commit()
    return UnreadCountOut(unread_count=0)


@router.post("/push-token", status_code=status.HTTP_200_OK)
async def api_register_push_token(
    payload: PushTokenRegisterRequest,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    token = (payload.expo_push_token or "").strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Push token is required.")

    existing = db.query(DevicePushToken).filter(DevicePushToken.expo_push_token == token).first()
    now_ist = get_ist_now()
    if existing:
        existing.user_id = current_user.id
        existing.platform = (payload.platform or "android")[:30]
        existing.updated_at = now_ist
    else:
        db.add(
            DevicePushToken(
                user_id=current_user.id,
                expo_push_token=token,
                platform=(payload.platform or "android")[:30],
                updated_at=now_ist,
            )
        )
    db.commit()
    return {"status": "registered"}
