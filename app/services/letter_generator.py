import copy
import html
import io
import os
import shutil
import subprocess
import tempfile
import threading
from typing import Any, Dict, List, Optional

from docx import Document
from docxtpl import DocxTemplate
from xhtml2pdf import pisa

from app.utils.permissions import resolve_assigned_hr
from app.utils.timezone import get_ist_now, get_ist_today

STANDARD_PLACEHOLDER_LABELS: Dict[str, str] = {
    "current_date": "Current Date",
    "ref_number": "Reference Number",
    "salutation": "Salutation",
    "employee_name": "Employee Full Name",
    "employee_first_name": "Employee First Name",
    "employee_address": "Employee Address",
    "designation": "Designation",
    "department": "Department",
    "employment_type": "Employment Type",
    "joining_date": "Joining Date",
    "last_working_day": "Last Working Day",
    "zone_name": "Operating Zone",
    "currency_symbol": "Currency Symbol",
    "gross_salary": "Gross Salary (Monthly)",
    "gross_salary_annual": "Gross Salary (Annual)",
    "basic_salary": "Basic Salary (Monthly)",
    "basic_salary_annual": "Basic Salary (Annual)",
    "hra": "HRA (Monthly)",
    "hra_annual": "HRA (Annual)",
    "special_allowance": "Special Allowance (Monthly)",
    "special_allowance_annual": "Special Allowance (Annual)",
    "net_fixed_salary": "Net Fixed Salary (Monthly)",
    "net_fixed_salary_annual": "Net Fixed Salary (Annual)",
    "retention_gratuity": "Retention / Gratuity (Monthly)",
    "retention_gratuity_annual": "Retention / Gratuity (Annual)",
    "pf_employee_contribution": "PF Contribution (Monthly)",
    "pf_employee_contribution_annual": "PF Contribution (Annual)",
    "total_deductions": "Total Deductions (Monthly)",
    "total_deductions_annual": "Total Deductions (Annual)",
    "take_home_salary": "Take-Home Salary (Monthly)",
    "take_home_salary_annual": "Take-Home Salary (Annual)",
    "probation_period_months": "Probation Period (Months)",
    "offer_acceptance_deadline": "Offer Acceptance Deadline",
    "other_departments": "Other Departments Worked In",
    "role_responsibility_1": "Key Responsibility 1",
    "role_responsibility_2": "Key Responsibility 2",
    "role_responsibility_3": "Key Responsibility 3",
    "termination_basis": "Termination Basis",
    "termination_reason": "Termination Reason",
    "accrued_benefits": "Accrued Benefits",
    "final_paycheck_date": "Final Paycheck Date",
    "company_property_list": "Company Property to Return",
    "asset_return_deadline": "Asset Return Deadline",
    "internship_duration": "Internship Duration",
    "assigned_hr_name": "Assigned HR Name",
    "assigned_hr_designation": "Assigned HR Designation",
    "assigned_hr_phone": "Assigned HR Phone",
    "assigned_hr_email": "Assigned HR Email",
    "company_name": "Company Name",
    "company_address": "Company Address",
    "company_phone": "Company Phone",
    "company_email": "Company Support Email",
    "company_website": "Company Website",
}


def _fmt_indian_int(val: int) -> str:
    s = str(abs(val))
    if len(s) <= 3:
        res = s
    else:
        last3 = s[-3:]
        rest = s[:-3]
        groups = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        res = ",".join(groups) + "," + last3
    return f"-{res}" if val < 0 else res


def _fmt_money(amount: float, indian: bool = True) -> str:
    if indian:
        return _fmt_indian_int(int(round(amount)))
    return f"{amount:,.2f}"


def generate_next_ref_number(
    db,
    prefix: str = "EMP",
    company: Any = None,
    employee: Any = None,
    template_id: Optional[int] = None,
) -> str:
    """
    Generate dynamic sequential reference number:
    {COMPANY_PREFIX}/HR/{TEMPLATE_CODE}/{YYYY}/{ZONE_CODE}/{SEQ:02d}
    Example: TU/HR/EMP/2026/BLR/04
    """
    import datetime
    from app.models.company import Company
    from app.models.letter import LetterDraft

    if company is None:
        company = db.query(Company).first()

    company_prefix = (getattr(company, "employee_id_prefix", None) or "").strip().upper() or "HR"
    tpl_code = (prefix or "EMP").strip().upper()
    year = get_ist_now().year
    zone_code = (
        employee.zone.code.strip().upper()
        if employee is not None and getattr(employee, "zone", None) and employee.zone.code
        else "HQ"
    )

    year_start = datetime.datetime(year, 1, 1)
    year_end = datetime.datetime(year + 1, 1, 1)
    q = db.query(LetterDraft).filter(
        LetterDraft.status == "issued",
        LetterDraft.issued_at >= year_start,
        LetterDraft.issued_at < year_end,
    )
    if template_id is not None:
        q = q.filter(LetterDraft.template_id == template_id)
    seq = q.count() + 1

    return f"{company_prefix}/HR/{tpl_code}/{year}/{zone_code}/{seq:02d}"


def build_employee_letter_context(
    db,
    employee: Any,
    company: Any,
    ref_number: str = "",
) -> Dict[str, str]:
    """Build complete placeholder dictionary from HRMS employee, salary, HR, and company data."""
    profile = getattr(employee, "profile", None)
    salary = getattr(employee, "salary_structure", None)
    assigned_hr = resolve_assigned_hr(db, employee)

    full_name = (employee.name or "").strip()
    first_name = full_name.split()[0] if full_name else ""

    gender = (getattr(profile, "gender", None) or "").strip().lower()
    if gender in ("male", "m"):
        salutation = "Mr."
    elif gender in ("female", "f"):
        salutation = "Ms."
    else:
        salutation = "Mr./Ms."

    def _clean_str(val: Any) -> str:
        if val is None:
            return ""
        s = str(val).strip()
        return "" if s.lower() in ("", "none", "null") else s

    addr_parts = [
        _clean_str(getattr(profile, "home_address", None)),
        _clean_str(getattr(profile, "city", None)),
        _clean_str(getattr(profile, "state", None)),
        _clean_str(getattr(profile, "country", None)),
    ]
    employee_address = ", ".join([p for p in addr_parts if p]) or "On File"

    basic = float(getattr(salary, "base_salary", 0.0) or 0.0)
    hra = float(getattr(salary, "hra", 0.0) or 0.0)
    special = float(getattr(salary, "custom_allowances", 0.0) or 0.0)
    net_fixed = basic + hra + special
    gratuity = float(round(basic * 15.0 / 312.0)) if basic > 0 else 0.0
    gross_ctc = net_fixed + gratuity
    pf = float(getattr(salary, "pf_deduction", 0.0) or 0.0)
    tax = float(getattr(salary, "tax_deduction", 0.0) or 0.0)
    total_ded = pf + tax
    take_home = max(0.0, net_fixed - total_ded)

    currency_symbol = (getattr(company, "currency_symbol", None) or "Rs.").strip()
    currency_code = (getattr(company, "currency_code", None) or "INR").strip().upper()
    is_indian = currency_code == "INR" or currency_symbol in ("₹", "Rs.", "Rs", "INR")
    today_str = get_ist_today().strftime("%d %b %Y")
    joining_str = employee.joining_date.strftime("%d %b %Y") if employee.joining_date else ""
    leaving_str = employee.leaving_date.strftime("%d %b %Y") if getattr(employee, "leaving_date", None) else ""

    hr_name = getattr(assigned_hr, "name", None) or "HR Department"
    hr_desig = (
        assigned_hr.designation.title
        if assigned_hr and getattr(assigned_hr, "designation", None)
        else "Human Resources"
    )
    hr_phone = (
        _clean_str(assigned_hr.profile.phone_number)
        if assigned_hr and getattr(assigned_hr, "profile", None)
        else ""
    ) or _clean_str(getattr(company, "phone", None))
    hr_email = (
        _clean_str(getattr(assigned_hr, "company_email", None))
        or _clean_str(getattr(assigned_hr, "email", None))
        or _clean_str(getattr(company, "support_email", None))
    )

    return {
        "current_date": today_str,
        "ref_number": ref_number or "",
        "salutation": salutation,
        "employee_name": full_name,
        "employee_first_name": first_name,
        "employee_address": employee_address,
        "designation": employee.designation.title if getattr(employee, "designation", None) else "",
        "department": employee.department.name if getattr(employee, "department", None) else "",
        "employment_type": "Full-Time" if employee.role != "intern" else "Internship",
        "joining_date": joining_str,
        "last_working_day": leaving_str,
        "zone_name": employee.zone.name if getattr(employee, "zone", None) else "Head Office",
        "currency_symbol": currency_symbol,
        "gross_salary": _fmt_money(gross_ctc, is_indian),
        "gross_salary_annual": _fmt_money(gross_ctc * 12, is_indian),
        "basic_salary": _fmt_money(basic, is_indian),
        "basic_salary_annual": _fmt_money(basic * 12, is_indian),
        "hra": _fmt_money(hra, is_indian),
        "hra_annual": _fmt_money(hra * 12, is_indian),
        "special_allowance": _fmt_money(special, is_indian),
        "special_allowance_annual": _fmt_money(special * 12, is_indian),
        "net_fixed_salary": _fmt_money(net_fixed, is_indian),
        "net_fixed_salary_annual": _fmt_money(net_fixed * 12, is_indian),
        "retention_gratuity": _fmt_money(gratuity, is_indian),
        "retention_gratuity_annual": _fmt_money(gratuity * 12, is_indian),
        "pf_employee_contribution": _fmt_money(pf, is_indian),
        "pf_employee_contribution_annual": _fmt_money(pf * 12, is_indian),
        "total_deductions": _fmt_money(total_ded, is_indian),
        "total_deductions_annual": _fmt_money(total_ded * 12, is_indian),
        "take_home_salary": _fmt_money(take_home, is_indian),
        "take_home_salary_annual": _fmt_money(take_home * 12, is_indian),
        "probation_period_months": "6",
        "offer_acceptance_deadline": "",
        "other_departments": "N/A",
        "role_responsibility_1": "",
        "role_responsibility_2": "",
        "role_responsibility_3": "",
        "termination_basis": "",
        "termination_reason": "",
        "accrued_benefits": "",
        "final_paycheck_date": "",
        "company_property_list": "",
        "asset_return_deadline": "",
        "internship_duration": "3 Months",
        "assigned_hr_name": hr_name,
        "assigned_hr_designation": hr_desig,
        "assigned_hr_phone": hr_phone,
        "assigned_hr_email": hr_email,
        "company_name": (getattr(company, "name", None) or "").strip(),
        "company_address": (getattr(company, "address", None) or "").strip(),
        "company_phone": (getattr(company, "phone", None) or "").strip(),
        "company_email": (getattr(company, "support_email", None) or "").strip(),
        "company_website": (getattr(company, "website", None) or "").strip(),
    }


def extract_placeholders(template_bytes: bytes) -> List[str]:
    """Return sorted list of undeclared {{ placeholder }} variables inside a .docx template."""
    doc = DocxTemplate(io.BytesIO(template_bytes))
    vars_set = doc.get_undeclared_template_variables()
    ordered_keys = list(STANDARD_PLACEHOLDER_LABELS.keys())
    known = [k for k in ordered_keys if k in vars_set]
    custom = sorted([v for v in vars_set if v not in STANDARD_PLACEHOLDER_LABELS])
    return known + custom


def render_letter_docx(template_bytes: bytes, context: Dict[str, Any]) -> bytes:
    """Fill a .docx template with context values using docxtpl and return rendered .docx bytes."""
    doc = DocxTemplate(io.BytesIO(template_bytes))
    doc.render(context)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def extract_docx_body_html(docx_bytes: bytes) -> str:
    """Extract filled .docx paragraphs & tables into clean HTML for the optional In-Browser Editor."""
    doc = Document(io.BytesIO(docx_bytes))
    parts: List[str] = []

    for block in doc.element.body:
        tag = block.tag.rsplit("}", 1)[-1]
        if tag == "p":
            para = next((p for p in doc.paragraphs if p._p is block), None)
            if para is not None:
                text = para.text.strip()
                if not text:
                    continue
                escaped = html.escape(text).replace("\n", "<br>")
                style_name = (para.style.name or "").lower() if para.style else ""
                if "heading" in style_name or "title" in style_name:
                    parts.append(f"<h3 style='margin: 10px 0 6px 0; color: #0f172a;'>{escaped}</h3>")
                elif "list" in style_name or text.startswith("•") or text.startswith("- "):
                    clean_item = html.escape(text.lstrip("•- ").strip())
                    parts.append(f"<p style='margin: 4px 0 4px 16px;'>• {clean_item}</p>")
                else:
                    parts.append(f"<p style='margin: 6px 0; line-height: 1.55;'>{escaped}</p>")
        elif tag == "tbl":
            tbl = next((t for t in doc.tables if t._tbl is block), None)
            if tbl is not None:
                rows_html = []
                for idx, row in enumerate(tbl.rows):
                    cell_tag = "th" if idx == 0 else "td"
                    bg = "background-color: #f1f5f9; font-weight: bold;" if idx == 0 else ""
                    cells = "".join(
                        f"<{cell_tag} style='border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; {bg}'>"
                        f"{html.escape(cell.text.strip())}</{cell_tag}>"
                        for cell in row.cells
                    )
                    rows_html.append(f"<tr>{cells}</tr>")
                parts.append(
                    "<table style='width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 12px;'>"
                    + "".join(rows_html)
                    + "</table>"
                )
    return "\n".join(parts)


def _run_has_media(run: Any) -> bool:
    """Return True if a run contains embedded images, drawings, shapes, or VML objects."""
    try:
        for el in run._element.iter():
            tag = el.tag
            if tag.endswith(("}drawing", "}pict", "}AlternateContent", "}object")):
                return True
    except Exception:
        pass
    return False


def _para_is_bullet(para: Any) -> bool:
    """Return True if a paragraph has a Word list style or XML <w:numPr> bullet/numbering."""
    try:
        style_name = (para.style.name or "").lower() if para.style else ""
        if "list" in style_name or "bullet" in style_name:
            return True
        pPr = para._element.pPr
        if pPr is not None:
            for child in pPr:
                if child.tag.endswith("}numPr"):
                    return True
    except Exception:
        pass
    return False


def _get_numpr_element(para: Any) -> Any:
    try:
        pPr = para._element.pPr
        if pPr is not None:
            for child in pPr:
                if child.tag.endswith("}numPr"):
                    return child
    except Exception:
        pass
    return None


def _apply_bullet_to_para(para: Any, anchor_para: Any, doc: Any) -> None:
    """Apply Word bullet formatting via <w:numPr> from anchor/template, or fallback to List Bullet style."""
    src_numpr = _get_numpr_element(anchor_para) if anchor_para is not None else None
    if src_numpr is None:
        for p in doc.paragraphs:
            src_numpr = _get_numpr_element(p)
            if src_numpr is not None:
                break
    if src_numpr is not None:
        pPr = para._element.get_or_add_pPr()
        for existing in list(pPr):
            if existing.tag.endswith("}numPr"):
                pPr.remove(existing)
        pPr.append(copy.deepcopy(src_numpr))
        return
    try:
        para.style = "List Bullet"
    except Exception:
        pass


def _remove_bullet_from_para(para: Any) -> None:
    try:
        pPr = para._element.pPr
        if pPr is not None:
            for existing in list(pPr):
                if existing.tag.endswith("}numPr"):
                    pPr.remove(existing)
        if para.style and ("list" in (para.style.name or "").lower() or "bullet" in (para.style.name or "").lower()):
            para.style = "Normal"
    except Exception:
        pass


def _para_has_media(para: Any) -> bool:
    """Return True if a paragraph contains any embedded image/drawing/shape."""
    try:
        for el in para._element.iter():
            tag = el.tag
            if tag.endswith(("}drawing", "}pict", "}AlternateContent", "}object")):
                return True
    except Exception:
        pass
    return False


def _extract_para_runs(para: Any) -> List[Dict[str, Any]]:
    """Extract paragraph runs merging adjacent runs with identical bold/italic/underline flags."""
    merged: List[Dict[str, Any]] = []
    for run in para.runs:
        txt = run.text or ""
        if not txt:
            continue
        b = bool(run.bold)
        i = bool(run.italic)
        u = bool(run.underline)
        if (
            merged
            and merged[-1]["bold"] == b
            and merged[-1]["italic"] == i
            and merged[-1]["underline"] == u
        ):
            merged[-1]["text"] += txt
        else:
            merged.append({"text": txt, "bold": b, "italic": i, "underline": u})
    return merged


def _extract_cell_runs(cell: Any) -> List[Dict[str, Any]]:
    """Extract merged runs across paragraphs inside a table cell (preserving line breaks)."""
    merged: List[Dict[str, Any]] = []
    for p_i, para in enumerate(cell.paragraphs):
        if p_i > 0:
            merged.append({"text": "\n", "bold": False, "italic": False, "underline": False})
        for seg in _extract_para_runs(para):
            if (
                merged
                and merged[-1]["text"] != "\n"
                and merged[-1]["bold"] == seg["bold"]
                and merged[-1]["italic"] == seg["italic"]
                and merged[-1]["underline"] == seg["underline"]
            ):
                merged[-1]["text"] += seg["text"]
            else:
                merged.append(dict(seg))
    return merged


def extract_docx_paragraphs(docx_bytes: bytes) -> List[Dict[str, Any]]:
    """Extract all body paragraphs and tables in exact document order with inline formatting."""
    doc = Document(io.BytesIO(docx_bytes))
    blocks: List[Dict[str, Any]] = []
    p_idx = 0
    t_idx = 0
    para_map = {p._p: p for p in doc.paragraphs}
    tbl_map = {t._tbl: t for t in doc.tables}

    for child in doc.element.body:
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p" and child in para_map:
            para = para_map[child]
            blocks.append(
                {
                    "type": "paragraph",
                    "idx": p_idx,
                    "text": para.text,
                    "runs": _extract_para_runs(para),
                    "has_media": _para_has_media(para),
                    "is_bullet": _para_is_bullet(para),
                }
            )
            p_idx += 1
        elif tag == "tbl" and child in tbl_map:
            tbl = tbl_map[child]
            rows_data = []
            for row in tbl.rows:
                row_cells = []
                for cell in row.cells:
                    row_cells.append(
                        {
                            "text": cell.text,
                            "runs": _extract_cell_runs(cell),
                            "has_media": any(_para_has_media(p) for p in cell.paragraphs),
                        }
                    )
                rows_data.append(row_cells)
            blocks.append(
                {
                    "type": "table",
                    "tbl_idx": t_idx,
                    "rows": rows_data,
                }
            )
            t_idx += 1

    return blocks


def _get_base_run(para: Any) -> Any:
    """Return the first non-empty run in a paragraph (fallback to first run) to preserve real Word font."""
    if not para or not para.runs:
        return None
    for run in para.runs:
        if (run.text or "").strip():
            return run
    return para.runs[0]


def _copy_font_only(src_run: Any, dst_run: Any) -> None:
    """Copy font family, size, and color without overriding bold/italic/underline."""
    if src_run is None or dst_run is None:
        return
    try:
        if src_run.font.name:
            dst_run.font.name = src_run.font.name
        if src_run.font.size:
            dst_run.font.size = src_run.font.size
        if src_run.font.color and src_run.font.color.rgb:
            dst_run.font.color.rgb = src_run.font.color.rgb
    except Exception:
        pass


def _copy_run_style(src_run: Any, dst_run: Any) -> None:
    _copy_font_only(src_run, dst_run)
    if src_run is None or dst_run is None:
        return
    try:
        dst_run.bold = src_run.bold
        dst_run.italic = src_run.italic
        dst_run.underline = src_run.underline
    except Exception:
        pass


def _rebuild_para_runs(para: Any, segments: List[Dict[str, Any]], base_run: Any) -> None:
    """Replace text runs with formatted segments while preserving embedded media/logo runs and base Word font."""
    for r in list(para.runs):
        if _run_has_media(r):
            continue
        r._element.getparent().remove(r._element)
    for seg in segments:
        txt = str(seg.get("text") or "")
        if not txt:
            continue
        new_run = para.add_run(txt)
        _copy_font_only(base_run, new_run)
        if seg.get("bold") is not None:
            new_run.bold = bool(seg.get("bold"))
        elif base_run is not None:
            new_run.bold = base_run.bold
        if seg.get("italic") is not None:
            new_run.italic = bool(seg.get("italic"))
        elif base_run is not None:
            new_run.italic = base_run.italic
        if seg.get("underline") is not None:
            new_run.underline = bool(seg.get("underline"))
        elif base_run is not None:
            new_run.underline = base_run.underline


def apply_docx_paragraph_edits(docx_bytes: bytes, edited_items: List[Dict[str, Any]]) -> bytes:
    """
    Apply paragraph text/formatting edits, deletions, and inserted lines directly into the .docx body
    while preserving 100% of headers, footers, logos, borders, margins, tables, and Word fonts.
    """
    doc = Document(io.BytesIO(docx_bytes))
    orig_paras = list(doc.paragraphs)
    orig_tables = list(doc.tables)

    para_items = [it for it in edited_items if it.get("type", "paragraph") == "paragraph"]
    table_items = [it for it in edited_items if it.get("type") == "table"]

    kept_orig_indices = {
        int(item["idx"])
        for item in para_items
        if item.get("idx") is not None and not item.get("deleted")
    }

    # 1. Update modified paragraphs (leave unchanged ones 100% untouched to keep original XML & hyperlinks)
    for item in para_items:
        idx = item.get("idx")
        if idx is None or item.get("deleted"):
            continue
        idx = int(idx)
        if 0 <= idx < len(orig_paras):
            para = orig_paras[idx]
            if _para_has_media(para) and not para.text.strip():
                continue
            want_bullet = item.get("is_bullet")
            if want_bullet is True and not _para_is_bullet(para):
                _apply_bullet_to_para(para, None, doc)
            elif want_bullet is False and _para_is_bullet(para):
                _remove_bullet_from_para(para)

            new_runs = item.get("runs")
            if isinstance(new_runs, list):
                orig_runs = _extract_para_runs(para)
                if new_runs == orig_runs:
                    continue
                base_run = _get_base_run(para)
                _rebuild_para_runs(para, new_runs, base_run)
            else:
                new_text = str(item.get("text") or "")
                if new_text != para.text:
                    base_run = _get_base_run(para)
                    _rebuild_para_runs(para, [{"text": new_text, "bold": None, "italic": None, "underline": None}], base_run)

    # 2. Update modified table cells in-place (preserving borders, widths, shading & fonts)
    for t_item in table_items:
        t_idx = t_item.get("tbl_idx")
        if t_idx is None:
            continue
        t_idx = int(t_idx)
        if not (0 <= t_idx < len(orig_tables)):
            continue
        tbl = orig_tables[t_idx]
        rows_data = t_item.get("rows") or []
        for r_i, row_data in enumerate(rows_data):
            if r_i >= len(tbl.rows):
                break
            row = tbl.rows[r_i]
            for c_i, cell_data in enumerate(row_data):
                if c_i >= len(row.cells):
                    break
                cell = row.cells[c_i]
                if any(_para_has_media(p) for p in cell.paragraphs) and not cell.text.strip():
                    continue
                orig_cell_runs = _extract_cell_runs(cell)
                new_cell_runs = cell_data.get("runs")
                if isinstance(new_cell_runs, list):
                    if new_cell_runs == orig_cell_runs:
                        continue
                    target_p = cell.paragraphs[0]
                    base_run = _get_base_run(target_p)
                    for extra_p in list(cell.paragraphs[1:]):
                        if _para_has_media(extra_p):
                            continue
                        el = extra_p._element
                        if el.getparent() is not None:
                            el.getparent().remove(el)
                    _rebuild_para_runs(target_p, new_cell_runs, base_run)
                else:
                    new_cell_text = str(cell_data.get("text") or "")
                    if new_cell_text != cell.text:
                        target_p = cell.paragraphs[0]
                        base_run = _get_base_run(target_p)
                        _rebuild_para_runs(
                            target_p,
                            [{"text": new_cell_text, "bold": None, "italic": None, "underline": None}],
                            base_run,
                        )

    # 3. Insert new lines right after their preceding original paragraph
    last_anchor_idx = -1
    for item in para_items:
        if item.get("deleted"):
            continue
        idx = item.get("idx")
        if idx is not None:
            last_anchor_idx = int(idx)
            continue
        new_runs = item.get("runs")
        new_text = str(item.get("text") or "").rstrip("\r\n")

        anchor_para = orig_paras[last_anchor_idx] if 0 <= last_anchor_idx < len(orig_paras) else None
        base_run = _get_base_run(anchor_para) if anchor_para is not None else None
        if anchor_para is not None:
            next_para = None
            for cand_idx in range(last_anchor_idx + 1, len(orig_paras)):
                next_para = orig_paras[cand_idx]
                break
            if next_para is not None:
                inserted = next_para.insert_paragraph_before("")
            else:
                inserted = doc.add_paragraph("")
            inserted.style = anchor_para.style
            inserted.alignment = anchor_para.alignment
            want_bullet = item.get("is_bullet")
            if want_bullet is True or (want_bullet is None and _para_is_bullet(anchor_para)):
                _apply_bullet_to_para(inserted, anchor_para, doc)
            elif want_bullet is False:
                _remove_bullet_from_para(inserted)
            if isinstance(new_runs, list) and any((r.get("text") or "") for r in new_runs):
                _rebuild_para_runs(inserted, new_runs, base_run)
            elif new_text:
                run = inserted.add_run(new_text)
                _copy_font_only(base_run, run)
        else:
            p = doc.add_paragraph("")
            if item.get("is_bullet"):
                _apply_bullet_to_para(p, None, doc)
            if isinstance(new_runs, list) and any((r.get("text") or "") for r in new_runs):
                _rebuild_para_runs(p, new_runs, None)
            elif new_text:
                p.add_run(new_text)

    # 4. Remove deleted paragraphs (never delete paragraphs containing embedded logos/drawings)
    for item in para_items:
        if item.get("deleted") and item.get("idx") is not None:
            idx = int(item["idx"])
            if 0 <= idx < len(orig_paras) and idx not in kept_orig_indices:
                if _para_has_media(orig_paras[idx]):
                    continue
                el = orig_paras[idx]._element
                if el.getparent() is not None:
                    el.getparent().remove(el)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def _find_soffice_executable() -> Optional[str]:
    on_path = shutil.which("soffice") or shutil.which("libreoffice")
    if on_path:
        return on_path
    win_candidates = [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ]
    for path in win_candidates:
        if os.path.exists(path):
            return path
    return None


_WORD_COM_LOCK = threading.Lock()


def convert_docx_to_pdf(docx_bytes: bytes) -> bytes:
    """Convert .docx bytes to PDF via LibreOffice headless (or serialized Word COM on Windows)."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
        in_path = os.path.abspath(os.path.join(tmpdir, "letter.docx"))
        out_path = os.path.abspath(os.path.join(tmpdir, "letter.pdf"))
        with open(in_path, "wb") as f:
            f.write(docx_bytes)

        soffice = _find_soffice_executable()
        if soffice:
            proc = subprocess.run(
                [soffice, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, in_path],
                capture_output=True,
                text=True,
                timeout=45,
            )
            if proc.returncode == 0 and os.path.exists(out_path):
                with open(out_path, "rb") as pdf_file:
                    return pdf_file.read()
            raise RuntimeError(f"LibreOffice conversion failed: {proc.stderr or proc.stdout}")

        if os.name == "nt":
            with _WORD_COM_LOCK:
                co_initialized = False
                word_app = None
                word_doc = None
                try:
                    import pythoncom
                    import win32com.client

                    pythoncom.CoInitialize()
                    co_initialized = True
                    word_app = win32com.client.DispatchEx("Word.Application")
                    word_app.Visible = False
                    word_app.DisplayAlerts = 0
                    word_doc = word_app.Documents.Open(in_path, ReadOnly=True)
                    word_doc.SaveAs(out_path, FileFormat=17)
                    word_doc.Close(False)
                    word_doc = None
                    if os.path.exists(out_path):
                        with open(out_path, "rb") as pdf_file:
                            return pdf_file.read()
                    raise RuntimeError("Microsoft Word did not produce a PDF output file.")
                except ImportError:
                    pass
                except Exception as word_err:
                    raise RuntimeError(f"Microsoft Word .docx to PDF conversion failed: {word_err}") from word_err
                finally:
                    if word_doc is not None:
                        try:
                            word_doc.Close(False)
                        except Exception:
                            pass
                    if word_app is not None:
                        try:
                            word_app.Quit(False)
                        except Exception:
                            pass
                    if co_initialized:
                        try:
                            pythoncom.CoUninitialize()
                        except Exception:
                            pass

        raise RuntimeError(
            "LibreOffice (soffice) or Microsoft Word is required for direct .docx to PDF conversion. "
            "You can still download the filled DOCX or use 'Edit Letter Body in Browser' to export PDF."
        )


def render_custom_html_to_pdf(body_html: str, company: Any, title: str = "Official Letter") -> bytes:
    """Wrap edited body HTML in the Company Letterhead and render PDF via xhtml2pdf."""
    comp_name = html.escape(getattr(company, "name", None) or "Company HRMS")
    comp_tagline = html.escape(getattr(company, "tagline", None) or "")
    comp_addr = html.escape(getattr(company, "address", None) or "")
    comp_phone = html.escape(getattr(company, "phone", None) or "")
    comp_web = html.escape(getattr(company, "website", None) or "")
    comp_email = html.escape(getattr(company, "support_email", None) or "")

    meta_items = [x for x in [comp_phone, comp_email, comp_web] if x]
    meta_line = " | ".join(meta_items)

    full_html = f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>{html.escape(title)}</title>
<style>
  @page {{
    size: A4;
    margin: 22mm 18mm 20mm 18mm;
  }}
  body {{
    font-family: Helvetica, Arial, sans-serif;
    font-size: 11pt;
    color: #1e293b;
    line-height: 1.5;
  }}
  .letterhead {{
    border-bottom: 2px solid #0f766e;
    padding-bottom: 10px;
    margin-bottom: 18px;
  }}
  .company-title {{
    font-size: 18pt;
    font-weight: bold;
    color: #0f766e;
    margin: 0;
  }}
  .company-tagline {{
    font-size: 9pt;
    color: #64748b;
    margin: 2px 0 4px 0;
  }}
  .company-contact {{
    font-size: 8.5pt;
    color: #475569;
    margin: 0;
  }}
  .doc-title {{
    text-align: center;
    font-size: 13pt;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #0f172a;
    margin: 8px 0 16px 0;
  }}
  .letter-body {{
    font-size: 10.5pt;
  }}
  .footer-bar {{
    margin-top: 28px;
    border-top: 1px solid #cbd5e1;
    padding-top: 8px;
    font-size: 8pt;
    color: #64748b;
    text-align: center;
  }}
</style>
</head>
<body>
  <div class="letterhead">
    <p class="company-title">{comp_name}</p>
    {f'<p class="company-tagline">{comp_tagline}</p>' if comp_tagline else ''}
    {f'<p class="company-contact">{comp_addr}</p>' if comp_addr else ''}
    {f'<p class="company-contact">{meta_line}</p>' if meta_line else ''}
  </div>
  <div class="doc-title">{html.escape(title)}</div>
  <div class="letter-body">{body_html}</div>
  <div class="footer-bar">{comp_name} {f'• {comp_web}' if comp_web else ''} {f'• {comp_email}' if comp_email else ''}</div>
</body>
</html>"""

    out = io.BytesIO()
    status = pisa.CreatePDF(io.StringIO(full_html), dest=out)
    if status.err:
        raise RuntimeError("Failed to generate PDF from edited letter content.")
    return out.getvalue()


def generate_variables_guide_pdf(company: Any) -> bytes:
    """Generate a downloadable PDF reference listing all HRMS letter template variables."""
    rows_html = []
    for idx, (var_key, var_label) in enumerate(STANDARD_PLACEHOLDER_LABELS.items(), start=1):
        bg = "background-color: #f8fafc;" if idx % 2 == 0 else ""
        rows_html.append(
            f"<tr style='{bg}'>"
            f"<td style='border: 1px solid #cbd5e1; padding: 5px 8px; width: 32px; color: #64748b;'>{idx}</td>"
            f"<td style='border: 1px solid #cbd5e1; padding: 5px 8px;'>{html.escape(var_label)}</td>"
            f"<td style='border: 1px solid #cbd5e1; padding: 5px 8px; font-family: Courier, monospace; color: #0f766e; font-weight: bold;'>"
            f"{{{{ {html.escape(var_key)} }}}}</td>"
            f"</tr>"
        )

    body_html = (
        "<p style='margin-bottom: 10px;'>Use any of the variables below inside your Word <strong>.docx</strong> "
        "letter templates. When HR generates a letter for an employee, HRMS automatically populates these values "
        "and lets HR customize them before issuing.</p>"
        "<p style='margin-bottom: 12px; color: #475569; font-size: 9.5pt;'>"
        "<strong>Custom Variables:</strong> You can also type any custom tag like "
        "<code>{{ custom_clause }}</code> in your .docx file—HRMS will automatically detect it and display an editable input box.</p>"
        "<table style='width: 100%; border-collapse: collapse; font-size: 9.5pt;'>"
        "<thead><tr>"
        "<th style='border: 1px solid #cbd5e1; padding: 6px 8px; background-color: #0f766e; color: #ffffff; text-align: left;'>#</th>"
        "<th style='border: 1px solid #cbd5e1; padding: 6px 8px; background-color: #0f766e; color: #ffffff; text-align: left;'>Field Description</th>"
        "<th style='border: 1px solid #cbd5e1; padding: 6px 8px; background-color: #0f766e; color: #ffffff; text-align: left;'>Template Variable</th>"
        "</tr></thead>"
        f"<tbody>{''.join(rows_html)}</tbody>"
        "</table>"
    )
    return render_custom_html_to_pdf(body_html, company, title="HRMS Letter Template Variables Guide")
