import logging
from typing import Iterable, List, Optional

import httpx
from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.employee import Employee
from app.models.notification import DevicePushToken, Notification
from app.utils.permissions import resolve_assigned_hr

logger = logging.getLogger(__name__)
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def _send_expo_push_sync(tokens: List[str], title: str, body: str, data: Optional[dict] = None) -> None:
    """Dispatch batched Expo Push messages and prune DeviceNotRegistered tokens."""
    if not tokens:
        return

    invalid_tokens: List[str] = []
    headers = {"Accept": "application/json", "Content-Type": "application/json"}

    try:
        with httpx.Client(timeout=8.0) as client:
            for i in range(0, len(tokens), 100):
                chunk = tokens[i : i + 100]
                payload = [
                    {
                        "to": tok,
                        "sound": "default",
                        "title": title,
                        "body": body,
                        "data": data or {},
                        "priority": "high",
                    }
                    for tok in chunk
                ]
                resp = client.post(EXPO_PUSH_URL, json=payload, headers=headers)
                if resp.status_code == 200:
                    tickets = resp.json().get("data", [])
                    for tok, ticket in zip(chunk, tickets):
                        details = ticket.get("details") or {}
                        if ticket.get("status") == "error" and details.get("error") == "DeviceNotRegistered":
                            invalid_tokens.append(tok)
    except Exception as exc:
        logger.warning("Expo push dispatch skipped/failed: %s", exc)

    if invalid_tokens:
        cleanup_db = SessionLocal()
        try:
            cleanup_db.query(DevicePushToken).filter(
                DevicePushToken.expo_push_token.in_(invalid_tokens)
            ).delete(synchronize_session=False)
            cleanup_db.commit()
        except Exception as exc:
            logger.warning("Failed to prune invalid push tokens: %s", exc)
        finally:
            cleanup_db.close()


def notify_user(
    db: Session,
    user_id: Optional[int],
    title: str,
    message: str,
    category: str = "general",
    target_url: Optional[str] = None,
    mobile_route: Optional[str] = None,
    background_tasks: Optional[BackgroundTasks] = None,
) -> Optional[Notification]:
    """Create an in-app notification and optionally queue Expo Push. Never raises."""
    if not user_id:
        return None
    try:
        notif = Notification(
            user_id=user_id,
            title=title[:160],
            message=message,
            category=category,
            target_url=target_url,
            mobile_route=mobile_route,
        )
        db.add(notif)
        db.commit()
        db.refresh(notif)

        tokens = [
            row[0]
            for row in db.query(DevicePushToken.expo_push_token)
            .filter(DevicePushToken.user_id == user_id)
            .all()
        ]
        if tokens and background_tasks is not None:
            background_tasks.add_task(
                _send_expo_push_sync,
                tokens,
                title,
                message,
                {"category": category, "mobile_route": mobile_route, "notification_id": notif.id},
            )
        return notif
    except Exception as exc:
        logger.warning("notify_user failed safely: %s", exc)
        try:
            db.rollback()
        except Exception:
            pass
        return None


def notify_users(
    db: Session,
    user_ids: Iterable[int],
    title: str,
    message: str,
    category: str = "general",
    target_url: Optional[str] = None,
    mobile_route: Optional[str] = None,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    """Notify multiple unique users safely."""
    seen = set()
    for uid in user_ids:
        if uid and uid not in seen:
            seen.add(uid)
            notify_user(
                db=db,
                user_id=uid,
                title=title,
                message=message,
                category=category,
                target_url=target_url,
                mobile_route=mobile_route,
                background_tasks=background_tasks,
            )


def get_hr_recipients(db: Session, employee: Optional[Employee], exclude_user_id: Optional[int] = None) -> List[int]:
    """Return targeted HR recipient IDs (assigned/zone HR, falling back to first active Admin)."""
    if not employee:
        return []
    recipients: List[int] = []
    hr_user = resolve_assigned_hr(db, employee)
    if hr_user and hr_user.id != exclude_user_id:
        recipients.append(hr_user.id)

    if not hr_user and employee.zone_id:
        zone_hrs = (
            db.query(Employee.id)
            .filter(
                Employee.is_active == True,
                Employee.role.in_(["hr", "hr_admin"]),
                Employee.zone_id == employee.zone_id,
            )
            .all()
        )
        for (hid,) in zone_hrs:
            if hid != exclude_user_id and hid not in recipients:
                recipients.append(hid)

    if not recipients:
        admin_row = (
            db.query(Employee.id)
            .filter(Employee.is_active == True, Employee.role.in_(["admin", "super_admin"]))
            .order_by(Employee.id.asc())
            .first()
        )
        if admin_row and admin_row[0] != exclude_user_id:
            recipients.append(admin_row[0])
    return recipients


def get_approver_recipients(db: Session, employee: Optional[Employee], exclude_user_id: Optional[int] = None) -> List[int]:
    """Return targeted Reporting Manager (or Dept Manager) + Assigned/Zone HR IDs."""
    if not employee:
        return []
    recipients: List[int] = []

    if employee.reporting_manager_id and employee.reporting_manager_id != exclude_user_id:
        mgr = (
            db.query(Employee.id)
            .filter(Employee.id == employee.reporting_manager_id, Employee.is_active == True)
            .first()
        )
        if mgr:
            recipients.append(mgr[0])
    elif employee.department_id:
        dept_mgrs = (
            db.query(Employee.id)
            .filter(
                Employee.is_active == True,
                Employee.role == "manager",
                Employee.department_id == employee.department_id,
            )
            .all()
        )
        for (mid,) in dept_mgrs:
            if mid != exclude_user_id and mid not in recipients:
                recipients.append(mid)

    for hid in get_hr_recipients(db, employee, exclude_user_id=exclude_user_id):
        if hid not in recipients:
            recipients.append(hid)

    return recipients


def _queue_email_task(background_tasks: Optional[BackgroundTasks], fn, *args, **kwargs) -> None:
    if background_tasks is not None:
        background_tasks.add_task(fn, *args, **kwargs)
    else:
        import threading
        threading.Thread(target=fn, args=args, kwargs=kwargs, daemon=True).start()


def _dispatch_approver_emails(
    db: Session,
    user_ids: List[int],
    employee_name: str,
    request_kind: str,
    summary_line: str,
    action_path: str,
    action_label: str,
    reason: Optional[str] = None,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if not user_ids:
        return
    import os
    from app.services.email_service import send_approver_action_email
    base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")
    action_url = f"{base_url}{action_path}"
    rows = (
        db.query(Employee.email, Employee.name)
        .filter(Employee.id.in_(user_ids), Employee.is_active == True)
        .all()
    )
    for email_addr, rec_name in rows:
        if email_addr and str(email_addr).strip().lower() not in ("", "none", "null"):
            _queue_email_task(
                background_tasks,
                send_approver_action_email,
                to_email=email_addr,
                recipient_name=rec_name,
                employee_name=employee_name,
                request_kind=request_kind,
                summary_line=summary_line,
                action_url=action_url,
                action_label=action_label,
                reason=reason,
            )


def notify_leave_applied(
    db: Session,
    employee: Optional[Employee],
    kind: str,
    start_date,
    end_date,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if not employee:
        return
    recipients = get_approver_recipients(db, employee, exclude_user_id=employee.id)
    label = "WFH Request" if kind == "wfh" else "Leave Request"
    date_str = f"{start_date}" if start_date == end_date else f"{start_date} to {end_date}"
    notify_users(
        db=db,
        user_ids=recipients,
        title=f"New {label} from {employee.name}",
        message=f"{employee.name} submitted a {label.lower()} for {date_str}.",
        category="leave",
        target_url="/leaves?tab=approvals",
        mobile_route="/(app)/leaves",
        background_tasks=background_tasks,
    )
    _dispatch_approver_emails(
        db=db,
        user_ids=recipients,
        employee_name=employee.name,
        request_kind=label,
        summary_line=date_str,
        action_path="/leaves?tab=approvals",
        action_label="Review &amp; Approve &rarr;",
        background_tasks=background_tasks,
    )


def notify_leave_status(
    db: Session,
    employee_id: int,
    kind: str,
    status_label: str,
    start_date,
    end_date,
    actor_name: str,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    label = "WFH Request" if kind == "wfh" else "Leave Application"
    date_str = f"{start_date}" if start_date == end_date else f"{start_date} to {end_date}"
    notify_user(
        db=db,
        user_id=employee_id,
        title=f"{label} {status_label.title()}",
        message=f"Your {label.lower()} ({date_str}) was {status_label.lower()} by {actor_name}.",
        category="leave",
        target_url="/leaves",
        mobile_route="/(app)/leaves",
        background_tasks=background_tasks,
    )


def notify_attendance_override(
    db: Session,
    employee_id: int,
    target_date,
    actor_name: str,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    notify_user(
        db=db,
        user_id=employee_id,
        title="Attendance Regularized",
        message=f"Your attendance for {target_date} was updated by {actor_name}.",
        category="attendance",
        target_url="/attendance",
        mobile_route="/(app)/attendance",
        background_tasks=background_tasks,
    )


def notify_leave_work_conflict_on_checkin(
    db: Session,
    employee: Optional[Employee],
    punch_date,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if not employee:
        return
    try:
        from app.models.leave import LeaveApplication
        conflict = (
            db.query(LeaveApplication)
            .filter(
                LeaveApplication.employee_id == employee.id,
                LeaveApplication.status == "approved",
                LeaveApplication.is_half_day == False,
                LeaveApplication.start_date <= punch_date,
                LeaveApplication.end_date >= punch_date,
            )
            .first()
        )
        if not conflict:
            return
        recipients = get_approver_recipients(db, employee, exclude_user_id=employee.id)
        notify_users(
            db=db,
            user_ids=recipients,
            title=f"Worked on Approved Leave: {employee.name}",
            message=f"{employee.name} punched in on {punch_date} while on approved leave. Review or revoke if needed.",
            category="attendance",
            target_url="/leaves?tab=team_history",
            mobile_route="/(app)/leaves",
            background_tasks=background_tasks,
        )
    except Exception as exc:
        logger.warning("notify_leave_work_conflict_on_checkin failed safely: %s", exc)


def notify_payslip_published(
    db: Session,
    payslip,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if not payslip or payslip.status not in ("finalized", "paid"):
        return
    status_word = "Paid" if payslip.status == "paid" else "Finalized"
    notify_user(
        db=db,
        user_id=payslip.employee_id,
        title=f"Payslip {status_word} ({payslip.month:02d}/{payslip.year})",
        message=f"Your payslip for {payslip.month:02d}/{payslip.year} is now {status_word.lower()} and ready to view.",
        category="payroll",
        target_url=f"/payroll/{payslip.id}/view",
        mobile_route="/(app)/payroll",
        background_tasks=background_tasks,
    )


def notify_document_event(
    db: Session,
    employee: Optional[Employee],
    doc_title: str,
    event_type: str,
    rejection_reason: Optional[str] = None,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if not employee:
        return
    if event_type == "uploaded":
        recipients = get_hr_recipients(db, employee, exclude_user_id=employee.id)
        notify_users(
            db=db,
            user_ids=recipients,
            title=f"New KYC Document: {employee.name}",
            message=f"{employee.name} uploaded «{doc_title}» for verification.",
            category="document",
            target_url=f"/employees/{employee.id}/view#documents",
            mobile_route="/(app)/documents",
            background_tasks=background_tasks,
        )
        _dispatch_approver_emails(
            db=db,
            user_ids=recipients,
            employee_name=employee.name,
            request_kind="KYC Document Upload",
            summary_line=f"Uploaded: {doc_title}",
            action_path="/documents/compliance",
            action_label="Review KYC &rarr;",
            background_tasks=background_tasks,
        )
    elif event_type in ("verified", "approved", "rejected"):
        is_rej = event_type == "rejected"
        status_word = "Rejected" if is_rej else "Verified"
        msg = f"Your document «{doc_title}» was {status_word.lower()}."
        if is_rej and rejection_reason:
            msg += f" Reason: {rejection_reason}"
        notify_user(
            db=db,
            user_id=employee.id,
            title=f"KYC Document {status_word}",
            message=msg,
            category="document",
            target_url="/my-documents",
            mobile_route="/(app)/documents",
            background_tasks=background_tasks,
        )
        if employee.email:
            import os
            from app.services.email_service import send_kyc_status_email
            base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")
            _queue_email_task(
                background_tasks,
                send_kyc_status_email,
                to_email=employee.email,
                recipient_name=employee.name,
                doc_title=doc_title,
                status="rejected" if is_rej else "verified",
                rejection_reason=rejection_reason,
                portal_url=f"{base_url}/my-documents",
            )
