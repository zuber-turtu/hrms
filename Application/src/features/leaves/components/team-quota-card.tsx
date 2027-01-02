import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button, TextInput, showAppAlert } from '@/components/ui';
import { Icon } from '@/icons';
import { formatRoleLabel } from '@/features/auth/store/selectors';
import { useTheme } from '@/theme';
import { useAdjustLeaveBalanceMutation } from '../services/leaves-api';
import type { LeaveBalance, TeamMemberQuota } from '../types';

export interface TeamQuotaCardProps {
  member: TeamMemberQuota;
  canAdjust: boolean;
  onAdjusted?: () => void;
}

export function TeamQuotaCard({ member, canAdjust, onAdjusted }: TeamQuotaCardProps) {
  const { tokens } = useTheme();
  const [editingBalance, setEditingBalance] = useState<LeaveBalance | null>(null);
  const [newTotalText, setNewTotalText] = useState('');
  const [adjustLeaveBalance, { isLoading: isSaving }] = useAdjustLeaveBalanceMutation();

  const openEditor = (bal: LeaveBalance) => {
    if (!canAdjust || !bal.id) return;
    const alloc = bal.total_allocated ?? bal.totalAllocated ?? 0;
    setEditingBalance(bal);
    setNewTotalText(String(alloc));
  };

  const handleSaveAdjustment = async () => {
    if (!editingBalance?.id) return;
    const parsed = parseFloat(newTotalText.trim());
    if (Number.isNaN(parsed) || parsed < 0) {
      showAppAlert('Invalid Quota', 'Enter a valid non-negative number of days.');
      return;
    }

    try {
      await adjustLeaveBalance({
        balanceId: editingBalance.id,
        total_allocated: parsed,
      }).unwrap();
      setEditingBalance(null);
      onAdjusted?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      showAppAlert('Update Failed', error.data?.detail || 'Could not update leave quota.');
    }
  };

  return (
    <>
      <Card variant="elevated" padding="md" style={styles.card}>
        <Stack gap="sm">
          {/* Header: Employee Name, Code & Role */}
          <Row justify="space-between" align="flex-start" gap="sm">
            <Stack gap="none" style={{ flex: 1 }}>
              <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 15 }}>
                {member.employee_name}
              </ThemedText>
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                {[member.employee_code, member.department_name].filter(Boolean).join(' • ') || 'Staff Member'}
              </ThemedText>
            </Stack>
            <Badge label={formatRoleLabel(member.role)} variant="default" />
          </Row>

          {/* Summary Metrics Row */}
          <Row gap="xs" style={[styles.summaryStrip, { backgroundColor: tokens.colors.surfaceSubtle, borderColor: tokens.colors.borderLight }]}>
            <Stack gap="none" style={styles.metricCell}>
              <ThemedText variant="caption" style={{ color: tokens.colors.successDark, fontWeight: '700', fontSize: 10 }}>
                REMAINING
              </ThemedText>
              <ThemedText variant="body" style={{ color: tokens.colors.successDark, fontWeight: '800', fontSize: 15 }}>
                {member.total_remaining}d
              </ThemedText>
            </Stack>

            <View style={[styles.divider, { backgroundColor: tokens.colors.borderLight }]} />

            <Stack gap="none" style={styles.metricCell}>
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontWeight: '700', fontSize: 10 }}>
                USED / ALLOTTED
              </ThemedText>
              <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 13 }}>
                {member.total_used} / {member.total_allocated}d
              </ThemedText>
            </Stack>

            <View style={[styles.divider, { backgroundColor: tokens.colors.borderLight }]} />

            <Stack gap="none" style={styles.metricCell}>
              <ThemedText variant="caption" style={{ color: tokens.colors.infoDark, fontWeight: '700', fontSize: 10 }}>
                WFH (YR / MO)
              </ThemedText>
              <ThemedText variant="body" style={{ color: tokens.colors.infoDark, fontWeight: '700', fontSize: 13 }}>
                {member.wfh_used_year}d / {member.wfh_used_month}d
              </ThemedText>
            </Stack>
          </Row>

          {/* Category Quota Pills */}
          {member.balances.length > 0 ? (
            <Stack gap="xs">
              <Row justify="space-between" align="center">
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 10, fontWeight: '700' }}>
                  LEAVE CATEGORIES {canAdjust ? '(TAP TO ADJUST)' : ''}
                </ThemedText>
                {member.total_pending > 0 ? (
                  <ThemedText variant="caption" style={{ color: tokens.colors.warningDark, fontSize: 10, fontWeight: '700' }}>
                    {member.total_pending}d pending
                  </ThemedText>
                ) : null}
              </Row>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillScroll}>
                {member.balances.map((bal, idx) => {
                  const code = bal.leave_type_code ?? bal.leaveTypeCode ?? 'LV';
                  const rem = bal.remaining_days ?? bal.remainingDays ?? 0;
                  const alloc = bal.total_allocated ?? bal.totalAllocated ?? 0;

                  return (
                    <Pressable
                      key={`${member.employee_id}-${bal.id ?? idx}`}
                      disabled={!canAdjust || !bal.id}
                      onPress={() => openEditor(bal)}
                      style={({ pressed }) => [
                        styles.catPill,
                        {
                          backgroundColor: tokens.colors.card,
                          borderColor: canAdjust ? tokens.colors.primaryBorder : tokens.colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Row align="center" gap="xs">
                        <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.primaryDark, fontSize: 11 }}>
                          {code}
                        </ThemedText>
                        <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text, fontSize: 11 }}>
                          {rem}/{alloc}
                        </ThemedText>
                        {canAdjust && bal.id ? (
                          <Icon name="edit" size={11} color={tokens.colors.primary} />
                        ) : null}
                      </Row>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Stack>
          ) : null}
        </Stack>
      </Card>

      {/* Quota Adjustment Modal (HR / Admin / Super Admin only) */}
      <Modal
        visible={Boolean(editingBalance)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingBalance(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setEditingBalance(null)}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: tokens.colors.card,
                borderColor: tokens.colors.border,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <Stack gap="md">
              <Row justify="space-between" align="center">
                <ThemedText variant="header" style={{ fontSize: 16 }}>
                  Adjust Leave Quota
                </ThemedText>
                <Pressable onPress={() => setEditingBalance(null)} hitSlop={8}>
                  <Icon name="close" size={20} color={tokens.colors.textMuted} />
                </Pressable>
              </Row>

              <Stack gap="xs">
                <ThemedText variant="body" style={{ fontWeight: '700' }}>
                  {member.employee_name}
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  Category: {editingBalance?.leave_type_name ?? editingBalance?.leaveTypeName ?? 'Leave'} (
                  Used: {editingBalance?.used_days ?? editingBalance?.usedDays ?? 0}d, Pending:{' '}
                  {editingBalance?.pending_days ?? 0}d)
                </ThemedText>
              </Stack>

              <TextInput
                label="Total Annual Allocation (Days)"
                value={newTotalText}
                onChangeText={setNewTotalText}
                keyboardType="decimal-pad"
                placeholder="e.g. 12"
              />

              <Row gap="sm">
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditingBalance(null)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Save Quota"
                  variant="primary"
                  onPress={handleSaveAdjustment}
                  isLoading={isSaving}
                  style={{ flex: 1 }}
                />
              </Row>
            </Stack>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
  },
  summaryStrip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
  },
  divider: {
    width: 1,
    height: 26,
  },
  pillScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  catPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
  },
});
