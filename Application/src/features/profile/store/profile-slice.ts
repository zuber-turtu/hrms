import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ProfileState } from '../types';

const initialState: ProfileState = {
  isEditing: false,
};

export const profileSlice = createSlice({
  name: 'profile',
  initialState,
  reducers: {
    setIsEditing(state, action: PayloadAction<boolean>) {
      state.isEditing = action.payload;
    },
  },
});

export const { setIsEditing } = profileSlice.actions;

