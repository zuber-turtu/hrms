import { createSlice } from '@reduxjs/toolkit';
import type { AttendanceState } from '../types';

const initialState: AttendanceState = {};

export const attendanceSlice = createSlice({
  name: 'attendance',
  initialState,
  reducers: {},
});

