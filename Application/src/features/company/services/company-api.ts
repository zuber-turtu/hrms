import { baseApi } from '@/services';
import type {
  CompanyProfile,
  CompanyZone,
  Department,
  Designation,
  Colleague,
  PublicCompanyInfo,
} from '../types';

export interface CreateEmployeePayload {
  name: string;
  email: string;
  personal_email?: string;
  company_email?: string;
  password: string;
  role: string;
  department_id?: number;
  designation_id?: number;
  zone_id?: number;
  hr_zone_scope?: string;
  joining_date?: string;
  is_geofence_exempt?: boolean;

  // Profile details
  avatar_url?: string;
  gender?: string;
  phone_number?: string;
  home_address?: string;
  city?: string;
  state?: string;
  country?: string;
  qualification?: string;
  experience?: string;
  aadhar_number?: string;
  pan_number?: string;
  uan_number?: string;

  // Emergency contact
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;

  // Bank account
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;

  // Salary breakdown
  base_salary?: number;
  hra?: number;
  custom_allowances?: number;
  pf_deduction?: number;
  tax_deduction?: number;
}

export interface GetEmployeesPageParams {
  q?: string;
  page?: number;
  limit?: number;
  manageable_only?: boolean;
}

export interface PaginatedEmployeesResponse {
  items: Colleague[];
  totalCount: number;
  hasNext: boolean;
}

export const companyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPublicCompanyInfo: builder.query<PublicCompanyInfo, void>({
      query: () => '/company/public',
    }),
    getCompanyProfile: builder.query<CompanyProfile, void>({
      query: () => '/company/profile',
      providesTags: ['Company'],
    }),
    getCompanyZones: builder.query<CompanyZone[], void>({
      query: () => '/company/zones',
      providesTags: ['Company'],
    }),
    getDepartments: builder.query<Department[], void>({
      query: () => '/departments',
      providesTags: ['Company'],
    }),
    createDepartment: builder.mutation<Department, { name: string; code?: string }>({
      query: (body) => ({
        url: '/departments',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Company', 'Audit'],
    }),
    deleteDepartment: builder.mutation<{ message: string }, number>({
      query: (deptId) => ({
        url: `/departments/${deptId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Company', 'Audit'],
    }),
    createDesignation: builder.mutation<Designation, { deptId: number; title: string }>({
      query: ({ deptId, title }) => ({
        url: `/departments/${deptId}/designations`,
        method: 'POST',
        body: { title },
      }),
      invalidatesTags: ['Company', 'Audit'],
    }),
    getEmployees: builder.query<Colleague[], { q?: string } | void>({
      query: (params) => ({
        url: '/employees',
        params: params?.q ? { q: params.q } : undefined,
      }),
      providesTags: ['Company'],
    }),
    getEmployeesPage: builder.query<
      PaginatedEmployeesResponse,
      GetEmployeesPageParams | void
    >({
      query: (params) => ({
        url: '/employees',
        params: params || undefined,
      }),
      transformResponse: (
        response: Colleague[],
        meta?: { response?: Response }
      ): PaginatedEmployeesResponse => {
        const rawItems = Array.isArray(response) ? response : [];
        const totalHeader = meta?.response?.headers?.get('X-Total-Count');
        const hasNextHeader = meta?.response?.headers?.get('X-Has-Next');
        const parsedTotal = totalHeader ? parseInt(totalHeader, 10) : NaN;
        return {
          items: rawItems,
          totalCount: Number.isNaN(parsedTotal) ? rawItems.length : parsedTotal,
          hasNext: hasNextHeader === 'true',
        };
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        const { page, ...rest } = (queryArgs as GetEmployeesPageParams) || {};
        return `${endpointName}-${JSON.stringify(rest)}`;
      },
      merge: (currentCache, newResult, { arg }) => {
        const page = (arg as GetEmployeesPageParams)?.page;
        if (!page || page === 1) {
          return newResult;
        }
        const existingIds = new Set(currentCache.items.map((item) => item.id));
        for (const item of newResult.items) {
          if (!existingIds.has(item.id)) {
            currentCache.items.push(item);
          }
        }
        currentCache.totalCount = newResult.totalCount;
        currentCache.hasNext = newResult.hasNext;
      },
      forceRefetch: ({ currentArg, previousArg }) => currentArg !== previousArg,
      providesTags: ['Company'],
    }),
    getEmployeeById: builder.query<any, number>({
      query: (empId) => `/employees/${empId}`,
      providesTags: (result, error, id) => [{ type: 'Company', id }],
    }),
    createEmployee: builder.mutation<Colleague, CreateEmployeePayload>({
      query: (body) => ({
        url: '/employees',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Company', 'Audit'],
    }),
    updateEmployee: builder.mutation<Colleague, { empId: number; data: Partial<CreateEmployeePayload> }>({
      query: ({ empId, data }) => ({
        url: `/employees/${empId}`,
        method: 'PUT',
        body: data,
      }),
      invalidatesTags: ['Company', 'Profile', 'Audit'],
    }),
    uploadEmployeeAvatar: builder.mutation<Colleague, { empId: number; formData: FormData }>({
      query: ({ empId, formData }) => ({
        url: `/employees/${empId}/avatar`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['Company', 'Profile'],
    }),
    adminResetPassword: builder.mutation<
      { message: string },
      { empId: number; new_password: string }
    >({
      query: ({ empId, new_password }) => ({
        url: `/employees/${empId}/reset-password`,
        method: 'POST',
        body: { new_password },
      }),
      invalidatesTags: ['Audit'],
    }),
  }),
});

export const {
  useGetPublicCompanyInfoQuery,
  useGetCompanyProfileQuery,
  useGetCompanyZonesQuery,
  useGetDepartmentsQuery,
  useCreateDepartmentMutation,
  useDeleteDepartmentMutation,
  useCreateDesignationMutation,
  useGetEmployeesQuery,
  useGetEmployeesPageQuery,
  useGetEmployeeByIdQuery,
  useCreateEmployeeMutation,
  useUpdateEmployeeMutation,
  useUploadEmployeeAvatarMutation,
  useAdminResetPasswordMutation,
} = companyApi;
