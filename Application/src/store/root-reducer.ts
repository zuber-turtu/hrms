import { combineReducers } from '@reduxjs/toolkit';
import { baseApi } from '@/services';
import { authSlice } from '@/features/auth/store/auth-slice';
import { homeSlice } from '@/features/home/store/home-slice';
import { attendanceSlice } from '@/features/attendance/store/attendance-slice';
import { leavesSlice } from '@/features/leaves/store/leaves-slice';
import { payrollSlice } from '@/features/payroll/store/payroll-slice';
import { profileSlice } from '@/features/profile/store/profile-slice';
import { documentsSlice } from '@/features/documents/store/documents-slice';

export const rootReducer = combineReducers({
  [baseApi.reducerPath]: baseApi.reducer,
  [authSlice.name]: authSlice.reducer,
  [homeSlice.name]: homeSlice.reducer,
  [attendanceSlice.name]: attendanceSlice.reducer,
  [leavesSlice.name]: leavesSlice.reducer,
  [payrollSlice.name]: payrollSlice.reducer,
  [profileSlice.name]: profileSlice.reducer,
  [documentsSlice.name]: documentsSlice.reducer,
});
