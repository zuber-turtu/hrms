import type { PayrollState } from '../types';

interface StateWithPayroll {
  payroll: PayrollState;
}

export const selectSelectedMonth = (state: StateWithPayroll): number =>
  state.payroll.selectedMonth;

export const selectSelectedYear = (state: StateWithPayroll): number =>
  state.payroll.selectedYear;

