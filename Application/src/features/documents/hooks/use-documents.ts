import { useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { selectAuthUser } from '@/features/auth/store/selectors';
import {
  useGetDocumentTypesQuery,
  useGetEmployeeDocumentsQuery,
} from '../services/documents-api';
import { selectDocumentFilterStatus } from '../store/selectors';
import { setFilterStatus } from '../store/documents-slice';

export function useDocuments(employeeId?: number) {
  const dispatch = useDispatch();
  const filterStatus = useSelector(selectDocumentFilterStatus);
  const authUser = useSelector(selectAuthUser);
  const targetId = employeeId || authUser?.id;

  const { data: documentTypes = [], isLoading: isTypesLoading } =
    useGetDocumentTypesQuery();
  const {
    data: documents = [],
    isLoading: isDocsLoading,
    isError,
    refetch,
  } = useGetEmployeeDocumentsQuery(targetId ?? 0, {
    skip: !targetId,
  });

  const filteredDocuments = useMemo(() => {
    if (filterStatus === 'all') return documents;
    return documents.filter((doc) => (doc.status || '').toLowerCase() === filterStatus);
  }, [documents, filterStatus]);

  const handleFilterChange = (
    status: 'all' | 'pending' | 'verified' | 'rejected'
  ) => {
    dispatch(setFilterStatus(status));
  };

  return {
    documentTypes,
    documents: filteredDocuments,
    totalCount: documents.length,
    filterStatus,
    isLoading: isTypesLoading || isDocsLoading,
    isError,
    refetch,
    handleFilterChange,
  };
}
