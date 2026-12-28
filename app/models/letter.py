from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, ForeignKey
from sqlalchemy.orm import relationship as orm_relationship
from app.database import Base
from app.utils.timezone import get_ist_now


class LetterTemplate(Base):
    """
    Uploaded .docx letter templates (Offer, Relieving, Experience, Termination, Internship, etc.)
    with auto-detected {{ placeholder }} variables.
    """
    __tablename__ = "letter_templates"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    code = Column(String(120), unique=True, index=True, nullable=False)
    description = Column(Text, nullable=True)
    ref_prefix = Column(String(40), default="HR", nullable=False)

    # Stored template file metadata
    file_path = Column(String(1000), nullable=False)
    original_filename = Column(String(300), nullable=False)
    detected_placeholders = Column(Text, default="[]")  # JSON list of placeholder names

    is_active = Column(Boolean, default=True, index=True)
    created_by_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    created_at = Column(DateTime, default=get_ist_now)
    updated_at = Column(DateTime, default=get_ist_now, onupdate=get_ist_now)

    created_by = orm_relationship("Employee", foreign_keys=[created_by_id])
    drafts = orm_relationship("LetterDraft", back_populates="template", cascade="all, delete-orphan")


class LetterDraft(Base):
    """
    Saved letter drafts and issuance records per employee.
    Drafts are visible only to HR / HR Admin / Admin / Super Admin until Finalized & Issued.
    """
    __tablename__ = "letter_drafts"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), index=True, nullable=False)
    template_id = Column(Integer, ForeignKey("letter_templates.id"), index=True, nullable=False)

    title = Column(String(255), nullable=False)
    ref_number = Column(String(100), nullable=True)
    status = Column(String(30), default="draft", index=True)  # "draft" | "issued"

    # Serialized JSON dict of placeholder values
    placeholder_values = Column(Text, default="{}")

    # Optional in-browser rich-text body override
    use_custom_body = Column(Boolean, default=False)
    custom_body_html = Column(Text, nullable=True)

    # Issuance metadata
    issued_document_id = Column(Integer, ForeignKey("employee_documents.id"), nullable=True)
    recipient_emails = Column(String(500), nullable=True)

    created_by_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    created_at = Column(DateTime, default=get_ist_now)
    updated_at = Column(DateTime, default=get_ist_now, onupdate=get_ist_now)
    issued_at = Column(DateTime, nullable=True)

    employee = orm_relationship("Employee", foreign_keys=[employee_id], backref="letter_drafts")
    template = orm_relationship("LetterTemplate", back_populates="drafts")
    issued_document = orm_relationship("EmployeeDocument", foreign_keys=[issued_document_id])
    created_by = orm_relationship("Employee", foreign_keys=[created_by_id])
