import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { LeavesState } from '../types';

const initialState: LeavesState = {
  selectedLeaveTypeId: null,
  reason: '',
};

export const leavesSlice = createSlice({
  name: 'leaves',
  initialState,
  reducers: {
    setSelectedLeaveTypeId(state, action: PayloadAction<number | null>) {
      state.selectedLeaveTypeId = action.payload;
    },
    setReason(state, action: PayloadAction<string>) {
      state.reason = action.payload;
    },
    resetLeaveForm(state) {
      state.selectedLeaveTypeId = null;
      state.reason = '';
    },
  },
});

export const { setSelectedLeaveTypeId, setReason, resetLeaveForm } = leavesSlice.actions;

