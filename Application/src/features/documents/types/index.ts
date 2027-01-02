export interface EmployeeDocument {
  id: number;
  employee_id?: number;
  employeeId?: number;
  documentTypeId?: number;
  document_type_id?: number;
  customTitle?: string;
  custom_title?: string;
  title?: string;
  fileName?: string;
  file_name?: string;
  fileUrl?: string;
  file_url?: string;
  fileSize?: number;
  file_size?: number;
  file_size_formatted?: string;
  mime_type?: string;
  status: 'pending' | 'verified' | 'rejected' | string;
  rejectionReason?: string;
  rejection_reason?: string;
  uploadedAt?: string;
  uploaded_at?: string;
  created_at?: string;
}

export interface DocumentType {
  id: number;
  title: string;
  code: string;
  description?: string | null;
  category: string;
  isMandatory?: boolean;
  is_mandatory?: boolean;
  who_uploads?: 'employee' | 'admin_only' | string;
  allowed_extensions?: string;
  max_file_size_mb?: number;
  max_file_size_kb?: number | null;
  department_id?: number | null;
  is_active?: boolean;
  display_order?: number;
}

export interface DocumentsState {
  filterStatus: 'all' | 'pending' | 'verified' | 'rejected';
}

export interface ComplianceSummary {
  total_employees: number;
  fully_compliant_employees: number;
  compliance_rate: number;
  total_documents_uploaded: number;
  pending_verifications: number;
  rejected_documents: number;
}

