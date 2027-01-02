import React, { useState, useMemo } from 'react';
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate, useHorizontalSwipe } from '@/lib';
import { useTheme } from '@/theme';
import { MonthNavigator } from '@/features/attendance/components/month-navigator';
import type { LeaveApplication, WfhRequest } from '../types';
import { LeaveCalendarView } from './leave-calendar-view';

export interface LeaveCalendarModalProps {
  visible: boolean;
  onClose: () => void;
  employeeName?: string;
  applications: LeaveApplication[];
  wfhRequests: WfhRequest[];
  initialYear?: number;
  initialMonth?: number;
  weekOffDays?: number[];
  isLoading?: boolean;
  onShowDetail?: (
    item: { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest }
  ) => void;
}

export function LeaveCalendarModal({
  visible,
  onClose,
  employeeName,
  applications,
  wfhRequests,
  initialYear,
  initialMonth,
  weekOffDays = [5, 6],
  isLoading = false,
  onShowDetail,
}: LeaveCalendarModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const now = new Date();

  const [activeYear, setActiveYear] = useState<number>(initialYear || now.getFullYear());
  const [activeMonth, setActiveMonth] = useState<number>(initialMonth || now.getMonth() + 1);
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(getLocalIsoDate());
  const [isMonthTransitioning, setIsMonthTransitioning] = useState(false);
  const [inlineDetailItem, setInlineDetailItem] = useState<
    { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest } | null
  >(null);

  const triggerMonthTransition = () => {
    setIsMonthTransitioning(true);
    setTimeout(() => setIsMonthTransitioning(false), 180);
  };

  const leaveCalendarSwipe = useHorizontalSwipe({
    onSwipeRight: () => {
      triggerMonthTransition();
      if (activeMonth === 1) {
        setActiveYear((y) => y - 1);
        setActiveMonth(12);
      } else {
        setActiveMonth((m) => m - 1);
      }
      setSelectedDayIso(null);
    },
    onSwipeLeft: () => {
      triggerMonthTransition();
      if (activeMonth === 12) {
        setActiveYear((y) => y + 1);
        setActiveMonth(1);
      } else {
        setActiveMonth((m) => m + 1);
      }
      setSelectedDayIso(null);
    },
  });

  const totalYearEvents = useMemo(() => {
    const yearStart = `${activeYear}-01-01`;
    const yearEnd = `${activeYear}-12-31`;
    const isActive = (status?: string) => {
      const s = (status || '').toLowerCase();
      return s !== 'rejected' && s !== 'cancelled';
    };
    const leaveCount = applications.filter((app) => {
      if (!isActive(app.status)) return false;
      const s = app.start_date ?? app.startDate ?? '';
      const e = app.end_date ?? app.endDate ?? s;
      return Boolean(s) && s <= yearEnd && e >= yearStart;
    }).length;
    const wfhCount = wfhRequests.filter((wfh) => {
      if (!isActive(wfh.status)) return false;
      const s = wfh.start_date ?? wfh.startDate ?? '';
      const e = wfh.end_date ?? wfh.endDate ?? s;
      return Boolean(s) && s <= yearEnd && e >= yearStart;
    }).length;
    return leaveCount + wfhCount;
  }, [activeYear, applications, wfhRequests]);

  const todayIso = getLocalIsoDate();
  const isTodayHighlighted =
    activeYear === now.getFullYear() &&
    activeMonth === now.getMonth() + 1 &&
    selectedDayIso === todayIso;

  const handleJumpToToday = () => {
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    if (activeYear !== curYear || activeMonth !== curMonth) {
      triggerMonthTransition();
    }
    setActiveYear(curYear);
    setActiveMonth(curMonth);
    setSelectedDayIso(getLocalIsoDate());
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.modalSheet,
            {
              backgroundColor: tokens.colors.card,
              borderColor: tokens.colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Top Drag Handle */}
          <View style={styles.handleBar}>
            <View style={[styles.handle, { backgroundColor: tokens.colors.border }]} />
          </View>

          {/* Modal Header */}
          <Row justify="space-between" align="center" style={styles.headerRow}>
            <Row align="center" gap="xs" style={{ flex: 1 }}>
              <View
                style={[
                  styles.headerIcon,
                  {
                    backgroundColor: tokens.colors.primaryLight,
                    borderColor: tokens.colors.primaryBorder,
                  },
                ]}
              >
                <Icon name="calendar_today" size={16} color={tokens.colors.primaryDark} />
              </View>
              <Stack gap="none" style={{ flex: 1 }}>
                <ThemedText variant="header" style={{ fontSize: 17, fontWeight: '700' }} numberOfLines={1}>
                  {employeeName ? `${employeeName}'s Calendar` : 'Leave & WFH Calendar'}
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
                  {totalYearEvents} scheduled entries in {activeYear}
                </ThemedText>
              </Stack>
            </Row>

            <Row align="center" gap="xs">
              <Pressable
                onPress={handleJumpToToday}
                hitSlop={8}
                style={[
                  styles.todayBtn,
                  {
                    backgroundColor: isTodayHighlighted
                      ? tokens.colors.primaryLight
                      : tokens.colors.surfaceSubtle,
                    borderColor: isTodayHighlighted
                      ? tokens.colors.primaryBorder
                      : tokens.colors.borderLight,
                  },
                ]}
              >
                <ThemedText
                  variant="caption"
                  style={{ color: tokens.colors.primaryDark, fontWeight: '700', fontSize: 11 }}
                >
                  Today
                </ThemedText>
              </Pressable>

              <Pressable
                onPress={onClose}
                hitSlop={10}
                style={[styles.closeBtn, { backgroundColor: tokens.colors.surfaceSubtle }]}
              >
                <Icon name="close" size={16} color={tokens.colors.textMuted} />
              </Pressable>
            </Row>
          </Row>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            <Stack gap="sm">
              {/* Month Navigator Header with Future Navigation Support */}
              <MonthNavigator
                year={activeYear}
                month={activeMonth}
                allowFuture
                onChange={(newYear, newMonth) => {
                  triggerMonthTransition();
                  setActiveYear(newYear);
                  setActiveMonth(newMonth);
                  setSelectedDayIso(null);
                }}
              />

              {/* Interactive Calendar Component (Swipe left/right to switch months) */}
              <View {...leaveCalendarSwipe.panHandlers}>
                <LeaveCalendarView
                  year={activeYear}
                  month={activeMonth}
                  applications={applications}
                  wfhRequests={wfhRequests}
                  selectedDate={selectedDayIso}
                  weekOffDays={weekOffDays}
                  isLoading={isLoading || isMonthTransitioning}
                  onSelectDate={setSelectedDayIso}
                  onShowDetail={(item) => setInlineDetailItem(item)}
                />
              </View>
            </Stack>
          </ScrollView>

          {/* Close Action Button */}
          <Button
            title="Done"
            variant="primary"
            size="md"
            onPress={onClose}
            style={{ marginTop: 12 }}
          />
        </View>

        {/* Inline Reason & Request Detail Overlay (renders above Calendar Modal on iOS & Android) */}
        {inlineDetailItem ? (
          <View style={styles.detailOverlay}>
            <Pressable
              style={styles.backdrop}
              onPress={() => setInlineDetailItem(null)}
            />
            <View
              style={[
                styles.detailCard,
                {
                  backgroundColor: tokens.colors.card,
                  borderColor: tokens.colors.border,
                },
              ]}
            >
              {(() => {
                const isLeave = inlineDetailItem.kind === 'leave';
                const data = inlineDetailItem.data;
                const emp = data.employee_name ?? data.employeeName ?? 'Employee';
                const status = (data.status || 'pending').toLowerCase();
                const sDate = data.start_date ?? data.startDate;
                const eDate = data.end_date ?? data.endDate;
                const days = data.total_days ?? data.totalDays ?? 1;
                const isHalf = Boolean((data as { is_half_day?: boolean }).is_half_day);
                const halfSession = (data as { half_day_session?: string | null }).half_day_session;
                const rejReason = (data as { rejection_reason?: string | null }).rejection_reason;
                const isDirect = Boolean(
                  (data as { is_direct_allocation?: boolean }).is_direct_allocation
                );
                const title = isLeave
                  ? (data as LeaveApplication).leave_type_name ??
                    (data as LeaveApplication).leaveTypeName ??
                    'Leave'
                  : isDirect
                    ? 'Direct WFH Allocation'
                    : 'Work From Home';
                const initials = (() => {
                  const parts = emp.trim().split(/\s+/).filter(Boolean);
                  if (parts.length === 0) return 'U';
                  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
                  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
                })();

                return (
                  <Stack gap="sm">
                    <Row justify="space-between" align="center">
                      <Row align="center" gap="sm" style={{ flex: 1, marginRight: 8 }}>
                        <View
                          style={[
                            styles.avatarCircle,
                            { backgroundColor: isLeave ? tokens.colors.primary : tokens.colors.info },
                          ]}
                        >
                          <ThemedText
                            variant="caption"
                            style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}
                          >
                            {initials}
                          </ThemedText>
                        </View>
                        <Stack gap="none" style={{ flex: 1 }}>
                          <ThemedText
                            variant="header"
                            style={{ fontSize: 17, fontWeight: '800', color: tokens.colors.text }}
                            numberOfLines={1}
                          >
                            {emp}
                          </ThemedText>
                          <ThemedText
                            variant="caption"
                            style={{
                              fontWeight: '700',
                              color: isLeave ? tokens.colors.primaryDark : tokens.colors.infoDark,
                              marginTop: 2,
                            }}
                            numberOfLines={1}
                          >
                            {title}
                          </ThemedText>
                        </Stack>
                      </Row>
                      <Pressable
                        onPress={() => setInlineDetailItem(null)}
                        hitSlop={10}
                        style={[styles.closeBtn, { backgroundColor: tokens.colors.surfaceSubtle }]}
                      >
                        <Icon name="close" size={16} color={tokens.colors.textMuted} />
                      </Pressable>
                    </Row>

                    <Row justify="space-between" align="center">
                      <Row gap="xs" align="center">
                        <Badge
                          label={status}
                          variant={
                            status === 'approved'
                              ? 'success'
                              : status === 'rejected'
                                ? 'error'
                                : status === 'lapsed' || status === 'cancelled'
                                  ? 'default'
                                  : 'warning'
                          }
                          showDot
                        />
                        {isHalf ? (
                          <Badge
                            label={`0.5d (${halfSession === 'second_half' ? '2nd' : '1st'} Half)`}
                            variant="default"
                          />
                        ) : null}
                      </Row>
                      <ThemedText
                        variant="caption"
                        style={{ fontWeight: '700', color: tokens.colors.primaryDark }}
                      >
                        {days} {days === 1 ? 'Day' : 'Days'}
                      </ThemedText>
                    </Row>

                    <View
                      style={[
                        styles.detailBox,
                        {
                          backgroundColor: tokens.colors.surfaceSubtle,
                          borderColor: tokens.colors.borderLight,
                        },
                      ]}
                    >
                      <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                        Period:{' '}
                        <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.text }}>
                          {formatDate(sDate)}
                          {eDate && eDate !== sDate ? ` → ${formatDate(eDate)}` : ''}
                        </ThemedText>
                      </ThemedText>
                    </View>

                    <Stack gap="xs">
                      <ThemedText
                        variant="caption"
                        style={{ fontWeight: '700', color: tokens.colors.textMuted }}
                      >
                        REASON / REMARKS
                      </ThemedText>
                      <ScrollView style={{ maxHeight: 160 }} showsVerticalScrollIndicator={false}>
                        <ThemedText variant="body" style={{ lineHeight: 20 }}>
                          {data.reason || 'No description provided.'}
                        </ThemedText>
                      </ScrollView>
                    </Stack>

                    {rejReason ? (
                      <View
                        style={[
                          styles.detailBox,
                          {
                            backgroundColor: tokens.colors.errorLight,
                            borderColor: tokens.colors.errorBorder,
                          },
                        ]}
                      >
                        <ThemedText
                          variant="caption"
                          style={{ fontWeight: '700', color: tokens.colors.errorDark }}
                        >
                          Rejection Reason: {rejReason}
                        </ThemedText>
                      </View>
                    ) : null}

                    <Button
                      title="Close"
                      variant="primary"
                      size="sm"
                      onPress={() => setInlineDetailItem(null)}
                    />
                  </Stack>
                );
              })()}
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalSheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 10,
  },
  handleBar: {
    alignItems: 'center',
    paddingVertical: 6,
    marginBottom: 4,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    marginBottom: 10,
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollArea: {
    maxHeight: 520,
  },
  detailOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
    zIndex: 20,
  },
  detailCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  detailBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
});
