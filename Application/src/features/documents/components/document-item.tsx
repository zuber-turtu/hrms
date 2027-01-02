import React, { useState } from 'react';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button, showAppAlert } from '@/components/ui';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import { viewAuthorizedDocument } from '../utils/view-document';
import type { EmployeeDocument } from '../types';

export interface DocumentItemProps {
  document: EmployeeDocument;
  canVerify?: boolean;
  canDelete?: boolean;
  onVerify?: (status: 'verified' | 'rejected') => void;
  onDelete?: () => void;
}

export function DocumentItem({
  document,
  canVerify,
  canDelete,
  onVerify,
  onDelete,
}: DocumentItemProps) {
  const { tokens } = useTheme();
  const badgeVariants: Record<string, 'warning' | 'success' | 'error' | 'default'> = {
    pending: 'warning',
    verified: 'success',
    approved: 'success',
    rejected: 'error',
  };

  const status = (document.status || 'pending').toLowerCase();
  const title =
    document.custom_title ||
    document.customTitle ||
    document.title ||
    document.file_name ||
    document.fileName ||
    'Document';

  const uploadDate = document.uploaded_at ?? document.uploadedAt ?? document.created_at;
  const sizeFormatted =
    document.file_size_formatted ||
    (typeof (document.file_size ?? document.fileSize) === 'number'
      ? `${(((document.file_size ?? document.fileSize) as number) / 1024).toFixed(1)} KB`
      : '--');

  const reason = document.rejection_reason ?? document.rejectionReason;

  const [isViewing, setIsViewing] = useState(false);

  const handleOpenDoc = async () => {
    setIsViewing(true);
    try {
      await viewAuthorizedDocument(document);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to open document.';
      showAppAlert(
        'Unable to Open Document',
        msg.includes('403') || msg.includes('401')
          ? 'You do not have permission to view this document.'
          : msg,
        undefined,
        { type: 'error' }
      );
    } finally {
      setIsViewing(false);
    }
  };

  return (
    <Card variant="elevated" padding="md">
      <Stack gap="xs">
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="body" style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
            {title}
          </ThemedText>
          <Badge
            label={status}
            variant={badgeVariants[status] ?? 'default'}
            showDot
          />
        </Row>
        <Row justify="space-between">
          <ThemedText variant="caption">
            Uploaded: {formatDate(uploadDate)}
          </ThemedText>
          <ThemedText variant="caption">{sizeFormatted}</ThemedText>
        </Row>
        {reason ? (
          <ThemedText variant="caption" style={{ color: tokens.colors.error, fontWeight: '600' }}>
            Note: {reason}
          </ThemedText>
        ) : null}

        <Row gap="xs" style={{ marginTop: 6 }}>
          <Button
            title="View Document"
            icon="visibility"
            variant="outline"
            size="sm"
            isLoading={isViewing}
            disabled={isViewing}
            onPress={handleOpenDoc}
            style={{ flex: 1 }}
          />
          {canDelete && onDelete ? (
            <Button
              title="Delete"
              icon="delete"
              variant="outline"
              size="sm"
              onPress={onDelete}
            />
          ) : null}
        </Row>

        {canVerify && status === 'pending' && onVerify ? (
          <Row gap="xs" style={{ marginTop: 4 }}>
            <Button
              title="Reject"
              icon="close"
              variant="outline"
              size="sm"
              onPress={() => onVerify('rejected')}
              style={{ flex: 1 }}
            />
            <Button
              title="Verify"
              icon="check"
              variant="primary"
              size="sm"
              onPress={() => onVerify('verified')}
              style={{ flex: 1 }}
            />
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}
