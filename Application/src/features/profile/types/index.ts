export interface EmployeeProfile {
  id: number;
  employee_code?: string;
  employeeCode?: string;
  name: string;
  email: string;
  personal_email?: string;
  company_email?: string;
  role: string;
  zone_id?: number;
  hr_zone_scope?: string;
  department_id?: number;
  designation_id?: number;
  departmentName?: string;
  department_name?: string;
  designationTitle?: string;
  designation_title?: string;
  reporting_manager_id?: number;
  reporting_manager_name?: string;
  reporting_manager_role?: string;
  assigned_hr_id?: number;
  assigned_hr_name?: string;
  assigned_hr_email?: string;
  avatarUrl?: string;
  avatar_url?: string;
  phoneNumber?: string;
  phone_number?: string;
  gender?: string;
  home_address?: string;
  city?: string;
  state?: string;
  country?: string;
  qualification?: string;
  experience?: string;
  joiningDate?: string;
  joining_date?: string;
  bankName?: string;
  bank_name?: string;
  accountNumber?: string;
  account_number?: string;
  ifscCode?: string;
  ifsc_code?: string;
  aadhar_number?: string;
  pan_number?: string;
  uan_number?: string;
  emergency_contact_name?: string;
  emergency_contact?: string;
  emergency_contact_relation?: string;
  base_salary?: number;
  hra?: number;
  custom_allowances?: number;
  pf_deduction?: number;
  tax_deduction?: number;
  is_active?: boolean;
}

export interface UpdateProfilePayload {
  name?: string;
  personal_email?: string;
  phone_number?: string;
  gender?: string;
  home_address?: string;
  city?: string;
  state?: string;
  qualification?: string;
  experience?: string;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
}

export interface ProfileState {
  isEditing: boolean;
}
