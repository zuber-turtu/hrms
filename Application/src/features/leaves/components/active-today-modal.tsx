import React, { useState, useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button, EmptyState, SegmentedControl } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication, WfhRequest } from '../types';

export interface ActiveTodayModalProps {
  visible: boolean;
  onClose: () => void;
  activeLeaves: LeaveApplication[];
  activeWfh: WfhRequest[];
  onShowDetail: (
    item: { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest }
  ) => void;
}

export function ActiveTodayModal({
  visible,
  onClose,
  activeLeaves,
  activeWfh,
  onShowDetail,
}: ActiveTodayModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const totalCount = activeLeaves.length + activeWfh.length;
  const [activeTab, setActiveTab] = useState<'leaves' | 'wfh'>('leaves');

  useEffect(() => {
    if (visible) {
      setActiveTab(activeLeaves.length === 0 && activeWfh.length > 0 ? 'wfh' : 'leaves');
    }
  }, [visible, activeLeaves.length, activeWfh.length]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.colors.background,
              borderColor: tokens.colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Header */}
          <Row
            justify="space-between"
            align="center"
            style={[styles.header, { borderBottomColor: tokens.colors.borderLight }]}
          >
            <Stack gap="none">
              <ThemedText variant="header" style={{ fontSize: 17 }}>
                Off & Remote Today
              </ThemedText>
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                {activeLeaves.length} on Leave • {activeWfh.length} Working From Home
              </ThemedText>
            </Stack>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={[styles.closeBtn, { backgroundColor: tokens.colors.surfaceSubtle }]}
            >
              <Icon name="close" size={18} color={tokens.colors.text} />
            </Pressable>
          </Row>

          {/* Tabs: On Leave vs Work From Home */}
          {totalCount > 0 ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
              <SegmentedControl<'leaves' | 'wfh'>
                value={activeTab}
                onChange={setActiveTab}
                options={[
                  { value: 'leaves', label: `On Leave (${activeLeaves.length})` },
                  { value: 'wfh', label: `Work From Home (${activeWfh.length})` },
                ]}
              />
            </View>
          ) : null}

          <ScrollView contentContainerStyle={styles.content}>
            {totalCount === 0 ? (
              <EmptyState
                title="Full Attendance Today"
                description="No subordinate team members are on approved leave or WFH today."
              />
            ) : activeTab === 'leaves' ? (
              activeLeaves.length === 0 ? (
                <EmptyState
                  title="No Staff on Leave Today"
                  description="No subordinate team members are on approved leave today."
                />
              ) : (
                <Stack gap="xs">
                  {activeLeaves.map((app) => {
                    const halfLabel = app.is_half_day
                      ? ` • 0.5d (${app.half_day_session === 'second_half' ? '2nd Half' : '1st Half'})`
                      : '';
                    return (
                      <Pressable
                        key={`today-leave-${app.id}`}
                        onPress={() => {
                          onClose();
                          onShowDetail({ kind: 'leave', data: app });
                        }}
                      >
                        <Card variant="outlined" padding="sm">
                          <Row justify="space-between" align="center" gap="sm">
                            <Stack gap="none" style={{ flex: 1 }}>
                              <ThemedText variant="body" style={{ fontWeight: '700' }}>
                                {app.employee_name ?? app.employeeName ?? 'Employee'}
                              </ThemedText>
                              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                                {(app.leave_type_name ?? app.leaveTypeName ?? 'Leave')} •{' '}
                                {formatDate(app.start_date ?? app.startDate)} –{' '}
                                {formatDate(app.end_date ?? app.endDate)}
                                {halfLabel}
                              </ThemedText>
                            </Stack>
                            <Badge label="ON LEAVE" variant="warning" />
                          </Row>
                        </Card>
                      </Pressable>
                    );
                  })}
                </Stack>
              )
            ) : activeWfh.length === 0 ? (
              <EmptyState
                title="No Staff Working From Home Today"
                description="No subordinate team members have approved WFH today."
              />
            ) : (
              <Stack gap="xs">
                {activeWfh.map((wfh) => {
                  const halfLabel = wfh.is_half_day
                    ? ` • 0.5d (${wfh.half_day_session === 'second_half' ? '2nd Half' : '1st Half'})`
                    : '';
                  return (
                    <Pressable
                      key={`today-wfh-${wfh.id}`}
                      onPress={() => {
                        onClose();
                        onShowDetail({ kind: 'wfh', data: wfh });
                      }}
                    >
                      <Card variant="outlined" padding="sm">
                        <Row justify="space-between" align="center" gap="sm">
                          <Stack gap="none" style={{ flex: 1 }}>
                            <ThemedText variant="body" style={{ fontWeight: '700' }}>
                              {wfh.employee_name ?? wfh.employeeName ?? 'Employee'}
                            </ThemedText>
                            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                              {formatDate(wfh.start_date ?? wfh.startDate)} –{' '}
                              {formatDate(wfh.end_date ?? wfh.endDate)}
                              {halfLabel}
                            </ThemedText>
                          </Stack>
                          <Badge label="WFH" variant="info" />
                        </Row>
                      </Card>
                    </Pressable>
                  );
                })}
              </Stack>
            )}
          </ScrollView>

          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
            <Button title="Close" variant="outline" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '75%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
  },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
  },
});
