from sqlalchemy import Column, Integer, String, Float, Boolean, DateTime, Date, ForeignKey
from sqlalchemy.orm import relationship as orm_relationship
from app.database import Base
from app.utils.timezone import get_ist_now

class Company(Base):
    __tablename__ = "company"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=True)
    tagline = Column(String, nullable=True)
    address = Column(String, nullable=True)
    currency_symbol = Column(String, nullable=True)
    currency_code = Column(String, nullable=True)
    working_days_per_month = Column(Integer, nullable=True)
    week_off_days = Column(String, default="5,6", nullable=True)  # Python weekday indices: 0=Mon..6=Sun (5,6 = Sat,Sun)
    standard_hours_per_day = Column(Float, nullable=True)
    half_day_threshold_hours = Column(Float, nullable=True)
    lunch_break_hours = Column(Float, default=1.0, nullable=True)
    lunch_start_time = Column(String, default="13:00", nullable=True)
    lunch_end_time = Column(String, default="14:00", nullable=True)
    support_email = Column(String, nullable=True)
    website = Column(String, nullable=True)

    # Branding Assets
    logo_url = Column(String, nullable=True)
    logo_file_id = Column(String, nullable=True)
    signature_url = Column(String, nullable=True)
    signature_file_id = Column(String, nullable=True)

    # Statutory & Tax Identification
    cin = Column(String, nullable=True)
    gstin = Column(String, nullable=True)
    pan = Column(String, nullable=True)

    # Geofencing & Office Location
    office_latitude = Column(Float, nullable=True)
    office_longitude = Column(Float, nullable=True)
    geofence_radius_meters = Column(Integer, default=200)
    geofence_enabled = Column(Boolean, default=False)
    geofence_strict_mode = Column(Boolean, default=False)

    # Dynamic Access Control & Role Permissions Matrix (JSON string)
    role_permissions = Column(String, nullable=True)

    # Employee ID Dynamic Format Configuration
    employee_id_prefix = Column(String, default="TU", nullable=True)
    employee_id_separator = Column(String, default="-", nullable=True)
    employee_id_include_year = Column(Boolean, default=True, nullable=True)
    employee_id_include_dept = Column(Boolean, default=True, nullable=True)
    employee_id_padding = Column(Integer, default=3, nullable=True)


class OfficeLocation(Base):
    __tablename__ = "office_locations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)  # e.g., "HQ - Bengaluru", "Mumbai Hub", "Warehouse 2"
    code = Column(String, nullable=True)  # e.g., "BLR-01", "MUM-01"
    address = Column(String, nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    radius_meters = Column(Integer, default=200)  # Perimeter radius in meters
    is_primary = Column(Boolean, default=False)
    is_active = Column(Boolean, default=True)


class CompanyZone(Base):
    __tablename__ = "company_zones"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False, unique=True, index=True)
    code = Column(String, nullable=False, unique=True, index=True)
    description = Column(String, nullable=True)
    is_active = Column(Boolean, default=True, index=True)
    created_at = Column(DateTime, default=get_ist_now)

    # Relational Mappings
    employees = orm_relationship("Employee", back_populates="zone")


class CompanyHoliday(Base):
    __tablename__ = "holidays"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    date = Column(Date, nullable=False, index=True)
    zone_id = Column(Integer, ForeignKey("company_zones.id"), nullable=True, index=True)
    is_optional = Column(Boolean, default=False)
    created_at = Column(DateTime, default=get_ist_now)

    zone = orm_relationship("CompanyZone")


