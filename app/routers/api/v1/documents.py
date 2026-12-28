from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session
from typing import List, Optional
import os
import re

from app.database import get_db
from app.models.employee import Employee
from app.models.document import DocumentType, EmployeeDocument
from app.models.audit import AuditLog
from app.schemas.document import (
    DocumentTypeCreate,
    DocumentTypeUpdate,
    DocumentTypeOut,
    EmployeeDocumentOut,
    DocumentVerificationPayload,
    DocumentComplianceSummaryOut,
)
from app.dependencies import require_auth, RoleChecker
from app.services.storage import get_storage_provider
from app.services.notification_service import notify_document_event
from app.utils.timezone import get_ist_now
from app.utils.permissions import assert_can_manage_employee, can_manage_employee, can_access_subordinate

router = APIRouter(prefix="/documents", tags=["Documents & KYC"])

allow_hr_admin = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])
allow_manager_or_hr = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])


def slugify(text: str) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_-]+", "_", text)
    return text.strip("_")


def check_document_access(document: EmployeeDocument, current_user: Employee):
    if document.employee_id == current_user.id:
        return True
    if current_user.role == "super_admin" or getattr(current_user, "is_super_admin", False):
        return True
    if current_user.role not in ["admin", "hr", "hr_admin"]:
        return False
    emp = document.employee
    if not emp:
        return False
    return can_access_subordinate(current_user, emp)


# =========================================================================
# DOCUMENT TYPES (DYNAMIC FIELDS CONFIGURATION)
# =========================================================================

@router.get("/types", response_model=List[DocumentTypeOut])
async def api_list_document_types(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """List all configured document requirement fields."""
    return db.query(DocumentType).filter(DocumentType.is_active.is_(True)).order_by(DocumentType.display_order.asc()).all()


@router.post("/types", response_model=DocumentTypeOut, status_code=status.HTTP_201_CREATED)
async def api_create_document_type(
    payload: DocumentTypeCreate,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Create a new custom document requirement field."""
    code = slugify(payload.code or payload.title)
    existing = db.query(DocumentType).filter(DocumentType.code == code).first()
    if existing:
        code = f"{code}_{os.urandom(2).hex()}"

    doc_type = DocumentType(
        title=payload.title,
        code=code,
        description=payload.description,
        category=payload.category,
        is_mandatory=payload.is_mandatory,
        who_uploads=payload.who_uploads,
        allowed_extensions=payload.allowed_extensions.lower(),
        max_file_size_mb=payload.max_file_size_mb or 2,
        max_file_size_kb=payload.max_file_size_kb or ((payload.max_file_size_mb * 1024) if payload.max_file_size_mb else 2048),
        department_id=payload.department_id,
        is_active=payload.is_active,
        display_order=payload.display_order,
    )
    db.add(doc_type)
    db.commit()
    db.refresh(doc_type)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="API_CREATE_DOCUMENT_TYPE",
        entity="DocumentType",
        entity_id=doc_type.id,
        new_value=f"{doc_type.title} (Mandatory: {doc_type.is_mandatory})",
    )
    db.add(audit)
    db.commit()

    return doc_type


@router.put("/types/{type_id}", response_model=DocumentTypeOut)
async def api_update_document_type(
    type_id: int,
    payload: DocumentTypeUpdate,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Update an existing document requirement field."""
    doc_type = db.query(DocumentType).filter(DocumentType.id == type_id).first()
    if not doc_type:
        raise HTTPException(status_code=404, detail="Document type not found")

    update_data = payload.dict(exclude_unset=True)
    for k, v in update_data.items():
        setattr(doc_type, k, v)

    db.commit()
    db.refresh(doc_type)
    return doc_type


@router.delete("/types/{type_id}")
async def api_delete_document_type(
    type_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Delete a document requirement field."""
    doc_type = db.query(DocumentType).filter(DocumentType.id == type_id).first()
    if not doc_type:
        raise HTTPException(status_code=404, detail="Document type not found")

    db.delete(doc_type)
    db.commit()
    return {"message": f"Document type '{doc_type.title}' deleted successfully."}


# =========================================================================
# EMPLOYEE DOCUMENTS CRUD & UPLOAD
# =========================================================================

@router.get("/employee/{emp_id}", response_model=List[EmployeeDocumentOut])
async def api_get_employee_documents(
    emp_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Get all documents uploaded for an employee."""
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    is_self = current_user.id == emp_id
    is_hr_or_admin = current_user.role in ["super_admin", "admin", "hr", "hr_admin"] or getattr(current_user, "is_super_admin", False)

    if not is_self and (not is_hr_or_admin or not can_access_subordinate(current_user, employee)):
        raise HTTPException(status_code=403, detail="Access denied")

    docs = db.query(EmployeeDocument).filter(EmployeeDocument.employee_id == emp_id).all()
    return docs


@router.post("/employee/{emp_id}/upload", response_model=EmployeeDocumentOut, status_code=status.HTTP_201_CREATED)
async def api_upload_employee_document(
    emp_id: int,
    file: UploadFile = File(...),
    document_type_id: Optional[int] = Form(None),
    custom_title: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Upload a document for an employee (PDF, image, or document format)."""
    employee = db.query(Employee).filter(Employee.id == emp_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    is_hr = current_user.role in ["super_admin", "admin", "hr", "hr_admin"] or getattr(current_user, "is_super_admin", False)
    is_self = current_user.id == emp_id
    if not is_self and not is_hr:
        raise HTTPException(status_code=403, detail="Operation not permitted")
    if not is_self:
        assert_can_manage_employee(current_user, employee, "upload documents for")

    doc_type = None
    if document_type_id and document_type_id > 0:
        doc_type = db.query(DocumentType).filter(DocumentType.id == document_type_id).first()
        if not doc_type:
            raise HTTPException(status_code=404, detail="Invalid Document Type")
        if doc_type.who_uploads == "admin_only" and not is_hr:
            raise HTTPException(status_code=403, detail="This document can only be uploaded by HR Administration.")

    if not file.filename:
        raise HTTPException(status_code=400, detail="Empty filename")

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Empty file content")

    file_size = len(file_bytes)
    # Dynamic document size set by higher roles; defaults to 2 MB (2048 KB) if unmapped
    max_size_kb = doc_type.effective_max_kb if doc_type else 2048
    if file_size > max_size_kb * 1024:
        display_max = doc_type.formatted_max_size if doc_type else (f"{max_size_kb // 1024} MB" if max_size_kb >= 1024 else f"{max_size_kb} KB")
        raise HTTPException(status_code=400, detail=f"File exceeds maximum size of {display_max}")

    ext = os.path.splitext(file.filename)[1].lower().strip(".")
    allowed = [x.strip() for x in (doc_type.allowed_extensions if doc_type else "pdf,jpg,jpeg,png,webp,docx,doc").split(",")]
    if ext not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid file extension '.{ext}'. Allowed: {', '.join(allowed)}")

    if ext == "pdf":
        content_type = "application/pdf"
    elif ext in ["jpg", "jpeg"]:
        content_type = "image/jpeg"
    elif ext == "png":
        content_type = "image/png"
    elif ext == "webp":
        content_type = "image/webp"
    elif ext == "docx":
        content_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    elif ext == "doc":
        content_type = "application/msword"
    else:
        content_type = file.content_type or "application/octet-stream"

    storage = get_storage_provider()
    file_url, file_key = storage.upload_file(
        file_bytes,
        filename=file.filename,
        content_type=content_type,
        folder="documents",
    )

    existing_doc = None
    if doc_type:
        existing_doc = db.query(EmployeeDocument).filter(
            EmployeeDocument.employee_id == employee.id,
            EmployeeDocument.document_type_id == doc_type.id
        ).first()

    if existing_doc:
        try:
            storage.delete_file(existing_doc.file_url)
        except Exception:
            pass
        existing_doc.file_name = file.filename
        existing_doc.file_url = file_url
        existing_doc.file_size = file_size
        existing_doc.mime_type = content_type
        existing_doc.status = "verified" if is_hr else "pending"
        existing_doc.rejection_reason = None
        existing_doc.uploaded_at = get_ist_now()
        if is_hr:
            existing_doc.verified_by_id = current_user.id
            existing_doc.verified_at = get_ist_now()
        doc_record = existing_doc
    else:
        doc_record = EmployeeDocument(
            employee_id=employee.id,
            document_type_id=doc_type.id if doc_type else None,
            custom_title=custom_title.strip() if custom_title else None,
            file_name=file.filename,
            file_url=file_url,
            file_size=file_size,
            mime_type=content_type,
            status="verified" if is_hr else "pending",
            uploaded_at=get_ist_now(),
            verified_by_id=current_user.id if is_hr else None,
            verified_at=get_ist_now() if is_hr else None,
        )
        db.add(doc_record)

    db.commit()
    db.refresh(doc_record)

    audit = AuditLog(
        actor_id=current_user.id,
        actor_email=current_user.email,
        action="API_UPLOAD_DOCUMENT",
        entity="EmployeeDocument",
        entity_id=doc_record.id,
        new_value=f"{doc_record.title} for {employee.name}",
    )
    db.add(audit)
    db.commit()
    if not is_hr:
        notify_document_event(db, employee, doc_record.title, "uploaded")

    return doc_record


@router.get("/compliance-summary", response_model=DocumentComplianceSummaryOut)
async def api_compliance_summary(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Summary of company-wide document compliance rate scoped by RBAC."""
    is_super = current_user.role == "super_admin" or getattr(current_user, "is_super_admin", False)
    all_active = db.query(Employee).filter(Employee.is_active.is_(True), Employee.id != current_user.id).all()
    if is_super:
        employees = [e for e in all_active if e.role != "super_admin"]
    else:
        employees = [e for e in all_active if can_access_subordinate(current_user, e)]

    emp_ids = [e.id for e in employees]
    mandatory_types = db.query(DocumentType).filter(DocumentType.is_active.is_(True), DocumentType.is_mandatory.is_(True)).all()
    mand_count = len(mandatory_types)

    if not emp_ids:
        return {
            "total_employees": 0,
            "fully_compliant_employees": 0,
            "compliance_rate": 100.0,
            "total_documents_uploaded": 0,
            "pending_verifications": 0,
            "rejected_documents": 0,
        }

    total_uploaded = db.query(EmployeeDocument).filter(EmployeeDocument.employee_id.in_(emp_ids)).count()
    pending = db.query(EmployeeDocument).filter(EmployeeDocument.employee_id.in_(emp_ids), EmployeeDocument.status == "pending").count()
    rejected = db.query(EmployeeDocument).filter(EmployeeDocument.employee_id.in_(emp_ids), EmployeeDocument.status == "rejected").count()

    compliant_count = 0
    if mand_count == 0:
        compliant_count = len(employees)
    else:
        mand_ids = [t.id for t in mandatory_types]
        for emp in employees:
            emp_verified = db.query(EmployeeDocument).filter(
                EmployeeDocument.employee_id == emp.id,
                EmployeeDocument.status == "verified",
                EmployeeDocument.document_type_id.in_(mand_ids)
            ).count()
            if emp_verified >= mand_count:
                compliant_count += 1

    rate = round((compliant_count / len(employees) * 100), 1) if employees else 100.0

    return {
        "total_employees": len(employees),
        "fully_compliant_employees": compliant_count,
        "compliance_rate": rate,
        "total_documents_uploaded": total_uploaded,
        "pending_verifications": pending,
        "rejected_documents": rejected,
    }


@router.get("/team-progress")
async def api_team_document_progress(
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """Returns per-employee uploaded/total configured document counts scoped by RBAC."""
    is_super = current_user.role == "super_admin" or getattr(current_user, "is_super_admin", False)
    all_active = db.query(Employee).filter(Employee.is_active.is_(True), Employee.id != current_user.id).all()
    if is_super:
        employees = [e for e in all_active if e.role != "super_admin"]
    else:
        employees = [e for e in all_active if can_access_subordinate(current_user, e)]

    if not employees:
        return []

    active_types = db.query(DocumentType).filter(DocumentType.is_active.is_(True)).all()
    emp_ids = [e.id for e in employees]
    emp_docs = (
        db.query(EmployeeDocument.employee_id, EmployeeDocument.document_type_id)
        .filter(
            EmployeeDocument.employee_id.in_(emp_ids),
            EmployeeDocument.document_type_id.isnot(None),
        )
        .all()
    )

    uploaded_by_emp = {}
    for eid, dt_id in emp_docs:
        uploaded_by_emp.setdefault(eid, set()).add(dt_id)

    result = []
    for emp in employees:
        applicable_ids = {
            dt.id for dt in active_types if not dt.department_id or dt.department_id == emp.department_id
        }
        uploaded_count = len(uploaded_by_emp.get(emp.id, set()) & applicable_ids)
        result.append({
            "employee_id": emp.id,
            "uploaded": uploaded_count,
            "total": len(applicable_ids),
        })

    return result


# =========================================================================
# DOCUMENT DETAILS, DOWNLOAD & VERIFY
# =========================================================================

@router.get("/{doc_id}", response_model=EmployeeDocumentOut)
async def api_get_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Get metadata for a single document with access validation."""
    document = db.query(EmployeeDocument).filter(EmployeeDocument.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    if not check_document_access(document, current_user):
        raise HTTPException(status_code=403, detail="Access denied")

    return document


@router.get("/{doc_id}/download")
async def api_download_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Download document with access validation."""
    document = db.query(EmployeeDocument).filter(EmployeeDocument.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    if not check_document_access(document, current_user):
        raise HTTPException(status_code=403, detail="Access denied")

    storage = get_storage_provider()
    signed_url = storage.get_signed_download_url(document.file_url)
    if signed_url:
        return {"download_url": signed_url}

    file_bytes = storage.get_file_bytes(document.file_url)
    if not file_bytes:
        base_name = os.path.basename(str(document.file_url).replace("\\", "/"))
        file_bytes = storage.get_file_bytes(base_name)

    if not file_bytes:
        if document.file_url.startswith("http://") or document.file_url.startswith("https://"):
            return {"download_url": document.file_url}
        raise HTTPException(status_code=404, detail="File could not be read from storage")

    safe_filename = (document.file_name or "document.pdf").replace('"', '').replace(';', '').strip()
    return Response(
        content=file_bytes,
        media_type=document.mime_type or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@router.put("/{doc_id}/verify", response_model=EmployeeDocumentOut)
@router.post("/{doc_id}/verify", response_model=EmployeeDocumentOut)
async def api_verify_document(
    doc_id: int,
    payload: DocumentVerificationPayload,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(allow_hr_admin),
):
    """HR verify or reject an employee document."""
    document = db.query(EmployeeDocument).filter(EmployeeDocument.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    # Block self-verification
    if current_user.id == document.employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: You cannot verify or review your own documents.",
        )

    # Hierarchical Protection: lower role cannot verify documents of equal or higher role
    assert_can_manage_employee(current_user, document.employee, "verify documents for")

    if payload.status not in ["verified", "rejected", "pending"]:
        raise HTTPException(status_code=400, detail="Invalid status")

    document.status = payload.status
    document.rejection_reason = payload.rejection_reason if payload.status == "rejected" else None
    document.verified_by_id = current_user.id
    document.verified_at = get_ist_now()

    db.commit()
    db.refresh(document)
    notify_document_event(db, document.employee, document.title, payload.status, document.rejection_reason)
    return document


@router.delete("/{doc_id}")
async def api_delete_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(require_auth),
):
    """Delete an employee document."""
    document = db.query(EmployeeDocument).filter(EmployeeDocument.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    is_hr = current_user.role in ["super_admin", "admin", "hr", "hr_admin"] or getattr(current_user, "is_super_admin", False)
    is_self = current_user.id == document.employee_id
    if not is_self and not is_hr:
        raise HTTPException(status_code=403, detail="Operation not permitted")

    # Hierarchical Protection: if not self, actor must have strictly higher authority
    if not is_self:
        assert_can_manage_employee(current_user, document.employee, "delete document for")

    # Non-HR employees cannot delete verified documents or HR-issued official letters
    if not is_hr and document.status == "verified":
        raise HTTPException(
            status_code=403,
            detail="Verified or official HR-issued documents cannot be deleted.",
        )

    storage = get_storage_provider()
    try:
        storage.delete_file(document.file_url)
    except Exception:
        pass

    # Unlink any LetterDraft referencing this EmployeeDocument to avoid FK violations
    from app.models.letter import LetterDraft
    db.query(LetterDraft).filter(LetterDraft.issued_document_id == document.id).update(
        {LetterDraft.issued_document_id: None}, synchronize_session=False
    )

    db.delete(document)
    db.commit()
    return {"message": f"Document '{document.title}' deleted successfully."}
