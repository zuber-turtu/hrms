import type { DocumentsState } from '../types';

interface StateWithDocuments {
  documents: DocumentsState;
}

export const selectDocumentFilterStatus = (
  state: StateWithDocuments
): 'all' | 'pending' | 'verified' | 'rejected' => state.documents.filterStatus;

