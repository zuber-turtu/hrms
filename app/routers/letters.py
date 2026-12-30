import json
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, RedirectResponse, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import RoleChecker, require_auth
from app.models.audit import AuditLog
from app.models.company import Company
from app.models.document import EmployeeDocument
from app.models.employee import Employee
from app.models.letter import LetterDraft, LetterTemplate
from app.services.email_service import send_smtp_email
from app.services.letter_generator import (
    STANDARD_PLACEHOLDER_LABELS,
    apply_docx_paragraph_edits,
    build_employee_letter_context,
    convert_docx_to_pdf,
    extract_docx_paragraphs,
    extract_placeholders,
    generate_next_ref_number,
    generate_variables_guide_pdf,
    render_custom_html_to_pdf,
    render_letter_docx,
)
from app.services.notification_service import notify_user
from app.services.storage import get_storage_provider
from app.templates_config import templates
from app.utils.flash import flash_redirect
from app.utils.permissions import assert_can_manage_employee
from app.utils.timezone import get_ist_now

router = APIRouter()

allow_template_managers = RoleChecker(["super_admin", "admin", "hr_admin"])
allow_letter_issuers = RoleChecker(["super_admin", "admin", "hr_admin", "hr"])


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", (text or "").strip().lower()).strip("_")
    return slug or "letter_template"


def _load_template_bytes(template: LetterTemplate) -> bytes:
    storage = get_storage_provider()
    data = storage.get_file_bytes(template.file_path)
    if not data:
        raise HTTPException(status_code=404, detail="Template .docx file not found in storage.")
    return data


def _extract_form_placeholders(form_data: Any) -> Dict[str, str]:
    values: Dict[str, str] = {}
    for key, val in form_data.items():
        if key.startswith("ph__"):
            ph_name = key[4:]
            values[ph_name] = str(val) if val is not None else ""
    return values


def _build_final_docx_bytes(
    template_bytes: bytes,
    context: Dict[str, str],
    use_custom_body: bool,
    custom_body_payload: str,
) -> bytes:
    """Render .docx placeholders and, if paragraph edits were made, apply them directly inside the .docx."""
    docx_bytes = render_letter_docx(template_bytes, context)
    if use_custom_body and custom_body_payload.strip().startswith("["):
        try:
            edited_items = json.loads(custom_body_payload)
            if isinstance(edited_items, list):
                return apply_docx_paragraph_edits(docx_bytes, edited_items)
        except Exception:
            pass
    return docx_bytes


def _render_letter_pdf(
    template_bytes: bytes,
    context: Dict[str, str],
    use_custom_body: bool,
    custom_body_html: str,
    company: Any,
    title: str,
) -> bytes:
    """Render PDF strictly from .docx template (preserving logo/header/layout)."""
    if use_custom_body and custom_body_html.strip() and not custom_body_html.strip().startswith("["):
        return render_custom_html_to_pdf(custom_body_html, company, title=title)
    docx_bytes = _build_final_docx_bytes(template_bytes, context, use_custom_body, custom_body_html)
    return convert_docx_to_pdf(docx_bytes)


def _send_letter_emails_task(
    recipients: List[str],
    employee_name: str,
    letter_title: str,
    ref_number: str,
    pdf_filename: str,
    pdf_bytes: bytes,
    company_name: str,
) -> None:
    import html as _html

    safe_emp = _html.escape(employee_name or "")
    safe_title = _html.escape(letter_title or "")
    safe_ref = _html.escape(ref_number or "")
    safe_company = _html.escape(company_name or "")

    subject = f"{letter_title} - {company_name}" + (f" ({ref_number})" if ref_number else "")
    text_body = (
        f"Dear {employee_name},\n\n"
        f"Please find attached your official {letter_title}"
        + (f" (Reference: {ref_number})" if ref_number else "")
        + f" from {company_name}.\n\n"
        "You can also view and download this document anytime from the Employee Portal / Mobile App under Documents.\n\n"
        f"Regards,\nHR Department\n{company_name}"
    )
    html_body = f"""
    <div style="font-family: Arial, sans-serif; color: #1e293b; line-height: 1.6;">
      <p>Dear <strong>{safe_emp}</strong>,</p>
      <p>Please find attached your official <strong>{safe_title}</strong>
      {f'(Ref: <code>{safe_ref}</code>)' if ref_number else ''} from <strong>{safe_company}</strong>.</p>
      <p>A verified copy has also been saved to your <strong>Documents</strong> section in the HRMS Web Portal and Mobile App.</p>
      <p style="margin-top: 20px;">Regards,<br><strong>HR Department</strong><br>{safe_company}</p>
    </div>
    """
    for email_addr in recipients:
        ok = send_smtp_email(
            to_email=email_addr,
            subject=subject,
            text_content=text_body,
            html_content=html_body,
            attachment_bytes=pdf_bytes,
            attachment_filename=pdf_filename,
            attachment_mime_type="application/pdf",
        )
        if not ok:
            print(f"[Letter Email Error] Failed to send '{letter_title}' to {email_addr}", flush=True)


# ---------------------------------------------------------------------------
# 1. Template Management (Super Admin, Admin, HR Admin)
# ---------------------------------------------------------------------------


@router.get("/letters/templates")
async def list_letter_templates(
    request: Request,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    templates_list = (
        db.query(LetterTemplate)
        .order_by(LetterTemplate.is_active.desc(), LetterTemplate.created_at.desc())
        .all()
    )
    parsed_templates = []
    for tpl in templates_list:
        try:
            ph_list = json.loads(tpl.detected_placeholders or "[]")
        except Exception:
            ph_list = []
        parsed_templates.append({"tpl": tpl, "placeholders": ph_list})

    return templates.TemplateResponse(
        request=request,
        name="letters/templates.html",
        context={
            "user": current_user,
            "templates_data": parsed_templates,
            "placeholder_labels": STANDARD_PLACEHOLDER_LABELS,
        },
    )


@router.get("/letters/templates/variables-pdf")
async def download_variables_guide_pdf(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    company = db.query(Company).first()
    pdf_bytes = generate_variables_guide_pdf(company)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="HRMS_Letter_Variables_Guide.pdf"'},
    )


@router.get("/letters/templates/{template_id}/download")
async def download_letter_template(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    tpl = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")
    tpl_bytes = _load_template_bytes(tpl)
    safe_name = tpl.original_filename or f"{tpl.code}.docx"
    return Response(
        content=tpl_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


@router.get("/letters/templates/{template_id}/view-pdf")
async def view_letter_template_pdf(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    tpl = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")
    tpl_bytes = _load_template_bytes(tpl)
    try:
        pdf_bytes = convert_docx_to_pdf(tpl_bytes)
    except Exception as exc:
        return JSONResponse({"detail": str(exc)}, status_code=400)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{tpl.code}.pdf"'},
    )


@router.post("/letters/templates/upload")
async def upload_letter_template(
    request: Request,
    name: str = Form(...),
    ref_prefix: str = Form("HR"),
    description: Optional[str] = Form(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    clean_name = name.strip()
    if not clean_name:
        return flash_redirect("/letters/templates", "Template name is required.", "error")

    filename = file.filename or "template.docx"
    if not filename.lower().endswith(".docx"):
        return flash_redirect("/letters/templates", "Only .docx Word files are supported.", "error")

    file_bytes = await file.read()
    if not file_bytes or len(file_bytes) > 10 * 1024 * 1024:
        return flash_redirect("/letters/templates", "File is empty or exceeds 10 MB.", "error")

    try:
        placeholders = extract_placeholders(file_bytes)
    except Exception as exc:
        return flash_redirect("/letters/templates", f"Invalid .docx template: {exc}", "error")

    base_code = _slugify(clean_name)
    code = base_code
    idx = 2
    while db.query(LetterTemplate).filter(LetterTemplate.code == code).first():
        code = f"{base_code}_{idx}"
        idx += 1

    storage = get_storage_provider()
    file_url, _ = storage.upload_file(
        file_bytes,
        filename=f"{code}_{filename}",
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        folder="letter_templates",
    )

    tpl = LetterTemplate(
        name=clean_name,
        code=code,
        description=(description or "").strip() or None,
        ref_prefix=(ref_prefix or "HR").strip().upper()[:20] or "HR",
        file_path=file_url,
        original_filename=filename,
        detected_placeholders=json.dumps(placeholders),
        is_active=True,
        created_by_id=current_user.id,
    )
    db.add(tpl)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="LETTER_TEMPLATE_UPLOADED",
            entity="LetterTemplate",
            new_value=f"Uploaded letter template '{clean_name}' ({len(placeholders)} placeholders)",
        )
    )
    db.commit()
    return flash_redirect(
        "/letters/templates",
        f"Template '{clean_name}' created with {len(placeholders)} detected placeholders.",
        "success",
    )


@router.post("/letters/templates/{template_id}/replace")
async def replace_letter_template_file(
    request: Request,
    template_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    tpl = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")

    filename = file.filename or "template.docx"
    if not filename.lower().endswith(".docx"):
        return flash_redirect("/letters/templates", "Only .docx Word files are supported.", "error")

    file_bytes = await file.read()
    try:
        placeholders = extract_placeholders(file_bytes)
    except Exception as exc:
        return flash_redirect("/letters/templates", f"Invalid .docx template: {exc}", "error")

    storage = get_storage_provider()
    try:
        storage.delete_file(tpl.file_path)
    except Exception:
        pass

    file_url, _ = storage.upload_file(
        file_bytes,
        filename=f"{tpl.code}_{filename}",
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        folder="letter_templates",
    )
    tpl.file_path = file_url
    tpl.original_filename = filename
    tpl.detected_placeholders = json.dumps(placeholders)
    tpl.updated_at = get_ist_now()
    db.commit()
    return flash_redirect("/letters/templates", f"Updated .docx for '{tpl.name}'.", "success")


@router.post("/letters/templates/{template_id}/toggle")
async def toggle_letter_template(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    tpl = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")
    tpl.is_active = not tpl.is_active
    db.commit()
    state = "activated" if tpl.is_active else "deactivated"
    return flash_redirect("/letters/templates", f"Template '{tpl.name}' {state}.", "success")


@router.post("/letters/templates/{template_id}/delete")
async def delete_letter_template(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_template_managers),
):
    tpl = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")
    storage = get_storage_provider()
    try:
        storage.delete_file(tpl.file_path)
    except Exception:
        pass
    name = tpl.name
    db.delete(tpl)
    db.commit()
    return flash_redirect("/letters/templates", f"Template '{name}' deleted.", "success")


# ---------------------------------------------------------------------------
# 2. Employee Letter Builder, Drafts & Issuance (HR, HR Admin, Admin, Super Admin)
# ---------------------------------------------------------------------------


def _render_builder_response(
    request: Request,
    db: Session,
    current_user: Employee,
    employee: Employee,
    template: LetterTemplate,
    draft: Optional[LetterDraft] = None,
):
    company = db.query(Company).first()
    all_templates = (
        db.query(LetterTemplate)
        .filter(LetterTemplate.is_active.is_(True))
        .order_by(LetterTemplate.name.asc())
        .all()
    )

    ref_number = (
        draft.ref_number
        if draft and draft.ref_number
        else generate_next_ref_number(
            db,
            prefix=template.ref_prefix,
            company=company,
            employee=employee,
            template_id=template.id,
        )
    )
    context = build_employee_letter_context(db, employee, company, ref_number=ref_number)

    if draft and draft.placeholder_values:
        try:
            saved_vals = json.loads(draft.placeholder_values)
            context.update({k: str(v) for k, v in saved_vals.items()})
        except Exception:
            pass

    try:
        placeholders: List[str] = json.loads(template.detected_placeholders or "[]")
    except Exception:
        placeholders = []
    for ph in placeholders:
        context.setdefault(ph, "")

    initial_paragraphs: List[Dict[str, Any]] = []
    if draft and draft.use_custom_body and draft.custom_body_html and draft.custom_body_html.strip().startswith("["):
        try:
            initial_paragraphs = json.loads(draft.custom_body_html)
        except Exception:
            initial_paragraphs = []
    if not initial_paragraphs:
        tpl_bytes = _load_template_bytes(template)
        filled_docx = render_letter_docx(tpl_bytes, context)
        initial_paragraphs = extract_docx_paragraphs(filled_docx)

    def _clean_email(val: Optional[str]) -> str:
        s = (val or "").strip()
        return "" if s.lower() in ("", "none", "null") else s

    raw_company = _clean_email(employee.company_email)
    raw_personal = _clean_email(employee.personal_email)
    raw_login = _clean_email(employee.email)
    work_email = raw_company or (raw_login if raw_login and raw_login.lower() != raw_personal.lower() else "")
    personal_email = raw_personal or (raw_login if not work_email else "")

    return templates.TemplateResponse(
        request=request,
        name="letters/builder.html",
        context={
            "user": current_user,
            "employee": employee,
            "company": company,
            "template": template,
            "all_templates": all_templates,
            "draft": draft,
            "placeholders": placeholders,
            "placeholder_labels": STANDARD_PLACEHOLDER_LABELS,
            "context_values": context,
            "ref_number": ref_number,
            "initial_paragraphs": initial_paragraphs,
            "use_custom_body": bool(draft.use_custom_body) if draft else False,
            "work_email": work_email,
            "personal_email": personal_email,
        },
    )


@router.get("/employees/{emp_id}/letters/new")
async def new_employee_letter_builder(
    request: Request,
    emp_id: int,
    template_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    if template_id:
        template = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    else:
        template = (
            db.query(LetterTemplate)
            .filter(LetterTemplate.is_active.is_(True))
            .order_by(LetterTemplate.name.asc())
            .first()
        )

    if not template:
        return flash_redirect(
            f"/employees/{emp_id}/view",
            "No active letter templates found. Ask Admin / HR Admin to upload one under Letter Templates.",
            "error",
        )

    return _render_builder_response(request, db, current_user, employee, template, draft=None)


@router.get("/employees/{emp_id}/letters/drafts/{draft_id}")
async def edit_employee_letter_draft(
    request: Request,
    emp_id: int,
    draft_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    draft = (
        db.query(LetterDraft)
        .filter(LetterDraft.id == draft_id, LetterDraft.employee_id == emp_id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=404, detail="Draft not found.")

    template = db.query(LetterTemplate).filter(LetterTemplate.id == draft.template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found.")

    return _render_builder_response(request, db, current_user, employee, template, draft=draft)


async def _read_uploaded_edited_docx(form: Any) -> Optional[bytes]:
    upload = form.get("edited_docx_file")
    if upload is not None and hasattr(upload, "read") and getattr(upload, "filename", ""):
        fname = str(upload.filename).lower()
        if not fname.endswith(".docx"):
            raise HTTPException(status_code=400, detail="Uploaded edited file must be a .docx Word document.")
        data = await upload.read()
        if data:
            return data
    return None


@router.post("/employees/{emp_id}/letters/preview")
async def preview_employee_letter(
    request: Request,
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    form = await request.form()
    template_id = int(form.get("template_id"))
    output_format = (form.get("output_format") or "pdf").lower()
    use_custom_body = form.get("use_custom_body") in ("1", "true", "on")
    custom_body_html = str(form.get("custom_body_html") or "")
    letter_title = str(form.get("letter_title") or "Official Letter").strip()
    ref_number = str(form.get("ref_number") or "").strip()

    template = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found.")

    company = db.query(Company).first()
    context = build_employee_letter_context(db, employee, company, ref_number=ref_number)
    context.update(_extract_form_placeholders(form))
    if ref_number:
        context["ref_number"] = ref_number

    uploaded_docx_bytes = await _read_uploaded_edited_docx(form)
    safe_slug = _slugify(f"{letter_title}_{employee.name}")

    if uploaded_docx_bytes is not None:
        if output_format == "docx":
            return Response(
                content=uploaded_docx_bytes,
                media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                headers={"Content-Disposition": f'attachment; filename="{safe_slug}_edited.docx"'},
            )
        try:
            pdf_bytes = convert_docx_to_pdf(uploaded_docx_bytes)
        except Exception as exc:
            return JSONResponse({"detail": str(exc)}, status_code=400)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="{safe_slug}_draft.pdf"'},
        )

    tpl_bytes = _load_template_bytes(template)

    if output_format == "docx":
        docx_bytes = _build_final_docx_bytes(tpl_bytes, context, use_custom_body, custom_body_html)
        return Response(
            content=docx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{safe_slug}_draft.docx"'},
        )

    try:
        pdf_bytes = _render_letter_pdf(
            tpl_bytes,
            context,
            use_custom_body=use_custom_body,
            custom_body_html=custom_body_html,
            company=company,
            title=letter_title,
        )
    except Exception as exc:
        return JSONResponse({"detail": str(exc)}, status_code=400)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{safe_slug}_draft.pdf"'},
    )


@router.post("/employees/{emp_id}/letters/save-draft")
async def save_employee_letter_draft(
    request: Request,
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    form = await request.form()
    template_id = int(form.get("template_id"))
    draft_id_raw = form.get("draft_id")
    letter_title = str(form.get("letter_title") or "Official Letter").strip()
    ref_number = str(form.get("ref_number") or "").strip()
    use_custom_body = form.get("use_custom_body") in ("1", "true", "on")
    custom_body_html = str(form.get("custom_body_html") or "")
    ph_values = _extract_form_placeholders(form)
    if ref_number:
        ph_values["ref_number"] = ref_number

    draft = None
    if draft_id_raw:
        draft = (
            db.query(LetterDraft)
            .filter(LetterDraft.id == int(draft_id_raw), LetterDraft.employee_id == emp_id)
            .first()
        )

    if draft and draft.status == "draft":
        draft.title = letter_title
        draft.ref_number = ref_number
        draft.placeholder_values = json.dumps(ph_values)
        draft.use_custom_body = use_custom_body
        draft.custom_body_html = custom_body_html if use_custom_body else None
        draft.updated_at = get_ist_now()
    else:
        draft = LetterDraft(
            employee_id=emp_id,
            template_id=template_id,
            title=letter_title,
            ref_number=ref_number,
            status="draft",
            placeholder_values=json.dumps(ph_values),
            use_custom_body=use_custom_body,
            custom_body_html=custom_body_html if use_custom_body else None,
            created_by_id=current_user.id,
        )
        db.add(draft)

    db.commit()
    db.refresh(draft)
    return flash_redirect(
        f"/employees/{emp_id}/letters/drafts/{draft.id}",
        f"Draft '{letter_title}' saved (visible only to HR/Admin).",
        "success",
    )


@router.post("/employees/{emp_id}/letters/issue")
async def issue_employee_letter(
    request: Request,
    emp_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    form = await request.form()
    template_id = int(form.get("template_id"))
    draft_id_raw = form.get("draft_id")
    letter_title = str(form.get("letter_title") or "Official Letter").strip()
    ref_number = str(form.get("ref_number") or "").strip()
    use_custom_body = form.get("use_custom_body") in ("1", "true", "on")
    custom_body_html = str(form.get("custom_body_html") or "")
    ph_values = _extract_form_placeholders(form)
    if ref_number:
        ph_values["ref_number"] = ref_number

    template = db.query(LetterTemplate).filter(LetterTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found.")

    company = db.query(Company).first()
    company_name = (getattr(company, "name", None) or "Company HRMS").strip()
    context = build_employee_letter_context(db, employee, company, ref_number=ref_number)
    context.update(ph_values)

    uploaded_docx_bytes = await _read_uploaded_edited_docx(form)
    try:
        if uploaded_docx_bytes is not None:
            pdf_bytes = convert_docx_to_pdf(uploaded_docx_bytes)
        else:
            tpl_bytes = _load_template_bytes(template)
            pdf_bytes = _render_letter_pdf(
                tpl_bytes,
                context,
                use_custom_body=use_custom_body,
                custom_body_html=custom_body_html,
                company=company,
                title=letter_title,
            )
    except RuntimeError as exc:
        return flash_redirect(f"/employees/{emp_id}/letters/new?template_id={template_id}", str(exc), "error")

    safe_slug = _slugify(f"{letter_title}_{employee.name}")
    pdf_filename = f"{safe_slug}.pdf"

    # Lookup existing draft / issued record first (supports Edit & Re-issue)
    draft = None
    if draft_id_raw:
        draft = (
            db.query(LetterDraft)
            .filter(LetterDraft.id == int(draft_id_raw), LetterDraft.employee_id == emp_id)
            .first()
        )

    # 1. Save or update verified PDF in EmployeeDocument (visible on Web & Mobile)
    storage = get_storage_provider()
    file_url, _ = storage.upload_file(
        pdf_bytes,
        filename=pdf_filename,
        content_type="application/pdf",
        folder="documents",
    )

    doc_record = None
    if draft and draft.issued_document_id:
        doc_record = db.query(EmployeeDocument).filter(EmployeeDocument.id == draft.issued_document_id).first()

    if doc_record:
        try:
            storage.delete_file(doc_record.file_url)
        except Exception:
            pass
        doc_record.custom_title = f"{letter_title}" + (f" ({ref_number})" if ref_number else "")
        doc_record.file_name = pdf_filename
        doc_record.file_url = file_url
        doc_record.file_size = len(pdf_bytes)
        doc_record.mime_type = "application/pdf"
        doc_record.status = "verified"
        doc_record.uploaded_at = get_ist_now()
        doc_record.verified_by_id = current_user.id
        doc_record.verified_at = get_ist_now()
    else:
        doc_record = EmployeeDocument(
            employee_id=employee.id,
            document_type_id=None,
            custom_title=f"{letter_title}" + (f" ({ref_number})" if ref_number else ""),
            file_name=pdf_filename,
            file_url=file_url,
            file_size=len(pdf_bytes),
            mime_type="application/pdf",
            status="verified",
            uploaded_at=get_ist_now(),
            verified_by_id=current_user.id,
            verified_at=get_ist_now(),
        )
        db.add(doc_record)
    db.flush()

    # 2. Collect unique recipient emails (Work + Personal + optional extra)
    recipients: List[str] = []
    for candidate_key in ("recipient_work_email", "recipient_personal_email", "recipient_extra_email"):
        raw = str(form.get(candidate_key) or "").strip()
        if raw and "@" in raw and raw.lower() not in [r.lower() for r in recipients]:
            recipients.append(raw)

    # 3. Save/Update LetterDraft as issued
    if not draft:
        draft = LetterDraft(
            employee_id=emp_id,
            template_id=template_id,
            created_by_id=current_user.id,
        )
        db.add(draft)

    draft.title = letter_title
    draft.ref_number = ref_number
    draft.status = "issued"
    draft.placeholder_values = json.dumps(ph_values)
    draft.use_custom_body = use_custom_body
    draft.custom_body_html = custom_body_html if use_custom_body else None
    draft.issued_document_id = doc_record.id
    draft.recipient_emails = ", ".join(recipients)
    draft.issued_at = get_ist_now()

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_email=current_user.email,
            action="LETTER_ISSUED",
            entity="Employee",
            entity_id=employee.id,
            new_value=f"Issued '{letter_title}' ({ref_number}) to {employee.name}; emailed: {', '.join(recipients) or 'none'}",
        )
    )
    db.commit()

    # 4. Dispatch Email(s) & Notification in background
    if recipients:
        background_tasks.add_task(
            _send_letter_emails_task,
            recipients,
            employee.name,
            letter_title,
            ref_number,
            pdf_filename,
            pdf_bytes,
            company_name,
        )

    notify_user(
        db=db,
        user_id=employee.id,
        title=f"New Official Letter: {letter_title}",
        message=f"Your {letter_title}"
        + (f" ({ref_number})" if ref_number else "")
        + " has been issued and added to your Documents.",
        category="document",
        target_url="/my-documents",
        mobile_route="/(app)/documents",
        background_tasks=background_tasks,
    )

    email_note = f" & emailed to {', '.join(recipients)}" if recipients else ""
    return flash_redirect(
        f"/employees/{emp_id}/view?tab=documents",
        f"'{letter_title}' issued, saved to employee Documents{email_note}, and notification sent.",
        "success",
    )


@router.post("/employees/{emp_id}/letters/drafts/{draft_id}/delete")
async def delete_employee_letter_draft(
    emp_id: int,
    draft_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_letter_issuers),
):
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    assert_can_manage_employee(current_user, employee)

    draft = (
        db.query(LetterDraft)
        .filter(LetterDraft.id == draft_id, LetterDraft.employee_id == emp_id, LetterDraft.status == "draft")
        .first()
    )
    if not draft:
        raise HTTPException(status_code=404, detail="Draft not found.")
    db.delete(draft)
    db.commit()
    return flash_redirect(f"/employees/{emp_id}/view?tab=documents", "Letter draft deleted.", "success")
