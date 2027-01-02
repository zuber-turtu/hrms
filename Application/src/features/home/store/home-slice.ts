import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { HomeState } from '../types';

const initialState: HomeState = {
  isRefreshing: false,
};

export const homeSlice = createSlice({
  name: 'home',
  initialState,
  reducers: {
    setIsRefreshing(state, action: PayloadAction<boolean>) {
      state.isRefreshing = action.payload;
    },
  },
});

export const { setIsRefreshing } = homeSlice.actions;

