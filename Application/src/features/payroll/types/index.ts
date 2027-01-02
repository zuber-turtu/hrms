export interface Payslip {
  id: number;
  month: number;
  year: number;
  payableDays?: number;
  payable_days?: number;
  daysWorked?: number;
  days_worked?: number;
  basic?: number;
  hra?: number;
  allowances?: number;
  bonus?: number;
  pf?: number;
  tax?: number;
  otherDeductions?: number;
  other_deductions?: number;
  netSalary?: number;
  net_salary?: number;
  status: 'draft' | 'finalized' | 'paid' | string;
  generated_on?: string;
  employee_name?: string;
  employee_email?: string;
  department_name?: string;
  designation_title?: string;
}

export interface PayrollSummary {
  month?: number | null;
  year?: number | null;
  total_records: number;
  total_net: number;
  draft_count: number;
  finalized_count: number;
  payslips: Payslip[];
}

export interface PayrollState {
  selectedMonth: number;
  selectedYear: number;
}
