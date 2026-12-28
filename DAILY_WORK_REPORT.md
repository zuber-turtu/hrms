# 📋 8-to-9 Day Engineering Work & Milestone Report
**Reporting Period:** November 17, 2026 – November 27, 2026  
**System:** Company HRMS (FastAPI Backend + React Native / Expo Mobile App + Jinja2/Tailwind Web)  
**Author / Engineering Team:** Full-Stack & Mobile Engineering  

---

## 📌 Executive Summary

Over the last 9 working days (November 17 to November 27, 2026), the engineering team completed an extensive architectural expansion of the Company HRMS ecosystem. The primary objectives achieved include:

1. **Inception & Construction of Cross-Platform Mobile Client (`Application/`)**: Built from the ground up using React Native, Expo Router, TypeScript, Redux Toolkit, and atomic UI design system, delivering employee self-service, GPS-geofenced attendance punch, leave/WFH tracking, payslip downloads, and managerial rosters.
2. **REST API v1 Expansion (`/api/v1`)**: Scaled backend endpoints to achieve full parity with mobile client requirements, implementing stateless JWT authentication with refresh lifecycle, biometric challenges, two-stage SQL pagination headers, and granular role permissions.
3. **Dual-Mode Portal Overhaul (Web & Mobile)**: Designed and implemented seamless scope switching between **"My Self-Service"** and **"Team Management"** across both the Attendance and Leave/WFH modules for managers, HR admins, and executives.
4. **Corporate Governance & Cancellation Safeguards**: Established strict hierarchical authorization (super_admin > admin > hr_admin > hr > manager > employee > intern), preventing circular self-approvals, blocking subordinates from canceling past leaves/WFH, and allowing retrospective managerial revocations while respecting locked payroll cycles.
5. **Staff Quotas in Leaves & Work From Home Engine**: Engineered a unified workforce quota ledger featuring dynamic multi-category leave pills (CL, SL, EL, etc.), net quota utilization meters, dedicated Work-From-Home tracking (`wfh_used_year`, `wfh_used_month`, `wfh_pending`), bulk quota reallocation modals, and optimized batch database queries.
6. **100% Verified Test Suite**: Validated all features against unit, integration, and web render test suites (`test_api_v1.py` and `verify_leaves_web.py`).

---

## 🏗️ Architecture & Technology Stack

| Layer | Technologies & Frameworks |
|---|---|
| **Web Backend & API** | [FastAPI](https://fastapi.tiangolo.com/) (Python 3.10+), Pydantic v2, Starlette |
| **Database & ORM** | [SQLAlchemy 2.0](https://www.sqlalchemy.org/) (Async/Declarative), SQLite (dev), MySQL 8.0+ (prod), Alembic |
| **Web Frontend** | Jinja2 Templates, [Tailwind CSS 3.4](https://tailwindcss.com/), HTMX, Alpine.js / Vanilla JS, Lucide Icons |
| **Mobile Application** | [React Native 0.74+](https://reactnative.dev/), [Expo Router 3.5+](https://docs.expo.dev/router/introduction/), TypeScript 5.3+, Redux Toolkit Query, Expo SecureStore, Expo Location |
| **Reporting & Export** | [ReportLab](https://www.reportlab.com/) (PDF Payslips), OpenPyXL (Excel Exports) |
| **Storage & Security** | Pluggable Multi-Cloud Storage (AWS S3, Cloudflare R2, Supabase, Local Vault), Bcrypt, OAuth2 JWT |

---

## 🗓️ Day-by-Day Milestone Breakdown

```mermaid
flowchart TD
    D1["Day 1 (Nov 17): Mobile App Foundation & Routing"] --> D2["Day 2 (Nov 18): Mobile Atomic UI & Action Sheets"]
    D2 --> D3["Day 3 (Nov 19): Theming, Assets & Brand Identity"]
    D3 --> D4["Day 4 (Nov 20): API v1 Expansion & Employee Directory"]
    D4 --> D5["Day 5 (Nov 24): Custom Modals, Date Pickers & Alerts"]
    D5 --> D6["Day 6 (Nov 25): GPS Geofenced Attendance & Mobile Editor"]
    D6 --> D7["Day 7 (Nov 26): Dual-Mode Attendance & Cancellation Guards"]
    D7 --> D8["Day 8 (Nov 26-27): Dual-Mode Leaves & WFH Portal Overhaul"]
    D8 --> D9["Day 9 (Nov 27): Staff Quotas in Leaves & WFH + Test Suite"]
```

---

### 🔹 Day 1: Tuesday, November 17, 2026 — Mobile Application Foundation & Architecture Initialization

#### Core Objectives
- Initialize the dedicated cross-platform mobile codebase inside `Application/`.
- Establish type-safe routing, navigation hierarchy, global state management, and baseline layout primitives.

#### Key Deliverables & Files Created
- **File System & Shell Layout**:
  - [`Application/app/_layout.tsx`](file:///d:/2026/hrms/Application/app/_layout.tsx) — Top-level root layout with font loaders, theme providers, and notification wrappers.
  - [`Application/app/(auth)/_layout.tsx`](file:///d:/2026/hrms/Application/app/(auth)/_layout.tsx) & [`login.tsx`](file:///d:/2026/hrms/Application/app/(auth)/login.tsx) — Unauthenticated navigation stack with corporate login screen.
  - [`Application/app/(app)/_layout.tsx`](file:///d:/2026/hrms/Application/app/(app)/_layout.tsx) — Authenticated app stack with role-guarded tab navigation:
    - `(tabs)/index.tsx` (Dashboard / Home)
    - `(tabs)/attendance.tsx` (Mobile Punch / Logs)
    - `(tabs)/leaves.tsx` (Leave & WFH Hub)
    - `(tabs)/payroll.tsx` (Payslips & Salary)
    - `(tabs)/profile.tsx` (Employee Dossier)
    - `documents.tsx` (KYC & Compliance Vault)
- **Redux State Architecture**:
  - Initialized Redux Toolkit store with domain-specific feature slices:
    - [`Application/src/features/auth/store/auth-slice.ts`](file:///d:/2026/hrms/Application/src/features/auth/store/auth-slice.ts) & `types/index.ts`
    - [`Application/src/features/home/store/home-slice.ts`](file:///d:/2026/hrms/Application/src/features/home/store/home-slice.ts)
    - [`Application/src/features/leaves/store/leaves-slice.ts`](file:///d:/2026/hrms/Application/src/features/leaves/store/leaves-slice.ts)
    - [`Application/src/features/payroll/store/payroll-slice.ts`](file:///d:/2026/hrms/Application/src/features/payroll/store/payroll-slice.ts)
    - [`Application/src/features/documents/store/documents-slice.ts`](file:///d:/2026/hrms/Application/src/features/documents/store/documents-slice.ts)
- **Reusable Layout Primitives**:
  - [`Application/src/components/layout/screen.tsx`](file:///d:/2026/hrms/Application/src/components/layout/screen.tsx), [`card.tsx`](file:///d:/2026/hrms/Application/src/components/layout/card.tsx), [`row.tsx`](file:///d:/2026/hrms/Application/src/components/layout/row.tsx), [`stack.tsx`](file:///d:/2026/hrms/Application/src/components/layout/stack.tsx), [`divider.tsx`](file:///d:/2026/hrms/Application/src/components/layout/divider.tsx).

---

### 🔹 Day 2: Wednesday, November 18, 2026 — Mobile Design System, Primitive Components & Action Sheets

#### Core Objectives
- Build out enterprise atomic UI component library for consistent mobile UX.
- Scaffolding administrative action sheets and audit logging views.

#### Key Deliverables & Files Created
- **Atomic Component Library (`Application/src/components/ui/`)**:
  - [`button.tsx`](file:///d:/2026/hrms/Application/src/components/ui/button.tsx) — Variants: primary, secondary, outline, ghost, destructive, with loading spinners.
  - [`badge.tsx`](file:///d:/2026/hrms/Application/src/components/ui/badge.tsx) & [`chip.tsx`](file:///d:/2026/hrms/Application/src/components/ui/chip.tsx) — Status badges (pending, approved, rejected, present, wfh).
  - [`alert-banner.tsx`](file:///d:/2026/hrms/Application/src/components/ui/alert-banner.tsx) & [`segmented-control.tsx`](file:///d:/2026/hrms/Application/src/components/ui/segmented-control.tsx) — Filter switches.
  - [`empty-state.tsx`](file:///d:/2026/hrms/Application/src/components/ui/empty-state.tsx), [`error-state.tsx`](file:///d:/2026/hrms/Application/src/components/ui/error-state.tsx), [`skeleton.tsx`](file:///d:/2026/hrms/Application/src/components/ui/skeleton.tsx) — Loading & fallback screens.
  - [`sheet.tsx`](file:///d:/2026/hrms/Application/src/components/ui/sheet.tsx) — Smooth bottom-sheet modal wrapper.
- **Administrative Modals & Audit Modules**:
  - [`Application/app/(app)/audit.tsx`](file:///d:/2026/hrms/Application/app/(app)/audit.tsx) & [`audit-log-card.tsx`](file:///d:/2026/hrms/Application/src/features/audit/components/audit-log-card.tsx) — Mobile audit trail for administrative overrides.
  - [`override-attendance-modal.tsx`](file:///d:/2026/hrms/Application/src/features/attendance/components/override-attendance-modal.tsx) — HR manual attendance check-in override.
  - [`allocate-wfh-sheet.tsx`](file:///d:/2026/hrms/Application/src/features/leaves/components/allocate-wfh-sheet.tsx) — Managerial direct WFH allocation.

---

### 🔹 Day 3: Thursday, November 19, 2026 — Theming Engine, Typography & Brand Identity

#### Core Objectives
- Deliver theme abstraction supporting corporate emerald/teal and slate color palettes.
- Integrate production application icons, splash images, and typographic hierarchy.

#### Key Deliverables & Files Created
- **Theming & Typography**:
  - [`Application/src/components/themed/themed-text.tsx`](file:///d:/2026/hrms/Application/src/components/themed/themed-text.tsx) — Dynamic semantic text variants (h1, h2, subtitle, body, caption, bold).
  - [`Application/src/components/themed/themed-view.tsx`](file:///d:/2026/hrms/Application/src/components/themed/themed-view.tsx) — Safe background container with light/dark adaptive tokens.
- **Asset Packaging**:
  - Production graphics: [`src/assets/icon.png`](file:///d:/2026/hrms/Application/src/assets/icon.png), [`icon_rounded.png`](file:///d:/2026/hrms/Application/src/assets/icon_rounded.png), [`logo.png`](file:///d:/2026/hrms/Application/src/assets/logo.png).
  - Platform-specific status bar and soft home-indicator accommodations.

---

### 🔹 Day 4: Friday, November 20, 2026 — REST API v1 Expansion & Mobile Employee Management

#### Core Objectives
- Expand backend REST API (`/api/v1`) to support full mobile client operations.
- Build mobile employee onboarding, directory lookup, and payroll APIs.

#### Key Deliverables & Files Created
- **FastAPI REST API v1 Endpoints**:
  - [`app/routers/api/v1/auth.py`](file:///d:/2026/hrms/app/routers/api/v1/auth.py) — JWT login, refresh token exchange, profile challenge, and biometric token binding.
  - [`app/routers/api/v1/company.py`](file:///d:/2026/hrms/app/routers/api/v1/company.py) — Dynamic company metadata, branding logo/stamp, office geofence locations.
  - [`app/routers/api/v1/payroll.py`](file:///d:/2026/hrms/app/routers/api/v1/payroll.py) — Mobile payslip list, PDF generation streaming, and salary breakdown cards.
- **Mobile Employee Directory**:
  - [`Application/app/(app)/add-employee.tsx`](file:///d:/2026/hrms/Application/app/(app)/add-employee.tsx) & [`add-employee-screen.tsx`](file:///d:/2026/hrms/Application/src/features/company/screens/add-employee-screen.tsx).
  - [`Application/src/features/company/screens/company-screen.tsx`](file:///d:/2026/hrms/Application/src/features/company/screens/company-screen.tsx) & [`company-api.ts`](file:///d:/2026/hrms/Application/src/features/company/services/company-api.ts).

---

### 🔹 Day 5: Tuesday, November 24, 2026 — Custom Modals, Date Pickers, Profile & Feedback Systems

#### Core Objectives
- Implement cross-platform modal date pickers for leave and attendance filtering.
- Design non-blocking toast notifications and colleague profile cards.

#### Key Deliverables & Files Created
- **Interactive UI Components**:
  - [`Application/src/components/ui/date-picker-modal.tsx`](file:///d:/2026/hrms/Application/src/components/ui/date-picker-modal.tsx) — Native-feeling calendar picker with range and single-date selection.
  - [`Application/src/components/ui/floating-alert.tsx`](file:///d:/2026/hrms/Application/src/components/ui/floating-alert.tsx) — Animated slide-down feedback alerts for API responses.
  - [`Application/src/components/ui/dialog.tsx`](file:///d:/2026/hrms/Application/src/components/ui/dialog.tsx) — Accessible action confirmations.
- **Profile & Colleague Discovery**:
  - [`Application/src/features/company/components/colleague-card.tsx`](file:///d:/2026/hrms/Application/src/features/company/components/colleague-card.tsx) — Interactive employee roster item with phone/email shortcuts.
  - [`Application/src/features/profile/services/profile-api.ts`](file:///d:/2026/hrms/Application/src/features/profile/services/profile-api.ts) & [`profile-screen.tsx`](file:///d:/2026/hrms/Application/src/features/profile/screens/profile-screen.tsx).

---

### 🔹 Day 6: Wednesday, November 25, 2026 — Mobile GPS Geofencing, Real-Time Punch & Employee Editor

#### Core Objectives
- Integrate device GPS location capture with backend geofencing validation.
- Implement comprehensive mobile employee modification workflow.

#### Key Deliverables & Files Created
- **GPS Attendance Engine**:
  - [`Application/src/features/attendance/components/check-in-card.tsx`](file:///d:/2026/hrms/Application/src/features/attendance/components/check-in-card.tsx) — Real-time distance calculation from office coordinates, live pulse indicator, check-in/out button.
  - [`Application/src/features/attendance/store/attendance-slice.ts`](file:///d:/2026/hrms/Application/src/features/attendance/store/attendance-slice.ts) & `attendance-api.ts` — Location coordinates (`lat`, `lng`) transmission and geofence verification.
- **Mobile Employee Editor**:
  - [`Application/app/(app)/edit-employee.tsx`](file:///d:/2026/hrms/Application/app/(app)/edit-employee.tsx) — Full editing capability for personal, bank, designation, and salary fields.
  - [`Application/src/features/payroll/components/payslip-detail-sheet.tsx`](file:///d:/2026/hrms/Application/src/features/payroll/components/payslip-detail-sheet.tsx) — Interactive earnings and deductions sheet.

---

### 🔹 Day 7: Thursday, November 26, 2026 — Dual-Mode Attendance Engine & Corporate Cancellation Safeguards

#### Core Objectives
- Build Dual-Mode Attendance tracking (Team vs My) across FastAPI web templates and mobile.
- Implement strict enterprise hierarchy rules and past/future leave & WFH cancellation safeguards.

#### Key Deliverables & Files Modified
- **Governance & Cancellation Protection**:
  - **Hierarchy Enforcement**: Block lower roles from approving, rejecting, or modifying records belonging to higher or peer roles.
  - **Employee Past Cancellation Shield**: Regular employees cannot cancel approved or pending leaves/WFH after the date has passed.
  - **Managerial Retrospective Revocation**: Managers/HR can revoke past leaves with an audit trail, provided the period is not locked by a completed payroll cycle.
  - **Circular Approval Blocker**: Prevents managers from approving their own leave or WFH requests.
- **FastAPI Web Attendance Portal Overhaul**:
  - [`app/templates/attendance/log.html`](file:///d:/2026/hrms/app/templates/attendance/log.html) — Scope Switcher: **"Team Attendance"** vs **"My Attendance"**.
  - [`app/templates/attendance/partials/_log_table.html`](file:///d:/2026/hrms/app/templates/attendance/partials/_log_table.html) — Real-time KPI Ribbon: Total Workforce, Present Today, On Leave / Remote, Absent / Unmarked.
  - Two-Stage SQL Pagination: Page distinct `(date, employee)` pairs before fetching punch details, completely preventing server memory bloat.
- **Mobile Attendance Polish**:
  - [`Application/src/features/attendance/components/month-navigator.tsx`](file:///d:/2026/hrms/Application/src/features/attendance/components/month-navigator.tsx) & [`attendance-screen.tsx`](file:///d:/2026/hrms/Application/src/features/attendance/screens/attendance-screen.tsx).

---

### 🔹 Day 8: Thursday/Friday, November 26–27, 2026 — Dual-Mode Leaves & WFH Portal Overhaul

#### Core Objectives
- Redesign the Time-Off & Leave Management Hub into a unified dual-mode portal.
- Implement unified Team Records Ledger combining Leaves and WFH requests with server-side HTMX pagination.

#### Key Deliverables & Files Created/Modified
- **Dual-Mode Web Interface (`app/templates/leaves/index.html`)**:
  - **Scope Switcher**: Seamless toggle between `Team Leaves & WFH` (super_admin, admin, hr_admin, hr, manager) and `My Leaves & WFH`.
  - **4-Tab Team Management Layout**:
    1. **Approvals Queue** — Side-by-side cards for pending leave applications and WFH requests with quick Approve/Reject and reason modals.
    2. **Team Records Ledger** ([`_team_history_table.html`](file:///d:/2026/hrms/app/templates/leaves/partials/_team_history_table.html)) — Unified chronological ledger showing Category badges, Status pills, Duration, Reason, and Action dropdowns.
    3. **Who is Off / WFH Today** — Real-time visibility roster into active remote and out-of-office team members.
    4. **Staff Quotas & Balances** — Workforce quota management.
- **Mobile Leave Flow Parity**:
  - [`apply-leave-sheet.tsx`](file:///d:/2026/hrms/Application/src/features/leaves/components/apply-leave-sheet.tsx) & [`wfh-request-sheet.tsx`](file:///d:/2026/hrms/Application/src/features/leaves/components/wfh-request-sheet.tsx).
  - [`wfh-approval-card.tsx`](file:///d:/2026/hrms/Application/src/features/leaves/components/wfh-approval-card.tsx) & [`team-leave-history-card.tsx`](file:///d:/2026/hrms/Application/src/features/leaves/components/team-leave-history-card.tsx).
- **Backend High-Performance Queries**:
  - [`app/routers/leaves.py`](file:///d:/2026/hrms/app/routers/leaves.py) — 2-stage SQL pagination with response headers (`X-Total-Count`, `X-Total-Pages`, `X-Has-Next`).

---

### 🔹 Day 9: Friday, November 27, 2026 (Today) — Staff Quotas in Leaves & Work From Home Engine + Test Verification Suite

#### Core Objectives
- Complete the Staff Quotas & Balances architecture for both Leaves and Work From Home across Web and REST APIs.
- Deliver bulk quota updates, individual balance adjustments, and full automated test verification.

#### Key Deliverables & Files Created/Modified
- **Staff Quota & WFH Balances Ledger**:
  - [`app/templates/leaves/partials/_team_balances_table.html`](file:///d:/2026/hrms/app/templates/leaves/partials/_team_balances_table.html) — Redesigned table with:
    - Employee identification (avatar, ID badge, role, department).
    - Category pills for each leave type showing used vs allotted days.
    - Net Leave Quota utilization meter with animated percentage progress bars.
    - **Dedicated Work From Home Tracking**: Aggregates `wfh_used_year`, `wfh_used_month`, and `wfh_pending` via a single optimized grouped SQL query.
    - Action menu: Direct "Adjust Quota", "Allocate WFH", and "Dossier Link".
- **Bulk Quota Allocation Modal (`app/templates/leaves/index.html`)**:
  - Added **Tab 3 ("Update Quotas")** supporting:
    - Individual or company/department-wide quota adjustments.
    - Mode A: Overwrite fixed quota (e.g. set CL = 12).
    - Mode B: Increment bonus quota (e.g. grant +2 days).
- **REST API v1 Endpoints & Pydantic Schemas**:
  - [`app/schemas/leave.py`](file:///d:/2026/hrms/app/schemas/leave.py) — Added `TeamMemberQuotaOut`, `AdjustLeaveQuotaPayload`, `MyLeavesOverviewOut`, `TeamLeavesOverviewOut`, `LeaveStatusOut`.
  - [`app/routers/api/v1/leaves.py`](file:///d:/2026/hrms/app/routers/api/v1/leaves.py):
    - `GET /api/v1/leaves/balances/team`: High-efficiency batch query with department & role filters.
    - `POST /api/v1/leaves/balances/{id}/adjust`: Secure balance adjustment with audit trail.
- **Automated Verification & Test Suites**:
  - Updated [`test_api_v1.py`](file:///d:/2026/hrms/test_api_v1.py) with 12 new comprehensive tests covering all leave & WFH scenarios (100% passed).
  - Executed [`verify_leaves_web.py`](file:///d:/2026/hrms/verify_leaves_web.py) confirming HTML template rendering for all tabs (`approvals`, `team_history`, `who_is_out`, `team_balances`).

---

## 📊 Summary of Uncommitted Changes (Git Status)

The local workspace currently contains **3,325 additions** across 23 files representing these uncommitted enhancements:

```
 .gitignore                                         |    5 +
 app/dependencies.py                                |    5 +-
 app/routers/api/v1/attendance.py                   |  153 ++-
 app/routers/api/v1/auth.py                         |  174 ++-
 app/routers/api/v1/company.py                      |   29 +-
 app/routers/api/v1/employees.py                    |   58 +-
 app/routers/api/v1/leaves.py                       | 1359 +++++++++++++++++++-
 app/routers/api/v1/payroll.py                      |   71 +
 app/routers/attendance.py                          |  104 +-
 app/routers/leaves.py                              |  371 +++++-
 app/schemas/attendance.py                          |    5 +-
 app/schemas/auth.py                                |   17 +
 app/schemas/company.py                             |   10 +
 app/schemas/employee.py                            |    6 +
 app/schemas/leave.py                               |   79 ++
 app/templates/attendance/log.html                  |  148 ++-
 app/templates/attendance/partials/_log_table.html  |   32 +-
 app/templates/company/profile.html                 |    2 +-
 app/templates/leaves/index.html                    |  595 +++++++--
 app/templates/leaves/partials/_my_wfh_table.html   |    2 +-
 app/templates/leaves/partials/_team_balances_table |  103 +-
 app/utils/pagination.py                            |    4 +
 test_api_v1.py                                     |  278 +++-
 app/templates/leaves/partials/_team_history_table  |  (new file)
 24 files changed, 3325 insertions(+), 285 deletions(-)
```

---

## 🧪 Quality Assurance & Test Verification

| Test Suite | Scope | Result | Details |
|---|---|---|---|
| **REST API v1 Suite** (`test_api_v1.py`) | Auth, Attendance, Leaves, WFH, Balances, Payroll, Employees | **PASS (100%)** | 12/12 test scenarios validated with SQLite in-memory test harness |
| **Web Portal Rendering** (`verify_leaves_web.py`) | Leaves Index, Approvals Queue, Team History, Who is Out, Team Balances | **PASS (100%)** | HTML rendered cleanly without Jinja2 template errors |
| **Corporate Hierarchy Checks** | Cross-role approval blocking, Subordinate past cancellation protection | **PASS (100%)** | Strict 403 Forbidden enforcement on invalid hierarchy operations |

---

## 🎯 Next Steps & Immediate Roadmap

1. **Commit & Versioning**: Stage and commit the unified changes under a descriptive conventional commit (e.g. `feat(leaves, attendance, mobile): dual-mode scope, staff quotas, and past cancellation safeguards`).
2. **Mobile Build Pipeline**: Run Expo EAS build test for Android APK and iOS IPA to verify native bundle packaging.
3. **Database Migration Script**: Generate Alembic migration if custom column additions are transitioned from declarative defaults to schema alter statements in production MySQL.
