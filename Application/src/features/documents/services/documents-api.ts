import { baseApi } from '@/services';
import type { EmployeeDocument, DocumentType, ComplianceSummary } from '../types';

export interface TeamDocumentProgress {
  employee_id: number;
  uploaded: number;
  total: number;
}

export const documentsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getDocumentTypes: builder.query<DocumentType[], void>({
      query: () => '/documents/types',
      providesTags: ['Document'],
    }),
    getComplianceSummary: builder.query<ComplianceSummary, void>({
      query: () => '/documents/compliance-summary',
      providesTags: ['Document'],
    }),
    getTeamDocumentProgress: builder.query<TeamDocumentProgress[], void>({
      query: () => '/documents/team-progress',
      providesTags: ['Document'],
    }),
    getEmployeeDocuments: builder.query<EmployeeDocument[], number>({
      query: (empId) => `/documents/employee/${empId}`,
      providesTags: ['Document'],
    }),
    uploadEmployeeDocument: builder.mutation<
      EmployeeDocument,
      { empId: number; formData: FormData }
    >({
      query: ({ empId, formData }) => ({
        url: `/documents/employee/${empId}/upload`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['Document'],
    }),
    deleteDocument: builder.mutation<{ message: string }, number>({
      query: (documentId) => ({
        url: `/documents/${documentId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Document'],
    }),
    verifyDocument: builder.mutation<
      EmployeeDocument,
      { documentId: number; status: 'verified' | 'rejected'; rejection_reason?: string }
    >({
      query: ({ documentId, ...body }) => ({
        url: `/documents/${documentId}/verify`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Document'],
    }),
  }),
});

export const {
  useGetDocumentTypesQuery,
  useGetComplianceSummaryQuery,
  useGetTeamDocumentProgressQuery,
  useGetEmployeeDocumentsQuery,
  useUploadEmployeeDocumentMutation,
  useDeleteDocumentMutation,
  useVerifyDocumentMutation,
} = documentsApi;

