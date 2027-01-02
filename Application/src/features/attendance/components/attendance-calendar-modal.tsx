import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate, useHorizontalSwipe } from '@/lib';
import { useTheme } from '@/theme';
import { MonthNavigator, MONTH_NAMES } from './month-navigator';
import { useGetAttendanceLogsQuery, useGetAttendanceHolidaysQuery, type AttendanceHolidayItem } from '../services/attendance-api';
import {
  useGetLeaveApplicationsQuery,
  useGetWfhRequestsQuery,
} from '@/features/leaves/services/leaves-api';
import type { LeaveApplication, WfhRequest } from '@/features/leaves/types';
import type { AttendanceLog } from '../types';

export interface AttendanceCalendarModalProps {
  visible: boolean;
  onClose: () => void;
  employeeId?: number;
  employeeName?: string;
  initialYear?: number;
  initialMonth?: number;
  weekOffDays?: number[]; // Python weekday indices: 0=Mon..6=Sun
  joiningDate?: string; // "YYYY-MM-DD"
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function AttendanceCalendarModal({
  visible,
  onClose,
  employeeId,
  employeeName,
  initialYear,
  initialMonth,
  weekOffDays = [5, 6],
  joiningDate,
}: AttendanceCalendarModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const now = new Date();
  const todayIso = getLocalIsoDate();

  const [activeYear, setActiveYear] = useState<number>(initialYear || now.getFullYear());
  const [activeMonth, setActiveMonth] = useState<number>(initialMonth || now.getMonth() + 1);
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(todayIso);

  useEffect(() => {
    if (visible) {
      if (initialYear) setActiveYear(initialYear);
      if (initialMonth) setActiveMonth(initialMonth);
    }
  }, [visible, initialYear, initialMonth]);

  const {
    data: logsData,
    isLoading,
    isFetching,
  } = useGetAttendanceLogsQuery(
    {
      employee_id: employeeId,
      month: activeMonth,
      year: activeYear,
      limit: 100,
    },
    { skip: !visible || !employeeId }
  );

  const logs = logsData?.items ?? [];

  // Map YYYY-MM-DD -> AttendanceLog
  const logByDate = useMemo(() => {
    const map: Record<string, AttendanceLog> = {};
    logs.forEach((l) => {
      if (l.date) {
        map[l.date] = l;
      }
    });
    return map;
  }, [logs]);

  const { data: leavesData } = useGetLeaveApplicationsQuery(
    {
      employeeId,
      year: activeYear,
      limit: 200,
    },
    { skip: !visible }
  );

  const { data: wfhData } = useGetWfhRequestsQuery(
    {
      employeeId,
      year: activeYear,
      limit: 200,
    },
    { skip: !visible }
  );

  const { data: holidaysList = [] } = useGetAttendanceHolidaysQuery(
    {
      month: activeMonth,
      year: activeYear,
      employee_id: employeeId,
    },
    { skip: !visible }
  );

  const holidayByDate = useMemo(() => {
    const map: Record<string, AttendanceHolidayItem> = {};
    holidaysList.forEach((h) => {
      if (h.date) map[h.date] = h;
    });
    return map;
  }, [holidaysList]);

  const { leaveByDate, wfhByDate } = useMemo(() => {
    const lvMap: Record<string, LeaveApplication> = {};
    const wfMap: Record<string, WfhRequest> = {};
    const statusRank: Record<string, number> = {
      approved: 4,
      pending: 3,
      rejected: 2,
      lapsed: 1,
    };
    const monthPrefix = `${activeYear}-${String(activeMonth).padStart(2, '0')}`;
    const daysInMonth = new Date(activeYear, activeMonth, 0).getDate();
    const mStart = `${monthPrefix}-01`;
    const mEnd = `${monthPrefix}-${String(daysInMonth).padStart(2, '0')}`;

    const leavesList = leavesData?.items ?? [];
    leavesList.forEach((lv) => {
      const st = (lv.status || '').toLowerCase();
      if (!(st in statusRank)) return;
      const s = lv.start_date ?? lv.startDate ?? '';
      const e = lv.end_date ?? lv.endDate ?? s;
      if (!s || e < mStart || s > mEnd) return;
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
        if (s <= iso && iso <= e) {
          const prev = lvMap[iso];
          const prevRank = prev ? statusRank[(prev.status || '').toLowerCase()] ?? 0 : 0;
          if (!prev || statusRank[st] >= prevRank) {
            lvMap[iso] = lv;
          }
        }
      }
    });

    const wfhList = wfhData?.items ?? [];
    wfhList.forEach((wf) => {
      const st = (wf.status || '').toLowerCase();
      if (!(st in statusRank)) return;
      const s = wf.start_date ?? wf.startDate ?? '';
      const e = wf.end_date ?? wf.endDate ?? s;
      if (!s || e < mStart || s > mEnd) return;
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
        if (s <= iso && iso <= e) {
          const prev = wfMap[iso];
          const prevRank = prev ? statusRank[(prev.status || '').toLowerCase()] ?? 0 : 0;
          if (!prev || statusRank[st] >= prevRank) {
            wfMap[iso] = wf;
          }
        }
      }
    });

    return { leaveByDate: lvMap, wfhByDate: wfMap };
  }, [leavesData, wfhData, activeYear, activeMonth]);

  // Summary counts for the selected month
  const monthSummary = useMemo(() => {
    let present = 0;
    let wfh = 0;
    let exceptions = 0;
    logs.forEach((l) => {
      if (l.is_missed || l.is_overridden) {
        exceptions += 1;
      }
      const mode = (l.work_mode || l.workMode || 'office').toLowerCase();
      if (mode === 'wfh' || mode === 'remote') {
        wfh += 1;
      } else {
        present += 1;
      }
    });
    return { present, wfh, exceptions, total: logs.length };
  }, [logs]);

  // Build calendar weeks (7 equal cells per week row for pixel-perfect weekday alignment)
  const calendarWeeks = useMemo(() => {
    const firstDay = new Date(activeYear, activeMonth - 1, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(activeYear, activeMonth, 0).getDate();

    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(activeMonth).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ day: d, iso: `${activeYear}-${mStr}-${dStr}` });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }

    const weeks: Array<Array<{ day: number | null; iso: string | null }>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [activeYear, activeMonth]);

  const selectedLog = selectedDayIso ? logByDate[selectedDayIso] : undefined;

  const calendarSwipe = useHorizontalSwipe({
    onSwipeRight: () => {
      if (activeMonth === 1) {
        setActiveYear((y) => y - 1);
        setActiveMonth(12);
      } else {
        setActiveMonth((m) => m - 1);
      }
      setSelectedDayIso(null);
    },
    onSwipeLeft: () => {
      const curY = now.getFullYear();
      const curM = now.getMonth() + 1;
      if (activeYear > curY || (activeYear === curY && activeMonth >= curM)) {
        return;
      }
      if (activeMonth === 12) {
        setActiveYear((y) => y + 1);
        setActiveMonth(1);
      } else {
        setActiveMonth((m) => m + 1);
      }
      setSelectedDayIso(null);
    },
  });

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
            <Stack gap="none" style={{ flex: 1 }}>
              <ThemedText variant="header" style={{ fontSize: 17 }}>
                {employeeName ? `${employeeName}'s Attendance` : 'Attendance Calendar'}
              </ThemedText>
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                {MONTH_NAMES[activeMonth - 1]} {activeYear} • {monthSummary.total} day
                {monthSummary.total === 1 ? '' : 's'} logged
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

          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <Stack gap="md">
              {/* Month Navigator with Back to Current Month pill */}
              <MonthNavigator
                year={activeYear}
                month={activeMonth}
                onChange={(newY, newM) => {
                  setActiveYear(newY);
                  setActiveMonth(newM);
                  setSelectedDayIso(null);
                }}
              />

              {/* Month Summary Strip */}
              <Row gap="xs">
                <View
                  style={[
                    styles.miniStat,
                    { backgroundColor: tokens.colors.successLight, borderColor: tokens.colors.successBorder },
                  ]}
                >
                  <ThemedText variant="caption" style={{ color: tokens.colors.successDark, fontWeight: '700', fontSize: 10 }}>
                    OFFICE
                  </ThemedText>
                  <ThemedText variant="body" style={{ color: tokens.colors.successDark, fontWeight: '800', fontSize: 15 }}>
                    {monthSummary.present}
                  </ThemedText>
                </View>

                <View
                  style={[
                    styles.miniStat,
                    { backgroundColor: tokens.colors.infoLight, borderColor: tokens.colors.infoBorder },
                  ]}
                >
                  <ThemedText variant="caption" style={{ color: tokens.colors.infoDark, fontWeight: '700', fontSize: 10 }}>
                    WFH
                  </ThemedText>
                  <ThemedText variant="body" style={{ color: tokens.colors.infoDark, fontWeight: '800', fontSize: 15 }}>
                    {monthSummary.wfh}
                  </ThemedText>
                </View>

                <View
                  style={[
                    styles.miniStat,
                    { backgroundColor: tokens.colors.warningLight, borderColor: tokens.colors.warningBorder },
                  ]}
                >
                  <ThemedText variant="caption" style={{ color: tokens.colors.warningDark, fontWeight: '700', fontSize: 10 }}>
                    EXCEPTIONS
                  </ThemedText>
                  <ThemedText variant="body" style={{ color: tokens.colors.warningDark, fontWeight: '800', fontSize: 15 }}>
                    {monthSummary.exceptions}
                  </ThemedText>
                </View>
              </Row>

              {/* Calendar Grid Card (Swipe left/right to switch months) */}
              <View {...calendarSwipe.panHandlers}>
                <Card variant="outlined" padding="sm" style={{ borderRadius: 16 }}>
                  <Stack gap="xs">
                    {/* Weekday Headers */}
                    <Row style={styles.weekRow}>
                      {WEEKDAYS.map((wd, wdIdx) => {
                        const isWeekOffCol = weekOffDays.includes((wdIdx + 6) % 7);
                        return (
                          <View key={wd} style={styles.weekCell}>
                            <ThemedText
                              variant="caption"
                              style={{
                                color: isWeekOffCol ? tokens.colors.primaryDark : tokens.colors.textMuted,
                                fontWeight: '700',
                                fontSize: 11,
                              }}
                            >
                              {wd}
                            </ThemedText>
                          </View>
                        );
                      })}
                    </Row>

                    {/* Day Grid (Aligned Week Rows; subtle dim while fetching, then crisp highlight) */}
                    <Stack gap="xs" style={{ opacity: isLoading || isFetching ? 0.45 : 1 }}>
                      {calendarWeeks.map((week, wIdx) => (
                        <Row key={`week-${wIdx}`} style={styles.weekRow}>
                          {week.map((cell, dIdx) => {
                            if (!cell.day || !cell.iso) {
                              return <View key={`empty-${wIdx}-${dIdx}`} style={styles.dayCell} />;
                            }

                            const log = logByDate[cell.iso];
                            const isSelected = selectedDayIso === cell.iso;
                            const isToday = cell.iso === todayIso;
                            const isException = Boolean(log?.is_missed || log?.is_overridden);
                            const leaveEntry = leaveByDate[cell.iso];
                            const wfhEntry = wfhByDate[cell.iso];
                            const holidayEntry = holidayByDate[cell.iso];
                            const mode = (log?.work_mode || log?.workMode || 'office').toLowerCase();
                            const isWfh = Boolean(log && (mode === 'wfh' || wfhEntry?.status?.toLowerCase() === 'approved'));
                            const isPresent = Boolean(log && !isWfh);
                            const jsDay = new Date(`${cell.iso}T00:00:00`).getDay();
                            const isWeekOff = weekOffDays.includes((jsDay + 6) % 7);
                            const isBeforeJoining = Boolean(joiningDate && cell.iso < joiningDate);
                            const isPastWorkingDay = cell.iso < todayIso && !isWeekOff && !isBeforeJoining;

                            let cellBg: string = isWeekOff && !log ? `${tokens.colors.primary}10` : 'transparent';
                            let cellBorder: string = isToday
                              ? tokens.colors.primary
                              : isWeekOff && !log
                                ? tokens.colors.border
                                : 'transparent';
                            let tagLabel = !log && isWeekOff ? 'WO' : '';
                            let tagColor: string = !log && isWeekOff ? tokens.colors.primaryDark : tokens.colors.primaryDark;

                            if (!log) {
                              const lvStatus = (leaveEntry?.status || '').toLowerCase();
                              const wfStatus = (wfhEntry?.status || '').toLowerCase();
                              const rankMap: Record<string, number> = { approved: 4, pending: 3, rejected: 2, lapsed: 1 };
                              const bestStatus =
                                (rankMap[lvStatus] ?? 0) >= (rankMap[wfStatus] ?? 0) ? lvStatus : wfStatus;

                              if (lvStatus === 'approved') {
                                cellBg = tokens.colors.primaryLight;
                                cellBorder = tokens.colors.primaryBorder;
                                tagLabel = 'LV';
                                tagColor = tokens.colors.primaryDark;
                              } else if (wfStatus === 'approved' && cell.iso >= todayIso) {
                                cellBg = tokens.colors.infoLight;
                                cellBorder = tokens.colors.infoBorder;
                                tagLabel = 'WFH';
                                tagColor = tokens.colors.infoDark;
                              } else if (holidayEntry) {
                                cellBg = '#DC2626';
                                cellBorder = '#B91C1C';
                                tagLabel = 'HOL';
                                tagColor = '#FFFFFF';
                              } else if (wfStatus === 'approved' && isPastWorkingDay) {
                                cellBg = tokens.colors.errorLight;
                                cellBorder = tokens.colors.errorBorder;
                                tagLabel = 'ABS';
                                tagColor = tokens.colors.errorDark;
                              } else if (leaveEntry || wfhEntry) {
                                if (bestStatus === 'pending') {
                                  cellBg = tokens.colors.warningLight;
                                  cellBorder = tokens.colors.warningBorder;
                                  tagLabel = 'PEND';
                                  tagColor = tokens.colors.warningDark;
                                } else if (bestStatus === 'rejected') {
                                  cellBg = tokens.colors.errorLight;
                                  cellBorder = tokens.colors.errorBorder;
                                  tagLabel = 'REJ';
                                  tagColor = tokens.colors.errorDark;
                                } else {
                                  cellBg = tokens.colors.surfaceSubtle;
                                  cellBorder = tokens.colors.border;
                                  tagLabel = 'LAP';
                                  tagColor = tokens.colors.textMuted;
                                }
                              } else if (isPastWorkingDay) {
                                cellBg = tokens.colors.errorLight;
                                cellBorder = tokens.colors.errorBorder;
                                tagLabel = 'ABS';
                                tagColor = tokens.colors.errorDark;
                              }
                            }

                            if (log) {
                              if (isException) {
                                cellBg = tokens.colors.warningLight;
                                tagLabel = log.is_missed ? '!' : 'ADJ';
                                tagColor = tokens.colors.warningDark;
                              } else if (isWfh) {
                                cellBg = tokens.colors.infoLight;
                                tagLabel = isWeekOff && !holidayEntry ? 'WFH-WO' : 'P-WFH';
                                tagColor = tokens.colors.infoDark;
                              } else if (isPresent) {
                                cellBg = tokens.colors.successLight;
                                tagLabel = isWeekOff && !holidayEntry ? 'P-WO' : 'P';
                                tagColor = tokens.colors.successDark;
                              }
                            }

                            const isHolidayCell = !log && Boolean(holidayEntry) && tagLabel === 'HOL';
                            const isWorkedHoliday = Boolean(log && holidayEntry);
                            const isWorkedWeekOff = Boolean(log && isWeekOff && !holidayEntry);
                            if (isWorkedHoliday) {
                              cellBorder = '#DC2626';
                            } else if (isWorkedWeekOff) {
                              cellBorder = tokens.colors.primaryDark;
                            }
                            if (isSelected) {
                              cellBorder = tokens.colors.primaryDark;
                            }

                            return (
                              <Pressable
                                key={cell.iso}
                                onPress={() => setSelectedDayIso(cell.iso)}
                                style={[
                                  styles.dayCell,
                                  {
                                    backgroundColor: cellBg,
                                    borderColor: cellBorder,
                                    borderWidth:
                                      isSelected || isToday || isWorkedHoliday || isWorkedWeekOff
                                        ? 1.5
                                        : (isWeekOff && !log) || isHolidayCell
                                          ? 1
                                          : 0,
                                  },
                                ]}
                              >
                                {isWorkedHoliday ? (
                                  <View
                                    style={{
                                      position: 'absolute',
                                      top: 4,
                                      right: 4,
                                      width: 6,
                                      height: 6,
                                      borderRadius: 3,
                                      backgroundColor: '#DC2626',
                                    }}
                                  />
                                ) : null}
                                <ThemedText
                                  variant="caption"
                                  style={{
                                    fontWeight: isHolidayCell ? '800' : isToday || isSelected || log ? '700' : '500',
                                    fontSize: 12,
                                    color: isHolidayCell
                                      ? '#FFFFFF'
                                      : isToday
                                        ? tokens.colors.primaryDark
                                        : tokens.colors.text,
                                  }}
                                >
                                  {cell.day}
                                </ThemedText>
                                {tagLabel ? (
                                  <ThemedText
                                    variant="caption"
                                    style={{ fontSize: 9, fontWeight: '800', color: tagColor, marginTop: 1 }}
                                  >
                                    {tagLabel}
                                  </ThemedText>
                                ) : (
                                  <View style={{ height: 11 }} />
                                )}
                              </Pressable>
                            );
                          })}
                        </Row>
                      ))}
                    </Stack>

                    {/* Legend */}
                    <Row justify="center" gap="sm" style={[styles.legendRow, { flexWrap: 'wrap' }]}>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: tokens.colors.successDark }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          P / P-WO
                        </ThemedText>
                      </Row>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: tokens.colors.infoDark }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          P-WFH / WFH
                        </ThemedText>
                      </Row>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: tokens.colors.primaryDark }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          Leave (LV) / WO
                        </ThemedText>
                      </Row>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: '#DC2626' }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          Holiday (HOL)
                        </ThemedText>
                      </Row>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: tokens.colors.errorDark }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          Absent (ABS) / REJ
                        </ThemedText>
                      </Row>
                      <Row align="center" gap="xs">
                        <View style={[styles.legendDot, { backgroundColor: tokens.colors.warningDark }]} />
                        <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                          Exception / Pending
                        </ThemedText>
                      </Row>
                    </Row>
                  </Stack>
                </Card>
              </View>

              {/* Selected Day Inspector Card */}
              {selectedDayIso ? (
                <Card variant="elevated" padding="md" style={{ borderRadius: 16 }}>
                  <Stack gap="xs">
                    <Row justify="space-between" align="center">
                      <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 14 }}>
                        {formatDate(selectedDayIso)}
                      </ThemedText>
                      {selectedLog ? (
                        <Badge
                          label={
                            selectedLog.is_missed
                              ? 'Missed Out'
                              : selectedLog.is_overridden
                                ? 'Adjusted'
                                : (selectedLog.work_mode || selectedLog.workMode || 'Office').toUpperCase()
                          }
                          variant={
                            selectedLog.is_missed
                              ? 'warning'
                              : selectedLog.is_overridden
                                ? 'info'
                                : 'success'
                          }
                          showDot
                        />
                      ) : holidayByDate[selectedDayIso] ? (
                        <Badge label={`Holiday • ${holidayByDate[selectedDayIso].name}`} variant="error" showDot />
                      ) : leaveByDate[selectedDayIso] ? (
                        (() => {
                          const lv = leaveByDate[selectedDayIso];
                          const st = (lv.status || 'approved').toLowerCase();
                          const stCap = st.charAt(0).toUpperCase() + st.slice(1);
                          const typeName = lv.leave_type_name ?? lv.leaveTypeName ?? 'Leave';
                          const variant =
                            st === 'approved'
                              ? 'success'
                              : st === 'pending'
                                ? 'warning'
                                : st === 'rejected'
                                  ? 'error'
                                  : 'default';
                          return <Badge label={`${stCap} ${typeName}`} variant={variant} showDot />;
                        })()
                      ) : wfhByDate[selectedDayIso] ? (
                        (() => {
                          const wf = wfhByDate[selectedDayIso];
                          const st = (wf.status || 'approved').toLowerCase();
                          const stCap = st.charAt(0).toUpperCase() + st.slice(1);
                          const variant =
                            st === 'approved'
                              ? 'info'
                              : st === 'pending'
                                ? 'warning'
                                : st === 'rejected'
                                  ? 'error'
                                  : 'default';
                          return <Badge label={`${stCap} WFH`} variant={variant} showDot />;
                        })()
                      ) : weekOffDays.includes((new Date(`${selectedDayIso}T00:00:00`).getDay() + 6) % 7) ? (
                        <Badge label="Week Off" variant="info" showDot />
                      ) : selectedDayIso < todayIso ? (
                        <Badge label="Absent • No Punch" variant="error" showDot />
                      ) : (
                        <Badge label="Working Day • No Punch" variant="default" />
                      )}
                    </Row>

                    {selectedLog ? (
                      <Stack gap="xs" style={{ marginTop: 2 }}>
                        <View
                          style={[
                            styles.inspectorStrip,
                            { backgroundColor: tokens.colors.surfaceSubtle, borderColor: tokens.colors.borderLight },
                          ]}
                        >
                          <Row justify="space-between" align="center" gap="sm">
                            <ThemedText variant="caption" style={{ color: tokens.colors.text, flex: 1, flexShrink: 1 }}>
                              {selectedLog.sessions
                                ? selectedLog.sessions
                                : `In: ${
                                    selectedLog.check_in
                                      ? new Date(selectedLog.check_in).toLocaleTimeString([], {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })
                                      : '--'
                                  }  •  Out: ${
                                    selectedLog.check_out
                                      ? new Date(selectedLog.check_out).toLocaleTimeString([], {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })
                                      : '--'
                                  }`}
                            </ThemedText>
                            <ThemedText variant="caption" style={{ fontWeight: '700', color: tokens.colors.primaryDark, flexShrink: 0 }}>
                              {selectedLog.total_active ||
                                (typeof selectedLog.totalHours === 'number'
                                  ? `${selectedLog.totalHours.toFixed(1)} hrs`
                                  : '--')}
                            </ThemedText>
                          </Row>
                        </View>

                        {selectedLog.is_overridden && selectedLog.override_reason ? (
                          <ThemedText variant="caption" style={{ color: tokens.colors.infoDark }}>
                            Override Note: {selectedLog.override_reason}
                          </ThemedText>
                        ) : null}
                      </Stack>
                    ) : (
                      <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                        No attendance punch recorded on this date.
                      </ThemedText>
                    )}
                    {selectedLog && holidayByDate[selectedDayIso] ? (
                      <ThemedText variant="caption" style={{ color: '#DC2626', fontWeight: '700' }}>
                        Worked on Holiday: {holidayByDate[selectedDayIso].name}
                      </ThemedText>
                    ) : null}
                    {selectedLog &&
                    !holidayByDate[selectedDayIso] &&
                    weekOffDays.includes((new Date(`${selectedDayIso}T00:00:00`).getDay() + 6) % 7) ? (
                      <ThemedText variant="caption" style={{ color: tokens.colors.primaryDark, fontWeight: '700' }}>
                        Worked on Week-Off
                      </ThemedText>
                    ) : null}
                  </Stack>
                </Card>
              ) : null}
            </Stack>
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
    maxHeight: '90%',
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
  scrollContent: {
    padding: 16,
  },
  miniStat: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    alignItems: 'center',
  },
  weekRow: {
    width: '100%',
  },
  weekCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  dayCell: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 1,
  },
  legendRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  inspectorStrip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});
