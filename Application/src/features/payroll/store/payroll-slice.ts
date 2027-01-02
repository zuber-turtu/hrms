import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { PayrollState } from '../types';

const currentDate = new Date();

const initialState: PayrollState = {
  selectedMonth: currentDate.getMonth() + 1,
  selectedYear: currentDate.getFullYear(),
};

export const payrollSlice = createSlice({
  name: 'payroll',
  initialState,
  reducers: {
    setSelectedMonth(state, action: PayloadAction<number>) {
      state.selectedMonth = action.payload;
    },
    setSelectedYear(state, action: PayloadAction<number>) {
      state.selectedYear = action.payload;
    },
  },
});

export const { setSelectedMonth, setSelectedYear } = payrollSlice.actions;

