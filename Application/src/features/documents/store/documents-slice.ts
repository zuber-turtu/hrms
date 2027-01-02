import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { DocumentsState } from '../types';

const initialState: DocumentsState = {
  filterStatus: 'all',
};

export const documentsSlice = createSlice({
  name: 'documents',
  initialState,
  reducers: {
    setFilterStatus(
      state,
      action: PayloadAction<'all' | 'pending' | 'verified' | 'rejected'>
    ) {
      state.filterStatus = action.payload;
    },
  },
});

export const { setFilterStatus } = documentsSlice.actions;

