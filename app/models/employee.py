from sqlalchemy import Column, Integer, String, Boolean, Date, Float, ForeignKey, DateTime, Index
from sqlalchemy.orm import relationship as orm_relationship
from app.database import Base
from app.utils.timezone import get_ist_today

class Employee(Base):
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    personal_email = Column(String, unique=True, index=True, nullable=True)
    company_email = Column(String, unique=True, index=True, nullable=True)
    hashed_password = Column(String, nullable=False)
    
    # Roles: super_admin, admin, hr, hr_admin, manager, employee, intern
    role = Column(String, default="employee", index=True)
    is_active = Column(Boolean, default=True, index=True)
    
    name = Column(String, nullable=False, index=True)
    joining_date = Column(Date, default=get_ist_today, index=True)
    leaving_date = Column(Date, nullable=True)
    
    # Foreign Keys to Department, Designation & CompanyZone
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True, index=True)
    designation_id = Column(Integer, ForeignKey("designations.id"), nullable=True, index=True)
    zone_id = Column(Integer, ForeignKey("company_zones.id"), nullable=True, index=True)
    
    # HR Scoping: 'all' (universal access across all zones) or 'zone_only' (scoped to zone_id)
    hr_zone_scope = Column(String, default="all")

    # Hybrid Reporting & HR Ownership (NULL = Auto fallback to Dept Manager / Zone HR)
    reporting_manager_id = Column(Integer, ForeignKey("employees.id"), nullable=True, index=True)
    assigned_hr_id = Column(Integer, ForeignKey("employees.id"), nullable=True, index=True)

    # Auth & Security details
    token_version = Column(Integer, default=1, nullable=False)
    reset_token = Column(String, nullable=True)
    reset_token_expiry = Column(DateTime, nullable=True)

    # Relational Mappings
    reporting_manager = orm_relationship("Employee", remote_side=[id], foreign_keys=[reporting_manager_id])
    assigned_hr = orm_relationship("Employee", remote_side=[id], foreign_keys=[assigned_hr_id])
    zone = orm_relationship("CompanyZone", back_populates="employees")
    department = orm_relationship("Department", back_populates="employees")
    designation = orm_relationship("Designation", back_populates="employees")
    profile = orm_relationship("EmployeeProfile", back_populates="employee", uselist=False, cascade="all, delete-orphan")
    bank_account = orm_relationship("EmployeeBankAccount", back_populates="employee", uselist=False, cascade="all, delete-orphan")
    emergency_contacts = orm_relationship("EmployeeEmergencyContact", back_populates="employee", cascade="all, delete-orphan")
    salary_structure = orm_relationship("SalaryStructure", back_populates="employee", uselist=False, cascade="all, delete-orphan")
    
    attendances = orm_relationship("Attendance", back_populates="employee", cascade="all, delete-orphan")
    payslips = orm_relationship("Payslip", back_populates="employee", cascade="all, delete-orphan")

    __table_args__ = (
        Index("idx_emp_dept_role", "department_id", "role"),
    )


    # Backward compatibility properties for templates and helper access
    @property
    def avatar_url(self):
        if not self.profile or not self.profile.avatar_url:
            return None
        url = self.profile.avatar_url
        if url.startswith("/static/"):
            return url
        if "googleusercontent.com" in url or "google.com" in url:
            return url
        # For cloud/S3 storage, route through server avatar endpoint to generate signed URLs or stream
        return f"/employees/{self.id}/avatar"

    @property
    def phone_number(self):
        return self.profile.phone_number if self.profile else None

    @property
    def home_address(self):
        return self.profile.home_address if self.profile else None

    @property
    def city(self):
        return self.profile.city if self.profile else None

    @property
    def state(self):
        return self.profile.state if self.profile else None

    @property
    def country(self):
        return self.profile.country if self.profile else None

    @property
    def gender(self):
        return self.profile.gender if self.profile else None

    @property
    def qualification(self):
        return self.profile.qualification if self.profile else None

    @property
    def experience(self):
        return self.profile.experience if self.profile else None

    @property
    def aadhar_number(self):
        return self.profile.aadhar_number if self.profile else None

    @property
    def pan_number(self):
        return self.profile.pan_number if self.profile else None

    @property
    def uan_number(self):
        return self.profile.uan_number if self.profile else None

    @property
    def bank_name(self):
        return self.bank_account.bank_name if self.bank_account else None

    @property
    def account_number(self):
        return self.bank_account.account_number if self.bank_account else None

    @property
    def ifsc_code(self):
        return self.bank_account.ifsc_code if self.bank_account else None

    @property
    def emergency_contact(self):
        if self.emergency_contacts and len(self.emergency_contacts) > 0:
            return self.emergency_contacts[0].phone_number
        return None

    @property
    def emergency_contact_name(self):
        if self.emergency_contacts and len(self.emergency_contacts) > 0:
            return self.emergency_contacts[0].contact_name
        return None

    @property
    def emergency_contact_relation(self):
        if self.emergency_contacts and len(self.emergency_contacts) > 0:
            return self.emergency_contacts[0].relationship
        return None

    @property
    def base_salary(self):
        return self.salary_structure.base_salary if self.salary_structure else 0.0

    @property
    def hra(self):
        return self.salary_structure.hra if self.salary_structure else 0.0

    @property
    def custom_allowances(self):
        return self.salary_structure.custom_allowances if self.salary_structure else 0.0

    @property
    def pf_deduction(self):
        return self.salary_structure.pf_deduction if self.salary_structure else 0.0

    @property
    def tax_deduction(self):
        return self.salary_structure.tax_deduction if self.salary_structure else 0.0

    @property
    def is_geofence_exempt(self):
        if self.role == "super_admin":
            return True
        return self.profile.is_geofence_exempt if self.profile else False

    @is_geofence_exempt.setter
    def is_geofence_exempt(self, value: bool):
        from app.models.employee import EmployeeProfile
        if not self.profile:
            self.profile = EmployeeProfile(employee_id=self.id)
        self.profile.is_geofence_exempt = value

    @property
    def is_super_admin(self) -> bool:
        return self.role == "super_admin"

    @property
    def is_attendance_exempt(self) -> bool:
        return self.role == "super_admin"

    @property
    def is_payroll_exempt(self) -> bool:
        return self.role == "super_admin"

    @property
    def hierarchy_level(self) -> int:
        levels = {
            "super_admin": 7,
            "admin": 6,
            "hr_admin": 5,
            "hr": 4,
            "manager": 3,
            "employee": 2,
            "intern": 1,
        }
        return levels.get(self.role, 1)


class EmployeeProfile(Base):
    __tablename__ = "employee_profiles"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), unique=True, index=True, nullable=False)
    
    phone_number = Column(String, nullable=True)
    gender = Column(String, nullable=True)
    home_address = Column(String, nullable=True)
    city = Column(String, nullable=True)
    state = Column(String, nullable=True)
    country = Column(String, nullable=True)
    qualification = Column(String, nullable=True)
    experience = Column(String, nullable=True)
    aadhar_number = Column(String, nullable=True)
    pan_number = Column(String, nullable=True)
    uan_number = Column(String, nullable=True)
    avatar_url = Column(String, nullable=True)
    photo_file_id = Column(String, nullable=True)

    # Remote / Field Staff Exemption
    is_geofence_exempt = Column(Boolean, default=False)

    employee = orm_relationship("Employee", back_populates="profile")


class EmployeeBankAccount(Base):
    __tablename__ = "employee_bank_accounts"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), unique=True, index=True, nullable=False)
    
    bank_name = Column(String, nullable=True)
    account_number = Column(String, nullable=True)
    ifsc_code = Column(String, nullable=True)

    employee = orm_relationship("Employee", back_populates="bank_account")


class EmployeeEmergencyContact(Base):
    __tablename__ = "employee_emergency_contacts"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), index=True, nullable=False)
    
    contact_name = Column(String, nullable=True)
    relationship = Column(String, nullable=True)
    phone_number = Column(String, nullable=True)
    is_primary = Column(Boolean, default=True)

    employee = orm_relationship("Employee", back_populates="emergency_contacts")


class SalaryStructure(Base):
    __tablename__ = "salary_structures"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), unique=True, index=True, nullable=False)
    
    base_salary = Column(Float, default=0.0)
    hra = Column(Float, default=0.0)
    custom_allowances = Column(Float, default=0.0)
    pf_deduction = Column(Float, default=0.0)
    tax_deduction = Column(Float, default=0.0)
    effective_date = Column(Date, default=get_ist_today)

    employee = orm_relationship("Employee", back_populates="salary_structure")
