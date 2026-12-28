import os
import sys

# Force UTF-8 for stdout on Windows console
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def run_tests():
    print("=" * 60)
    print("STARTING REST API V1 COMPREHENSIVE INTEGRATION SUITE")
    print("=" * 60)

    # 1. AUTH - Admin Login
    print("\n[1] Testing Auth: Login Admin...")
    login_res = client.post("/api/v1/auth/login", json={
        "email": "admin@hrms.local",
        "password": "Admin@123"
    })
    assert login_res.status_code == 200, f"Login failed: {login_res.text}"
    login_data = login_res.json()
    admin_token = login_data["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    print(f"[OK] Admin logged in successfully. User: {login_data['user']['email']}, Role: {login_data['user']['role']}")

    # Test /api/v1/auth/me
    me_res = client.get("/api/v1/auth/me", headers=admin_headers)
    assert me_res.status_code == 200
    print(f"[OK] /auth/me returned: {me_res.json()['name']} ({me_res.json()['role']})")

    # 2. DEPARTMENTS & DESIGNATIONS
    print("\n[2] Testing Departments & Designations...")
    # List departments
    dept_list_res = client.get("/api/v1/departments/", headers=admin_headers)
    assert dept_list_res.status_code == 200
    print(f"[OK] Listed {len(dept_list_res.json())} existing departments")

    # Create new department
    dept_suffix = os.urandom(2).hex()
    dept_name = f"Mobile Dev {dept_suffix}"
    dept_code = f"M{dept_suffix[:3].upper()}"
    create_dept_res = client.post("/api/v1/departments/", headers=admin_headers, json={
        "name": dept_name,
        "code": dept_code
    })
    assert create_dept_res.status_code == 201, f"Create dept failed: {create_dept_res.text}"
    dept_id = create_dept_res.json()["id"]
    print(f"[OK] Created Department ID {dept_id}: {dept_name}")

    # Create designation in department
    desig_title = f"Senior Flutter Engineer {os.urandom(2).hex()}"
    create_desig_res = client.post(f"/api/v1/departments/{dept_id}/designations", headers=admin_headers, json={
        "title": desig_title
    })
    assert create_desig_res.status_code == 201, f"Create desig failed: {create_desig_res.text}"
    desig_id = create_desig_res.json()["id"]
    print(f"[OK] Created Designation ID {desig_id}: {desig_title}")

    # 3. EMPLOYEES CRUD
    print("\n[3] Testing Employees CRUD...")
    test_email = f"emp_{os.urandom(3).hex()}@test.local"
    create_emp_payload = {
        "name": "Jane Tester",
        "email": test_email,
        "password": "EmpPassword@123",
        "role": "employee",
        "department_id": dept_id,
        "designation_id": desig_id,
        "phone": "+91 9876543210",
        "gender": "Female",
        "base_salary": 60000.0,
        "hra": 20000.0,
        "custom_allowances": 10000.0,
        "pf_deduction": 1800.0,
        "tax_deduction": 2500.0,
        "account_number": "123456789012",
        "bank_name": "HDFC Bank",
        "ifsc_code": "HDFC0001234"
    }
    create_emp_res = client.post("/api/v1/employees/", headers=admin_headers, json=create_emp_payload)
    assert create_emp_res.status_code == 201, f"Create emp failed: {create_emp_res.text}"
    emp_data = create_emp_res.json()
    emp_id = emp_data["id"]
    print(f"[OK] Created Employee ID {emp_id}: {emp_data['name']} ({emp_data['email']})")
    assert emp_data["salary_structure"]["base_salary"] == 60000.0

    # Get employee by ID
    get_emp_res = client.get(f"/api/v1/employees/{emp_id}", headers=admin_headers)
    assert get_emp_res.status_code == 200
    print(f"[OK] Fetched Employee ID {emp_id}: Dept = {get_emp_res.json()['department_name']}")

    # Update employee
    update_emp_res = client.put(f"/api/v1/employees/{emp_id}", headers=admin_headers, json={
        "name": "Jane Tester Updated",
        "base_salary": 65000.0,
        "is_geofence_exempt": True,
        "emergency_contact": "+91 9999888877",
        "emergency_contact_name": "Bob Tester",
        "emergency_contact_relation": "Spouse"
    })
    assert update_emp_res.status_code == 200, f"Update emp failed: {update_emp_res.text}"
    emp_updated = update_emp_res.json()
    assert emp_updated["name"] == "Jane Tester Updated"
    assert emp_updated["salary_structure"]["base_salary"] == 65000.0
    assert emp_updated["emergency_contact"] == "+91 9999888877"
    assert emp_updated["emergency_contact_name"] == "Bob Tester"
    assert emp_updated["emergency_contact_relation"] == "Spouse"
    assert emp_updated["is_geofence_exempt"] is True
    print(f"[OK] Updated Employee ID {emp_id} successfully (emergency contact & geofence exempt verified)")

    # Update again with emergency_contact_phone
    update_emp_res2 = client.put(f"/api/v1/employees/{emp_id}", headers=admin_headers, json={
        "emergency_contact_phone": "+91 1111222233"
    })
    assert update_emp_res2.status_code == 200
    assert update_emp_res2.json()["emergency_contact"] == "+91 1111222233"
    print(f"[OK] Updated emergency_contact_phone alias successfully")

    # Upload Employee Avatar via API
    dummy_img_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa75\x81\x84\x00\x00\x00\x00IEND\xaeB`\x82"
    avatar_upload_res = client.post(
        f"/api/v1/employees/{emp_id}/avatar",
        headers=admin_headers,
        files={"photo": ("avatar_test.png", dummy_img_bytes, "image/png")}
    )
    assert avatar_upload_res.status_code == 200, f"Avatar upload failed: {avatar_upload_res.text}"
    avatar_data = avatar_upload_res.json()
    assert avatar_data["avatar_url"] is not None
    assert "/uploads/avatars/" in avatar_data["avatar_url"] or "google" in avatar_data["avatar_url"]
    print(f"[OK] Uploaded Employee Avatar via REST API: {avatar_data['avatar_url']}")

    # Verify Avatar URL in employee profile
    get_emp_after_avatar = client.get(f"/api/v1/employees/{emp_id}", headers=admin_headers)
    assert get_emp_after_avatar.status_code == 200
    assert get_emp_after_avatar.json()["avatar_url"] == avatar_data["avatar_url"]
    print(f"[OK] Verified avatar_url persisted in Employee GET response")

    # 4. ATTENDANCE WORKFLOW (Using new Employee's Bearer token)
    print("\n[4] Testing Attendance Workflow...")
    emp_login_res = client.post("/api/v1/auth/login", json={
        "email": test_email,
        "password": "EmpPassword@123"
    })
    assert emp_login_res.status_code == 200
    emp_token = emp_login_res.json()["access_token"]
    emp_headers = {"Authorization": f"Bearer {emp_token}"}

    # Initial status
    status_res = client.get("/api/v1/attendance/status", headers=emp_headers)
    assert status_res.status_code == 200
    print(f"[OK] Initial Attendance Status: is_checked_in = {status_res.json()['is_checked_in']}")

    # Check in
    checkin_res = client.post("/api/v1/attendance/check-in", headers=emp_headers, json={"notes": "Starting mobile app testing"})
    assert checkin_res.status_code == 200, f"Check-in failed with {checkin_res.status_code}: {checkin_res.text}"
    assert checkin_res.json()["is_checked_in"] is True
    print("[OK] Check-in succeeded. Status is now ACTIVE")

    # Check out
    checkout_res = client.post("/api/v1/attendance/check-out", headers=emp_headers, json={"notes": "Break"})
    assert checkout_res.status_code == 200
    assert checkout_res.json()["is_checked_in"] is False
    print("[OK] Check-out succeeded. Status is now INACTIVE")

    # Check logs with pagination headers
    logs_res = client.get("/api/v1/attendance/logs?page=1&limit=20", headers=emp_headers)
    assert logs_res.status_code == 200
    assert "X-Total-Count" in logs_res.headers
    assert "X-Total-Pages" in logs_res.headers
    assert "X-Current-Page" in logs_res.headers
    assert "X-Has-Next" in logs_res.headers
    logs_data = logs_res.json()
    assert len(logs_data) >= 1
    log_id = logs_data[0]["id"]
    print(f"[OK] Employee paginated logs fetched: {len(logs_data)} records, Total Count = {logs_res.headers['X-Total-Count']}, Pages = {logs_res.headers['X-Total-Pages']} (Log ID: {log_id})")

    # Admin attendance override
    override_res = client.post(f"/api/v1/attendance/{log_id}/override", headers=admin_headers, json={
        "check_in": "09:00:00",
        "check_out": "17:30:00",
        "notes": "Admin corrected shift timing"
    })
    assert override_res.status_code == 200
    print(f"[OK] Admin successfully overrode attendance log {log_id}")

    # 5. PAYROLL GENERATION, VIEW, EDIT & PDF
    print("\n[5] Testing Payroll API...")
    # Generate draft payslip
    draft_res = client.post("/api/v1/payroll/generate-draft", headers=admin_headers, json={
        "employee_id": emp_id,
        "month": 9,
        "year": 2026
    })
    assert draft_res.status_code == 201, f"Generate draft failed: {draft_res.text}"
    payslip_data = draft_res.json()
    payslip_id = payslip_data["id"]
    print(f"[OK] Generated Draft Payslip ID {payslip_id} for Employee {emp_id}. Net Salary: {payslip_data['net_salary']}")

    # Payroll summary
    summary_res = client.get("/api/v1/payroll/summary?month=9&year=2026", headers=admin_headers)
    assert summary_res.status_code == 200
    summary_data = summary_res.json()
    print(f"[OK] Payroll Summary: {summary_data['total_records']} records, Total Net: {summary_data['total_net']}, Drafts: {summary_data['draft_count']}")

    # Update payslip (Admin)
    update_payslip_res = client.put(f"/api/v1/payroll/payslips/{payslip_id}", headers=admin_headers, json={
        "bonus": 5000.0,
        "status": "finalized"
    })
    assert update_payslip_res.status_code == 200
    updated_slip = update_payslip_res.json()
    assert updated_slip["bonus"] == 5000.0
    assert updated_slip["status"] == "finalized"
    print(f"[OK] Updated payslip {payslip_id} with bonus and finalized status. New Net: {updated_slip['net_salary']}")

    # Employee views payslip (allowed after finalized)
    emp_payslip_res = client.get(f"/api/v1/payroll/payslips/{payslip_id}", headers=emp_headers)
    assert emp_payslip_res.status_code == 200
    assert emp_payslip_res.json()["employee_id"] == emp_id
    print("[OK] Employee successfully fetched own payslip")

    # Download PDF
    pdf_res = client.get(f"/api/v1/payroll/payslips/{payslip_id}/pdf", headers=emp_headers)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert len(pdf_res.content) > 1000  # Non-trivial PDF size
    print(f"[OK] Streamed Payslip PDF successfully ({len(pdf_res.content)} bytes, Content-Type: application/pdf)")

    # 6. COMPANY PROFILE
    print("\n[6] Testing Company Profile API...")
    comp_res = client.get("/api/v1/company/profile", headers=admin_headers)
    assert comp_res.status_code == 200
    print(f"[OK] Fetched Company Profile: {comp_res.json()['name']} ({comp_res.json()['currency_symbol']})")

    update_comp_res = client.put("/api/v1/company/profile", headers=admin_headers, json={
        "name": "company Enterprise Systems",
        "currency_symbol": "₹"
    })
    assert update_comp_res.status_code == 200
    assert update_comp_res.json()["name"] == "company Enterprise Systems"
    assert update_comp_res.json()["currency_symbol"] == "₹"
    print("[OK] Updated Company Profile successfully")

    # 7. AUDIT LOGS
    print("\n[7] Testing Audit Logs API...")
    audit_res = client.get("/api/v1/audit/logs", headers=admin_headers)
    assert audit_res.status_code == 200
    logs = audit_res.json()
    assert len(logs) > 0
    print(f"[OK] Fetched {len(logs)} audit logs. Latest action: {logs[0]['action']} by {logs[0]['actor_email']}")

    # 8. LEAVES & WORK FROM HOME (WFH)
    print("\n[8] Testing Leaves & Work From Home (WFH) API...")
    
    # 8.1 Fetch Leave Types and Balances
    types_res = client.get("/api/v1/leaves/types", headers=emp_headers)
    assert types_res.status_code == 200
    types_data = types_res.json()
    print(f"[OK] Fetched {len(types_data)} leave types")

    bal_res = client.get("/api/v1/leaves/balances", headers=emp_headers)
    assert bal_res.status_code == 200
    bal_data = bal_res.json()
    print(f"[OK] Fetched {len(bal_data)} leave balances for employee")

    # 8.2 Employee requests WFH
    wfh_req_res = client.post("/api/v1/leaves/wfh/apply", headers=emp_headers, json={
        "start_date": "2026-11-28",
        "end_date": "2026-11-29",
        "reason": "Remote sprint delivery",
        "is_half_day": False
    })
    assert wfh_req_res.status_code == 201, f"WFH application failed: {wfh_req_res.text}"
    wfh_data = wfh_req_res.json()
    wfh_id = wfh_data["id"]
    print(f"[OK] Applied WFH Request ID {wfh_id}: status = {wfh_data['status']}")

    # 8.3 Employee lists own WFH requests
    my_wfh_res = client.get("/api/v1/leaves/wfh", headers=emp_headers)
    assert my_wfh_res.status_code == 200
    my_wfh_list = my_wfh_res.json()
    assert any(req["id"] == wfh_id for req in my_wfh_list)
    print(f"[OK] Employee listed {len(my_wfh_list)} WFH requests (includes ID {wfh_id})")

    # 8.4 Admin/Manager lists pending WFH requests
    admin_wfh_res = client.get("/api/v1/leaves/wfh?status=pending", headers=admin_headers)
    assert admin_wfh_res.status_code == 200
    admin_wfh_list = admin_wfh_res.json()
    assert any(req["id"] == wfh_id for req in admin_wfh_list)
    print(f"[OK] Admin listed {len(admin_wfh_list)} pending WFH requests (includes ID {wfh_id})")

    # 8.5 Admin reviews and approves WFH
    review_res = client.post(f"/api/v1/leaves/wfh/{wfh_id}/review", headers=admin_headers, json={
        "status": "approved",
        "rejection_reason": "Approved for remote sprint delivery"
    })
    assert review_res.status_code == 200, f"WFH review failed: {review_res.text}"
    reviewed_wfh = review_res.json()
    assert reviewed_wfh["request_id"] == wfh_id
    print(f"[OK] Admin approved WFH Request {wfh_id} successfully")

    # 8.6 Employee creates another WFH request and self-cancels it
    wfh_cancel_req = client.post("/api/v1/leaves/wfh/apply", headers=emp_headers, json={
        "start_date": "2026-11-30",
        "end_date": "2026-11-30",
        "reason": "Personal errand in morning",
        "is_half_day": True,
        "half_day_session": "first_half"
    })
    assert wfh_cancel_req.status_code == 201
    cancel_id = wfh_cancel_req.json()["id"]

    cancel_res = client.post(f"/api/v1/leaves/wfh/{cancel_id}/cancel", headers=emp_headers)
    assert cancel_res.status_code == 200, f"WFH cancel failed: {cancel_res.text}"
    cancelled_wfh = cancel_res.json()
    assert cancelled_wfh["status"] == "cancelled"
    print(f"[OK] Employee cancelled pending WFH Request {cancel_id} successfully")

    # 8.7 Admin directly allocates WFH for employee
    alloc_res = client.post("/api/v1/leaves/wfh/allocate", headers=admin_headers, json={
        "employee_id": emp_id,
        "start_date": "2026-12-01",
        "end_date": "2026-12-02",
        "reason": "Executive emergency remote allocation"
    })
    assert alloc_res.status_code == 201, f"Direct allocation failed: {alloc_res.text}"
    alloc_data = alloc_res.json()
    assert alloc_data["status"] == "approved"
    assert alloc_data["employee_id"] == emp_id
    print(f"[OK] Admin directly allocated approved WFH ID {alloc_data['id']} for Employee {emp_id}")

    # 8.8 Past vs Future Cancellation Safeguards
    print("\n[8.8] Testing Past vs Future Cancellation Safeguards...")
    # Employee creates a future leave application
    leave_app_res = client.post("/api/v1/leaves/apply", headers=emp_headers, json={
        "leave_type_id": types_data[0]["id"],
        "start_date": "2026-12-20",
        "end_date": "2026-12-20",
        "reason": "Future family event",
        "is_half_day": False
    })
    assert leave_app_res.status_code == 201, f"Apply leave failed: {leave_app_res.text}"
    future_leave_id = leave_app_res.json()["id"]

    # Employee can cancel future leave
    emp_cancel_res = client.post(f"/api/v1/leaves/applications/{future_leave_id}/cancel", headers=emp_headers)
    assert emp_cancel_res.status_code == 200
    assert emp_cancel_res.json()["status"] == "cancelled"
    print(f"[OK] Employee successfully cancelled upcoming leave ID {future_leave_id}")

    # Admin allocates an approved past WFH
    past_wfh_res = client.post("/api/v1/leaves/wfh/allocate", headers=admin_headers, json={
        "employee_id": emp_id,
        "start_date": "2026-10-10",
        "end_date": "2026-10-10",
        "reason": "Retrospective testing date"
    })
    assert past_wfh_res.status_code == 201
    past_wfh_id = past_wfh_res.json()["id"]

    # Employee tries to cancel past WFH -> MUST be blocked with 400
    emp_blocked_res = client.post(f"/api/v1/leaves/wfh/{past_wfh_id}/cancel", headers=emp_headers)
    assert emp_blocked_res.status_code == 400, f"Expected 400 for past WFH cancel, got: {emp_blocked_res.status_code}"
    assert "Past Work From Home requests cannot be cancelled" in emp_blocked_res.json()["detail"]
    print(f"[OK] Blocked employee from cancelling past WFH ID {past_wfh_id} (HTTP 400 received)")

    # Admin CAN cancel past WFH (when payroll not finalized for October 2026)
    admin_cancel_past_res = client.post(f"/api/v1/leaves/wfh/{past_wfh_id}/cancel", headers=admin_headers)
    assert admin_cancel_past_res.status_code == 200
    assert admin_cancel_past_res.json()["status"] == "cancelled"
    print(f"[OK] Admin successfully executed retrospective cancellation for WFH ID {past_wfh_id}")

    # 8.9 Testing Month, Year, and Search Q Filtering for Team Oversight
    print("\n[8.9] Testing Month, Year, and Search Q Filtering...")
    # Filter applications by month & year
    nov_apps_res = client.get("/api/v1/leaves/applications?month=11&year=2026", headers=admin_headers)
    assert nov_apps_res.status_code == 200
    print(f"[OK] Fetched {len(nov_apps_res.json())} leave applications for November 2026")

    # Filter WFH by month & year
    nov_wfh_res = client.get("/api/v1/leaves/wfh?month=11&year=2026", headers=admin_headers)
    assert nov_wfh_res.status_code == 200
    print(f"[OK] Fetched {len(nov_wfh_res.json())} WFH requests for November 2026")

    # Search employee name via q
    search_res = client.get("/api/v1/leaves/wfh?q=Jane", headers=admin_headers)
    assert search_res.status_code == 200
    search_data = search_res.json()
    assert any("Jane" in (r.get("employee_name") or "") for r in search_data), "Expected Jane in search results"
    print(f"[OK] Search query q='Jane' matched {len(search_data)} team records")

    # 8.10 Testing My vs Team Leaves & WFH Scopes
    print("\n[8.10] Testing My vs Team Leaves & WFH Scopes...")
    # Employee calls /leaves/my
    my_res = client.get("/api/v1/leaves/my", headers=emp_headers)
    assert my_res.status_code == 200
    my_data = my_res.json()
    assert "applications" in my_data and "wfh" in my_data and "balances" in my_data
    print(f"[OK] Employee /leaves/my returned: {len(my_data['applications'])} leaves, {len(my_data['wfh'])} WFH, {len(my_data['balances'])} balances")

    # Admin calls /leaves/team
    team_res = client.get("/api/v1/leaves/team", headers=admin_headers)
    assert team_res.status_code == 200
    team_data = team_res.json()
    assert "applications" in team_data and "wfh" in team_data and "total_pending" in team_data
    print(f"[OK] Admin /leaves/team returned: {len(team_data['applications'])} team leaves, {len(team_data['wfh'])} team WFH, pending: {team_data['total_pending']}")

    # Scoped endpoints: scope='my' vs scope='team'
    scoped_my_leaves = client.get("/api/v1/leaves/applications?scope=my", headers=emp_headers)
    assert scoped_my_leaves.status_code == 200
    scoped_team_leaves = client.get("/api/v1/leaves/applications?scope=team", headers=admin_headers)
    assert scoped_team_leaves.status_code == 200
    print(f"[OK] Verified ?scope=my and ?scope=team on /api/v1/leaves/applications successfully")

    # 8.11 Testing /leaves/status (Parity with /attendance/status)
    print("\n[8.11] Testing /leaves/status (Parity with /attendance/status)...")
    emp_status_res = client.get("/api/v1/leaves/status", headers=emp_headers)
    assert emp_status_res.status_code == 200
    emp_status_data = emp_status_res.json()
    assert "is_on_leave" in emp_status_data
    assert "is_wfh" in emp_status_data
    assert "total_allocated" in emp_status_data
    assert "remaining_days" in emp_status_data
    print(f"[OK] Employee /leaves/status verified: is_on_leave={emp_status_data['is_on_leave']}, is_wfh={emp_status_data['is_wfh']}, rem_days={emp_status_data['remaining_days']}")

    admin_status_res = client.get("/api/v1/leaves/status", headers=admin_headers)
    assert admin_status_res.status_code == 200
    admin_status_data = admin_status_res.json()
    assert "pending_team_approvals" in admin_status_data
    assert "team_on_leave_today" in admin_status_data
    assert "team_on_wfh_today" in admin_status_data
    print(f"[OK] Admin /leaves/status verified: pending_team_approvals={admin_status_data['pending_team_approvals']}, team_on_leave={admin_status_data['team_on_leave_today']}, team_on_wfh={admin_status_data['team_on_wfh_today']}")

    # 8.12 Testing /leaves/logs and Pagination Headers (Parity with /attendance/logs)
    print("\n[8.12] Testing /leaves/logs and Two-Stage Pagination Headers...")
    logs_res = client.get("/api/v1/leaves/logs?page=1&limit=2", headers=admin_headers)
    assert logs_res.status_code == 200
    logs_data = logs_res.json()
    assert isinstance(logs_data, list)
    assert "X-Total-Count" in logs_res.headers
    assert "X-Total-Pages" in logs_res.headers
    assert "X-Current-Page" in logs_res.headers
    assert "X-Has-Next" in logs_res.headers
    assert logs_res.headers["X-Current-Page"] == "1"
    print(f"[OK] /leaves/logs pagination headers: X-Total-Count={logs_res.headers['X-Total-Count']}, X-Total-Pages={logs_res.headers['X-Total-Pages']}, X-Has-Next={logs_res.headers['X-Has-Next']}")

    # Test scope=my vs scope=team on /leaves/logs
    my_logs_res = client.get("/api/v1/leaves/logs?scope=my", headers=emp_headers)
    assert my_logs_res.status_code == 200
    for item in my_logs_res.json():
        assert item["employee_id"] == emp_id
    print(f"[OK] /leaves/logs?scope=my strictly returned {len(my_logs_res.json())} items for employee ID {emp_id}")

    # Test type=leave vs type=wfh on /leaves/logs
    leave_only_res = client.get("/api/v1/leaves/logs?type=leave", headers=admin_headers)
    assert leave_only_res.status_code == 200
    assert all(item["kind"] == "leave" for item in leave_only_res.json())
    wfh_only_res = client.get("/api/v1/leaves/logs?type=wfh", headers=admin_headers)
    assert wfh_only_res.status_code == 200
    assert all(item["kind"] == "wfh" for item in wfh_only_res.json())
    print(f"[OK] /leaves/logs type filtering verified: {len(leave_only_res.json())} leaves, {len(wfh_only_res.json())} wfh")

    # Verify pagination headers on /leaves/applications and /leaves/wfh
    apps_headers_res = client.get("/api/v1/leaves/applications?page=1&limit=1", headers=admin_headers)
    assert apps_headers_res.status_code == 200
    assert "X-Total-Count" in apps_headers_res.headers
    assert "X-Total-Pages" in apps_headers_res.headers
    assert "X-Current-Page" in apps_headers_res.headers
    assert "X-Has-Next" in apps_headers_res.headers

    wfh_headers_res = client.get("/api/v1/leaves/wfh?page=1&limit=1", headers=admin_headers)
    assert wfh_headers_res.status_code == 200
    assert "X-Total-Count" in wfh_headers_res.headers
    assert "X-Total-Pages" in wfh_headers_res.headers
    assert "X-Current-Page" in wfh_headers_res.headers
    assert "X-Has-Next" in wfh_headers_res.headers
    print(f"[OK] Verified two-stage pagination headers on both /leaves/applications and /leaves/wfh")

    print("\n" + "=" * 60)
    print("ALL REST API V1 INTEGRATION TESTS PASSED 100% SUCCESSFULLY!")
    print("=" * 60)

if __name__ == "__main__":
    run_tests()
