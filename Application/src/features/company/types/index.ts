export interface CompanyProfile {
  id: number;
  name?: string;
  tagline?: string;
  address?: string;
  currency_symbol?: string;
  currency_code?: string;
  working_days_per_month?: number;
  standard_hours_per_day?: number;
  half_day_threshold_hours?: number;
  lunch_break_hours?: number;
  lunch_start_time?: string;
  lunch_end_time?: string;
  support_email?: string;
  website?: string;
  cin?: string;
  gstin?: string;
  pan?: string;
  office_latitude?: number;
  office_longitude?: number;
  geofence_radius_meters?: number;
  geofence_enabled?: boolean;
  geofence_strict_mode?: boolean;
}

export interface PublicCompanyInfo {
  name?: string;
  tagline?: string;
  logo_url?: string;
  support_email?: string;
}

export interface CompanyZone {
  id: number;
  name: string;
  code: string;
  description?: string;
}

export interface Designation {
  id: number;
  title: string;
  department_id?: number;
}

export interface Department {
  id: number;
  name: string;
  code?: string;
  designations: Designation[];
}

export interface Colleague {
  id: number;
  name: string;
  email: string;
  role: string;
  department_id?: number;
  department_name?: string;
  designation_title?: string;
  phone_number?: string;
  avatar_url?: string;
  is_active: boolean;
}
