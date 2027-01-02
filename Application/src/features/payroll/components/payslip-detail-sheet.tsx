import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Alert, Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  StorageAccessFramework,
  readAsStringAsync,
  EncodingType,
} from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useSelector } from 'react-redux';
import { Sheet, Button, Badge } from '@/components/ui';
import { Stack, Row, Divider } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { formatCurrency, secureStorage } from '@/lib';
import { API_BASE_URL, STORAGE_KEYS } from '@/constants';
import { useTheme } from '@/theme';
import { selectIsHrOrAdmin } from '@/features/auth/store/selectors';
import { useUpdatePayslipStatusMutation } from '../services/payroll-api';
import type { Payslip } from '../types';

export interface PayslipDetailSheetProps {
  visible: boolean;
  onClose: () => void;
  payslip: Payslip | null;
  onStatusChanged?: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function PayslipDetailSheet({
  visible,
  onClose,
  payslip,
  onStatusChanged,
}: PayslipDetailSheetProps) {
  const { tokens } = useTheme();
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const [updateStatus, { isLoading: isUpdating }] = useUpdatePayslipStatusMutation();
  const [pdfAction, setPdfAction] = useState<'view' | 'download' | null>(null);

  const cleanupCachedPayslips = (excludeUri?: string) => {
    try {
      const cacheDir = new Directory(Paths.cache);
      for (const entry of cacheDir.list()) {
        if (
          entry instanceof File &&
          entry.name.startsWith('Payslip_') &&
          entry.name.endsWith('.pdf') &&
          entry.uri !== excludeUri
        ) {
          entry.delete();
        }
      }
    } catch {
      // Ignore cache cleanup errors
    }
  };

  useEffect(() => {
    if (!visible) {
      cleanupCachedPayslips();
    }
  }, [visible]);

  if (!payslip) return null;

  const monthLabel = `${MONTH_NAMES[payslip.month - 1] ?? payslip.month} ${payslip.year}`;
  const status = (payslip.status || 'draft').toLowerCase();
  const basic = payslip.basic ?? 0;
  const hra = payslip.hra ?? 0;
  const allowances = payslip.allowances ?? 0;
  const bonus = payslip.bonus ?? 0;
  const totalEarnings = basic + hra + allowances + bonus;

  const pf = payslip.pf ?? 0;
  const tax = payslip.tax ?? 0;
  const otherDeductions = payslip.other_deductions ?? payslip.otherDeductions ?? 0;
  const totalDeductions = pf + tax + otherDeductions;

  const netSalary = payslip.net_salary ?? payslip.netSalary ?? (totalEarnings - totalDeductions);
  const daysWorked = payslip.days_worked ?? payslip.daysWorked ?? 0;
  const payableDays = payslip.payable_days ?? payslip.payableDays ?? 22;

  const fetchAuthorizedPdf = async () => {
    const token = await secureStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
    if (!token) {
      throw new Error('Authentication required. Please sign in again.');
    }
    const url = `${API_BASE_URL}/payroll/payslips/${payslip.id}/pdf`;
    const filename = `Payslip_${payslip.year}_${String(payslip.month).padStart(2, '0')}_${payslip.id}.pdf`;
    const targetFile = new File(Paths.cache, filename);
    cleanupCachedPayslips(targetFile.uri);
    const downloaded = await File.downloadFileAsync(url, targetFile, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
    });
    return { file: downloaded, filename };
  };

  const handleViewPdf = async () => {
    setPdfAction('view');
    try {
      const { file: downloaded } = await fetchAuthorizedPdf();
      const canPreview = await File.canPreview(downloaded);
      if (canPreview) {
        await File.preview(downloaded, {
          mimeType: 'application/pdf',
          title: `Payslip - ${monthLabel}`,
        });
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloaded.uri, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: `View Payslip - ${monthLabel}`,
        });
      } else {
        Alert.alert('Unavailable', 'No PDF viewer is available on this device.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not load PDF payslip.';
      Alert.alert(
        'Unable to Open PDF',
        msg.includes('403') || msg.includes('401')
          ? 'You do not have permission to view this payslip.'
          : msg
      );
    } finally {
      setPdfAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    setPdfAction('download');
    try {
      const { file: downloaded, filename } = await fetchAuthorizedPdf();

      if (Platform.OS === 'android') {
        const DIR_KEY = 'PAYROLL_DOWNLOAD_DIR_URI';
        let dirUri = await secureStorage.getItem(DIR_KEY);

        const saveToSaf = async (targetDirUri: string) => {
          const base64Data = await readAsStringAsync(downloaded.uri, {
            encoding: EncodingType.Base64,
          });
          const destUri = await StorageAccessFramework.createFileAsync(
            targetDirUri,
            filename,
            'application/pdf'
          );
          await StorageAccessFramework.writeAsStringAsync(destUri, base64Data, {
            encoding: EncodingType.Base64,
          });
        };

        let saved = false;
        if (dirUri) {
          try {
            await saveToSaf(dirUri);
            saved = true;
          } catch {
            dirUri = null;
          }
        }

        if (!saved) {
          const perm = await StorageAccessFramework.requestDirectoryPermissionsAsync();
          if (!perm.granted || !perm.directoryUri) {
            return;
          }
          await secureStorage.setItem(DIR_KEY, perm.directoryUri);
          await saveToSaf(perm.directoryUri);
        }

        cleanupCachedPayslips();
        Alert.alert('Downloaded', `${filename} saved to your Downloads folder.`);
      } else {
        const docFile = new File(Paths.document, filename);
        downloaded.copy(docFile);
        cleanupCachedPayslips();
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(docFile.uri, {
            mimeType: 'application/pdf',
            UTI: 'com.adobe.pdf',
            dialogTitle: `Save Payslip - ${monthLabel}`,
          });
        } else {
          Alert.alert('Downloaded', `${filename} saved to app documents.`);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not download PDF payslip.';
      Alert.alert(
        'Download Failed',
        msg.includes('403') || msg.includes('401')
          ? 'You do not have permission to download this payslip.'
          : msg
      );
    } finally {
      setPdfAction(null);
    }
  };

  const handleTransitionStatus = async (nextStatus: 'finalized' | 'paid') => {
    try {
      await updateStatus({ payslip_ids: [payslip.id], status: nextStatus }).unwrap();
      Alert.alert(
        'Payslip Updated',
        `Payslip status changed to ${nextStatus.toUpperCase()}.`
      );
      onStatusChanged?.();
      onClose();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Update Failed', error.data?.detail || 'Could not update payslip status.');
    }
  };

  const footerActions = (
    <Stack gap="xs">
      {isHrOrAdmin && status === 'draft' ? (
        <Button
          title="Finalize Payslip"
          icon="check_circle"
          variant="primary"
          size="md"
          isLoading={isUpdating}
          onPress={() => handleTransitionStatus('finalized')}
        />
      ) : null}

      {isHrOrAdmin && status === 'finalized' ? (
        <Button
          title="Mark as Paid"
          icon="payments"
          variant="primary"
          size="md"
          isLoading={isUpdating}
          onPress={() => handleTransitionStatus('paid')}
        />
      ) : null}

      {status !== 'draft' ? (
        <Row gap="xs">
          <Button
            title="View PDF"
            icon="visibility"
            variant="outline"
            size="md"
            style={{ flex: 1 }}
            isLoading={pdfAction === 'view'}
            disabled={pdfAction !== null}
            onPress={handleViewPdf}
          />
          <Button
            title="Download PDF"
            icon="download"
            variant="outline"
            size="md"
            style={{ flex: 1 }}
            isLoading={pdfAction === 'download'}
            disabled={pdfAction !== null}
            onPress={handleDownloadPdf}
          />
        </Row>
      ) : null}
    </Stack>
  );

  return (
    <Sheet visible={visible} onClose={onClose} title={monthLabel} footer={footerActions}>
      <Stack gap="md">
        <Row justify="space-between" align="center">
          <Stack gap="none" style={{ flex: 1 }}>
            {payslip.employee_name ? (
              <ThemedText variant="body" style={{ fontWeight: '700' }}>
                {payslip.employee_name}
              </ThemedText>
            ) : null}
            <ThemedText variant="caption">
              Working Days: {daysWorked} / {payableDays}
            </ThemedText>
          </Stack>
          <Badge
            label={status}
            variant={status === 'paid' ? 'success' : status === 'finalized' ? 'info' : 'warning'}
            showDot
          />
        </Row>

        <View
          style={[
            styles.netSalaryCard,
            { backgroundColor: tokens.colors.primaryDark },
          ]}
        >
          <ThemedText variant="caption" style={{ color: tokens.colors.onDarkMuted, fontWeight: '700' }}>
            NET TAKE-HOME SALARY
          </ThemedText>
          <ThemedText
            variant="title"
            style={{
              fontSize: 30,
              fontWeight: '800',
              color: tokens.colors.onDarkAccent,
              marginVertical: 4,
              fontVariant: ['tabular-nums'],
            }}
          >
            {formatCurrency(netSalary)}
          </ThemedText>
        </View>

        <Divider />

        <Stack gap="xs">
          <ThemedText variant="header" style={{ fontSize: 15 }}>
            Earnings
          </ThemedText>
          <Row justify="space-between">
            <ThemedText variant="muted">Basic Salary</ThemedText>
            <ThemedText variant="body" style={styles.num}>{formatCurrency(basic)}</ThemedText>
          </Row>
          <Row justify="space-between">
            <ThemedText variant="muted">House Rent Allowance (HRA)</ThemedText>
            <ThemedText variant="body" style={styles.num}>{formatCurrency(hra)}</ThemedText>
          </Row>
          {allowances > 0 ? (
            <Row justify="space-between">
              <ThemedText variant="muted">Special Allowances</ThemedText>
              <ThemedText variant="body" style={styles.num}>{formatCurrency(allowances)}</ThemedText>
            </Row>
          ) : null}
          {bonus > 0 ? (
            <Row justify="space-between">
              <ThemedText variant="muted">Bonus</ThemedText>
              <ThemedText variant="body" style={styles.num}>{formatCurrency(bonus)}</ThemedText>
            </Row>
          ) : null}
          <Row
            justify="space-between"
            style={[styles.subtotalRow, { borderTopColor: tokens.colors.border }]}
          >
            <ThemedText variant="body" style={{ fontWeight: '600' }}>
              Gross Earnings
            </ThemedText>
            <ThemedText
              variant="body"
              style={[styles.num, { fontWeight: '700', color: tokens.colors.successDark }]}
            >
              {formatCurrency(totalEarnings)}
            </ThemedText>
          </Row>
        </Stack>

        <Divider />

        <Stack gap="xs">
          <ThemedText variant="header" style={{ fontSize: 15 }}>
            Deductions
          </ThemedText>
          <Row justify="space-between">
            <ThemedText variant="muted">Provident Fund (PF)</ThemedText>
            <ThemedText variant="body" style={styles.num}>{formatCurrency(pf)}</ThemedText>
          </Row>
          <Row justify="space-between">
            <ThemedText variant="muted">Income Tax / TDS</ThemedText>
            <ThemedText variant="body" style={styles.num}>{formatCurrency(tax)}</ThemedText>
          </Row>
          {otherDeductions > 0 ? (
            <Row justify="space-between">
              <ThemedText variant="muted">Other Deductions</ThemedText>
              <ThemedText variant="body" style={styles.num}>{formatCurrency(otherDeductions)}</ThemedText>
            </Row>
          ) : null}
          <Row
            justify="space-between"
            style={[styles.subtotalRow, { borderTopColor: tokens.colors.border }]}
          >
            <ThemedText variant="body" style={{ fontWeight: '600' }}>
              Total Deductions
            </ThemedText>
            <ThemedText
              variant="body"
              style={[styles.num, { fontWeight: '700', color: tokens.colors.errorDark }]}
            >
              {formatCurrency(totalDeductions)}
            </ThemedText>
          </Row>
        </Stack>
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  netSalaryCard: {
    padding: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  subtotalRow: {
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  num: {
    fontVariant: ['tabular-nums'],
  },
});
