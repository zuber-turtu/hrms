import React, { useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from 'react-native';
import { Card, Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate } from '@/lib';
import { useTheme } from '@/theme';
import type { LeaveApplication, WfhRequest } from '../types';
import { TruncatedReason } from './truncated-reason';

export interface LeaveCalendarViewProps {
  year: number;
  month: number; // 1-12
  applications: LeaveApplication[];
  wfhRequests: WfhRequest[];
  selectedDate: string | null;
  weekOffDays?: number[]; // Python weekday indices: 0=Mon..6=Sun
  isLoading?: boolean;
  onSelectDate: (dateIso: string) => void;
  onShowDetail: (item: { kind: 'leave'; data: LeaveApplication } | { kind: 'wfh'; data: WfhRequest }) => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function LeaveCalendarView({
  year,
  month,
  applications,
  wfhRequests,
  selectedDate,
  weekOffDays = [5, 6],
  isLoading = false,
  onSelectDate,
  onShowDetail,
}: LeaveCalendarViewProps) {
  const { tokens } = useTheme();
  const todayIso = useMemo(() => getLocalIsoDate(), []);

  // Compute days in month and starting weekday
  const { daysInMonth, startDayOfWeek } = useMemo(() => {
    const days = new Date(year, month, 0).getDate();
    const start = new Date(year, month - 1, 1).getDay();
    return { daysInMonth: days, startDayOfWeek: start };
  }, [year, month]);

  // Index active events by day ISO for fast O(1) lookup
  const eventsByDay = useMemo(() => {
    const map = new Map<
      string,
      {
        leaves: LeaveApplication[];
        wfh: WfhRequest[];
      }
    >();

    const monthStr = String(month).padStart(2, '0');
    for (let d = 1; d <= daysInMonth; d++) {
      const dayIso = `${year}-${monthStr}-${String(d).padStart(2, '0')}`;
      map.set(dayIso, { leaves: [], wfh: [] });
    }

    // Map leaves (including approved, pending, lapsed, rejected, cancelled)
    applications.forEach((app) => {
      const s = app.start_date ?? app.startDate ?? '';
      const e = app.end_date ?? app.endDate ?? s;
      if (!s) return;

      map.forEach((val, dayIso) => {
        if (s <= dayIso && dayIso <= e) {
          val.leaves.push(app);
        }
      });
    });

    // Map WFH (including approved, pending, lapsed, rejected, cancelled)
    wfhRequests.forEach((wfh) => {
      const s = wfh.start_date ?? wfh.startDate ?? '';
      const e = wfh.end_date ?? wfh.endDate ?? s;
      if (!s) return;

      map.forEach((val, dayIso) => {
        if (s <= dayIso && dayIso <= e) {
          val.wfh.push(wfh);
        }
      });
    });

    return map;
  }, [year, month, daysInMonth, applications, wfhRequests]);

  // Generate calendar matrix cells (including leading empty slots)
  const calendarCells = useMemo(() => {
    const cells: Array<{
      dayNum: number | null;
      dateIso: string | null;
      isToday: boolean;
      leaves: LeaveApplication[];
      wfh: WfhRequest[];
    }> = [];

    // Leading empty slots
    for (let i = 0; i < startDayOfWeek; i++) {
      cells.push({
        dayNum: null,
        dateIso: null,
        isToday: false,
        leaves: [],
        wfh: [],
      });
    }

    const monthStr = String(month).padStart(2, '0');
    for (let d = 1; d <= daysInMonth; d++) {
      const dateIso = `${year}-${monthStr}-${String(d).padStart(2, '0')}`;
      const dayEvents = eventsByDay.get(dateIso) || { leaves: [], wfh: [] };
      cells.push({
        dayNum: d,
        dateIso,
        isToday: dateIso === todayIso,
        leaves: dayEvents.leaves,
        wfh: dayEvents.wfh,
      });
    }

    return cells;
  }, [year, month, daysInMonth, startDayOfWeek, eventsByDay, todayIso]);

  // Selected date events for inspection
  const activeDayEvents = useMemo(() => {
    if (!selectedDate) return { leaves: [], wfh: [] };
    return eventsByDay.get(selectedDate) || { leaves: [], wfh: [] };
  }, [selectedDate, eventsByDay]);

  const hasEventsOnSelectedDate =
    activeDayEvents.leaves.length > 0 || activeDayEvents.wfh.length > 0;

  // Month summary counts
  const monthStats = useMemo(() => {
    let leaveCount = 0;
    let wfhCount = 0;
    eventsByDay.forEach(({ leaves, wfh }) => {
      if (leaves.length > 0) leaveCount++;
      if (wfh.length > 0) wfhCount++;
    });
    return { leaveCount, wfhCount };
  }, [eventsByDay]);

  const isSelectedWeekOff = useMemo(() => {
    if (!selectedDate) return false;
    const jsDay = new Date(`${selectedDate}T00:00:00`).getDay();
    return weekOffDays.includes((jsDay + 6) % 7);
  }, [selectedDate, weekOffDays]);

  const resolveDayStatus = (items: Array<{ status?: string }>) => {
    const statuses = items.map((i) => (i.status || 'pending').toLowerCase());
    if (statuses.includes('approved')) return 'approved';
    if (statuses.includes('pending')) return 'pending';
    if (statuses.includes('lapsed')) return 'lapsed';
    if (statuses.includes('rejected')) return 'rejected';
    if (statuses.includes('cancelled')) return 'cancelled';
    return 'pending';
  };

  const getStatusBadgeVariant = (
    status: string
  ): 'success' | 'warning' | 'error' | 'default' => {
    if (status === 'approved') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'rejected') return 'error';
    return 'default';
  };

  const getPillStyle = (kind: 'leave' | 'wfh', status: string) => {
    if (status === 'pending') {
      return {
        bg: tokens.colors.warningLight,
        border: tokens.colors.warningBorder,
        text: tokens.colors.warningDark,
        label: kind === 'leave' ? 'P-LV' : 'P-WFH',
      };
    }
    if (status === 'rejected') {
      return {
        bg: tokens.colors.errorLight,
        border: tokens.colors.errorBorder,
        text: tokens.colors.errorDark,
        label: kind === 'leave' ? 'R-LV' : 'R-WFH',
      };
    }
    if (status === 'lapsed' || status === 'cancelled') {
      return {
        bg: tokens.colors.surfaceSubtle,
        border: tokens.colors.border,
        text: tokens.colors.textMuted,
        label:
          status === 'lapsed'
            ? kind === 'leave'
              ? 'L-LV'
              : 'L-WFH'
            : kind === 'leave'
              ? 'C-LV'
              : 'C-WFH',
      };
    }
    return kind === 'leave'
      ? {
          bg: tokens.colors.primaryLight,
          border: tokens.colors.primaryBorder,
          text: tokens.colors.primaryDark,
          label: 'LV',
        }
      : {
          bg: tokens.colors.infoLight,
          border: tokens.colors.infoBorder,
          text: tokens.colors.infoDark,
          label: 'WFH',
        };
  };

  return (
    <Stack gap="md">
      {/* Calendar Card Container */}
      <Card variant="elevated" padding="md" style={styles.calendarCard}>
        {/* Month Summary & Quick Legend */}
        <Row justify="space-between" align="center" style={styles.legendRow}>
          <Row align="center" gap="sm">
            <Row align="center" gap="xs">
              <View style={[styles.legendDot, { backgroundColor: tokens.colors.primaryDark }]} />
              <ThemedText variant="caption" style={styles.legendText}>
                Leave ({monthStats.leaveCount}d)
              </ThemedText>
            </Row>

            <Row align="center" gap="xs">
              <View style={[styles.legendDot, { backgroundColor: tokens.colors.infoDark }]} />
              <ThemedText variant="caption" style={styles.legendText}>
                WFH ({monthStats.wfhCount}d)
              </ThemedText>
            </Row>
          </Row>

          <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontSize: 11 }}>
            Tap day for details
          </ThemedText>
        </Row>

        {/* Weekday Names Header */}
        <View style={styles.weekdaysRow}>
          {WEEKDAYS.map((w, idx) => (
            <View key={w} style={styles.weekdayCell}>
              <ThemedText
                variant="caption"
                style={[
                  styles.weekdayText,
                  {
                    color:
                      idx === 0 || idx === 6
                        ? tokens.colors.error
                        : tokens.colors.textMuted,
                  },
                ]}
              >
                {w}
              </ThemedText>
            </View>
          ))}
        </View>

        {/* Days Grid */}
        <View style={[styles.grid, { opacity: isLoading ? 0.45 : 1 }]}>
          {calendarCells.map((cell, idx) => {
            if (cell.dayNum === null || !cell.dateIso) {
              return <View key={`empty-${idx}`} style={styles.dayCell} />;
            }

            const isSelected = selectedDate === cell.dateIso;
            const hasLeave = cell.leaves.length > 0;
            const hasWfh = cell.wfh.length > 0;
            const jsDay = new Date(`${cell.dateIso}T00:00:00`).getDay();
            const isWeekOff = weekOffDays.includes((jsDay + 6) % 7);
            const leavePill = hasLeave ? getPillStyle('leave', resolveDayStatus(cell.leaves)) : null;
            const wfhPill = hasWfh ? getPillStyle('wfh', resolveDayStatus(cell.wfh)) : null;

            return (
              <Pressable
                key={cell.dateIso}
                onPress={() => onSelectDate(cell.dateIso!)}
                accessibilityRole="button"
                accessibilityLabel={`${cell.dateIso}: ${hasLeave ? 'Leave' : ''} ${hasWfh ? 'WFH' : ''}`}
                style={({ pressed }) => [
                  styles.dayCell,
                  isWeekOff && !cell.isToday && !isSelected && {
                    backgroundColor: `${tokens.colors.primary}0D`,
                  },
                  cell.isToday && !isSelected && {
                    backgroundColor: `${tokens.colors.primary}12`,
                    borderWidth: 1.5,
                    borderColor: tokens.colors.primary,
                  },
                  isSelected && [
                    styles.selectedCell,
                    {
                      borderColor: tokens.colors.primaryDark,
                      backgroundColor: tokens.colors.primaryLight,
                    },
                  ],
                  pressed && { opacity: 0.7 },
                ]}
              >
                {/* Day Number */}
                <ThemedText
                  variant="caption"
                  style={[
                    styles.dayNumber,
                    {
                      color: isSelected
                        ? tokens.colors.primaryDark
                        : cell.isToday
                          ? tokens.colors.primary
                          : tokens.colors.text,
                      fontWeight: isSelected || cell.isToday ? '800' : '600',
                    },
                  ]}
                >
                  {cell.dayNum}
                </ThemedText>

                {/* Event Indicator Pills / Badges */}
                <View style={styles.pillContainer}>
                  {leavePill ? (
                    <View
                      style={[
                        styles.eventPill,
                        {
                          backgroundColor: leavePill.bg,
                          borderColor: leavePill.border,
                        },
                      ]}
                    >
                      <ThemedText
                        variant="caption"
                        style={[styles.pillText, { color: leavePill.text }]}
                      >
                        {leavePill.label}
                      </ThemedText>
                    </View>
                  ) : null}

                  {wfhPill ? (
                    <View
                      style={[
                        styles.eventPill,
                        {
                          backgroundColor: wfhPill.bg,
                          borderColor: wfhPill.border,
                        },
                      ]}
                    >
                      <ThemedText
                        variant="caption"
                        style={[styles.pillText, { color: wfhPill.text }]}
                      >
                        {wfhPill.label}
                      </ThemedText>
                    </View>
                  ) : null}

                  {!hasLeave && !hasWfh && isWeekOff ? (
                    <View
                      style={[
                        styles.eventPill,
                        {
                          backgroundColor: tokens.colors.card,
                          borderColor: tokens.colors.border,
                        },
                      ]}
                    >
                      <ThemedText
                        variant="caption"
                        style={[styles.pillText, { color: tokens.colors.primaryDark }]}
                      >
                        WO
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Selected Day Inspector */}
      {selectedDate ? (
        <Card variant="outlined" padding="md" style={styles.inspectorCard}>
          <Stack gap="sm">
            <Row justify="space-between" align="center">
              <Row align="center" gap="xs">
                <Icon name="calendar_today" size={16} color={tokens.colors.primaryDark} />
                <ThemedText variant="body" style={{ fontWeight: '700', fontSize: 14 }}>
                  {formatDate(selectedDate)}
                </ThemedText>
              </Row>

              {hasEventsOnSelectedDate ? (
                <Badge
                  label={`${activeDayEvents.leaves.length + activeDayEvents.wfh.length} Scheduled`}
                  variant="info"
                />
              ) : isSelectedWeekOff ? (
                <Badge label="Week Off" variant="warning" />
              ) : (
                <Badge label="Working Day" variant="default" />
              )}
            </Row>

            {hasEventsOnSelectedDate ? (
              <Stack gap="xs" style={{ marginTop: 4 }}>
                {/* Leave Items on this Date */}
                {activeDayEvents.leaves.map((leave) => {
                  const typeName =
                    leave.leave_type_name ?? leave.leaveTypeName ?? 'Leave Request';
                  const empName = leave.employee_name ?? leave.employeeName;
                  const status = (leave.status || 'pending').toLowerCase();
                  return (
                    <Pressable
                      key={`day-leave-${leave.id}`}
                      onPress={() => onShowDetail({ kind: 'leave', data: leave })}
                      style={({ pressed }) => [
                        styles.eventItemCard,
                        {
                          backgroundColor:
                            status === 'lapsed' || status === 'cancelled'
                              ? tokens.colors.surfaceSubtle
                              : status === 'rejected'
                                ? tokens.colors.errorLight
                                : tokens.colors.card,
                          borderColor:
                            status === 'rejected'
                              ? tokens.colors.errorBorder
                              : status === 'lapsed' || status === 'cancelled'
                                ? tokens.colors.border
                                : status === 'pending'
                                  ? tokens.colors.warningBorder
                                  : tokens.colors.primaryBorder,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Row justify="space-between" align="center">
                        <Row align="center" gap="xs" style={{ flex: 1, minWidth: 0 }}>
                          <Icon
                            name="event_note"
                            size={14}
                            color={
                              status === 'rejected'
                                ? tokens.colors.errorDark
                                : status === 'lapsed' || status === 'cancelled'
                                  ? tokens.colors.textMuted
                                  : tokens.colors.primaryDark
                            }
                          />
                          <ThemedText
                            variant="body"
                            numberOfLines={1}
                            style={{ fontWeight: '700', fontSize: 13, flex: 1 }}
                          >
                            {empName ? `${empName} • ${typeName}` : typeName}
                          </ThemedText>
                        </Row>
                        <Badge label={status} variant={getStatusBadgeVariant(status)} />
                      </Row>

                      {leave.reason ? (
                        <TruncatedReason
                          reason={leave.reason}
                          maxChars={70}
                          onPressMore={() => onShowDetail({ kind: 'leave', data: leave })}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}

                {/* WFH Items on this Date */}
                {activeDayEvents.wfh.map((wfh) => {
                  const isDirect = Boolean(wfh.is_direct_allocation ?? wfh.isDirectAllocation);
                  const empName = wfh.employee_name ?? wfh.employeeName;
                  const label = isDirect ? 'Direct WFH Allocation' : 'Work From Home';
                  const status = (wfh.status || 'pending').toLowerCase();
                  return (
                    <Pressable
                      key={`day-wfh-${wfh.id}`}
                      onPress={() => onShowDetail({ kind: 'wfh', data: wfh })}
                      style={({ pressed }) => [
                        styles.eventItemCard,
                        {
                          backgroundColor:
                            status === 'lapsed' || status === 'cancelled'
                              ? tokens.colors.surfaceSubtle
                              : status === 'rejected'
                                ? tokens.colors.errorLight
                                : tokens.colors.card,
                          borderColor:
                            status === 'rejected'
                              ? tokens.colors.errorBorder
                              : status === 'lapsed' || status === 'cancelled'
                                ? tokens.colors.border
                                : status === 'pending'
                                  ? tokens.colors.warningBorder
                                  : tokens.colors.infoBorder,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Row justify="space-between" align="center">
                        <Row align="center" gap="xs" style={{ flex: 1, minWidth: 0 }}>
                          <Icon
                            name="home"
                            size={14}
                            color={
                              status === 'rejected'
                                ? tokens.colors.errorDark
                                : status === 'lapsed' || status === 'cancelled'
                                  ? tokens.colors.textMuted
                                  : tokens.colors.infoDark
                            }
                          />
                          <ThemedText
                            variant="body"
                            numberOfLines={1}
                            style={{ fontWeight: '700', fontSize: 13, flex: 1 }}
                          >
                            {empName ? `${empName} • ${label}` : label}
                          </ThemedText>
                        </Row>
                        <Badge label={status} variant={getStatusBadgeVariant(status)} />
                      </Row>

                      {wfh.reason ? (
                        <TruncatedReason
                          reason={wfh.reason}
                          maxChars={70}
                          onPressMore={() => onShowDetail({ kind: 'wfh', data: wfh })}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </Stack>
            ) : (
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, marginTop: 2 }}>
                {isSelectedWeekOff
                  ? 'Company Week Off — paid weekend.'
                  : 'No leave or Work From Home scheduled for this date.'}
              </ThemedText>
            )}
          </Stack>
        </Card>
      ) : null}
    </Stack>
  );
}

const styles = StyleSheet.create({
  calendarCard: {
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  legendRow: {
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekdayText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    minHeight: 52,
    padding: 2,
    alignItems: 'center',
    borderRadius: 10,
    marginBottom: 4,
  },
  selectedCell: {
    borderWidth: 1.5,
  },
  dayNumber: {
    fontSize: 12,
    marginBottom: 2,
  },
  pillContainer: {
    width: '100%',
    alignItems: 'center',
    gap: 2,
  },
  eventPill: {
    width: '92%',
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 0.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  inspectorCard: {
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
  },
  eventItemCard: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 4,
  },
});

