import { baseApi } from '@/services';
import type { EmployeeProfile, UpdateProfilePayload } from '../types';

export const profileApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getEmployeeProfile: builder.query<EmployeeProfile, void>({
      query: () => '/auth/me',
      providesTags: ['Profile'],
    }),
    updateProfile: builder.mutation<EmployeeProfile, { id: number; data: UpdateProfilePayload }>({
      query: ({ id, data }) => ({
        url: `/employees/${id}`,
        method: 'PUT',
        body: data,
      }),
      invalidatesTags: ['Profile', 'Company'],
    }),
    uploadAvatar: builder.mutation<EmployeeProfile, { id: number; formData: FormData }>({
      query: ({ id, formData }) => ({
        url: `/employees/${id}/avatar`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['Profile', 'Company'],
    }),
    changePassword: builder.mutation<
      { message: string },
      { current_password: string; new_password: string }
    >({
      query: (body) => ({
        url: '/auth/change-password',
        method: 'POST',
        body,
      }),
    }),
  }),
});

export const {
  useGetEmployeeProfileQuery,
  useUpdateProfileMutation,
  useUploadAvatarMutation,
  useChangePasswordMutation,
} = profileApi;
