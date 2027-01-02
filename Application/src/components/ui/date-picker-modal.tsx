import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { Icon } from '@/icons';
import { formatDate, getLocalIsoDate, useHorizontalSwipe } from '@/lib';
import { Row, Stack } from '../layout';
import { Button } from './button';
import { ThemedText } from '../themed';

export interface DatePickerModalProps {
  visible: boolean;
  value?: string; // "YYYY-MM-DD"
  minDate?: string; // "YYYY-MM-DD"
  title?: string;
  onSelect: (dateString: string) => void;
  onClose: () => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const clampDay = (year: number, month: number, day: number) => {
  const maxDay = new Date(year, month + 1, 0).getDate();
  return Math.min(day, maxDay);
};

export function DatePickerModal({
  visible,
  value,
  minDate,
  title = 'Select Date',
  onSelect,
  onClose,
}: DatePickerModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const yearScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const todayIso = getLocalIsoDate();
  const initialIso = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso;

  const [selectedIso, setSelectedIso] = useState<string>(initialIso);

  // Picker Mode: 'days' (standard calendar), 'months' (12-month grid), 'years' (year selector)
  const [pickerMode, setPickerMode] = useState<'days' | 'months' | 'years'>('days');

  // Month & Year viewing state
  const [viewYear, setViewYear] = useState<number>(() => {
    const y = parseInt(initialIso.slice(0, 4), 10);
    return isNaN(y) ? new Date().getFullYear() : y;
  });

  const [viewMonth, setViewMonth] = useState<number>(() => {
    const m = parseInt(initialIso.slice(5, 7), 10) - 1;
    return isNaN(m) ? new Date().getMonth() : m;
  });

  // Generate compact Year Range (currentYear - 5 to currentYear + 2)
  const yearsList = useMemo(() => {
    const currentY = new Date().getFullYear();
    const startYear = currentY - 5;
    const endYear = currentY + 2;
    const list: number[] = [];
    for (let y = startYear; y <= endYear; y++) {
      list.push(y);
    }
    return list;
  }, []);

  useEffect(() => {
    if (visible) {
      const active = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : getLocalIsoDate();
      setSelectedIso(active);
      const y = parseInt(active.slice(0, 4), 10);
      const m = parseInt(active.slice(5, 7), 10) - 1;
      if (!isNaN(y)) setViewYear(y);
      if (!isNaN(m)) setViewMonth(m);
      setPickerMode('days');
    }
  }, [visible, value]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      const newY = viewYear - 1;
      setViewMonth(11);
      setViewYear(newY);
      const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
      const validD = clampDay(newY, 11, curD);
      setSelectedIso(`${newY}-12-${String(validD).padStart(2, '0')}`);
    } else {
      const newM = viewMonth - 1;
      setViewMonth(newM);
      const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
      const validD = clampDay(viewYear, newM, curD);
      setSelectedIso(`${viewYear}-${String(newM + 1).padStart(2, '0')}-${String(validD).padStart(2, '0')}`);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      const newY = viewYear + 1;
      setViewMonth(0);
      setViewYear(newY);
      const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
      const validD = clampDay(newY, 0, curD);
      setSelectedIso(`${newY}-01-${String(validD).padStart(2, '0')}`);
    } else {
      const newM = viewMonth + 1;
      setViewMonth(newM);
      const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
      const validD = clampDay(viewYear, newM, curD);
      setSelectedIso(`${viewYear}-${String(newM + 1).padStart(2, '0')}-${String(validD).padStart(2, '0')}`);
    }
  };

  const handleSelectMonth = (mIndex: number) => {
    setViewMonth(mIndex);
    const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
    const validD = clampDay(viewYear, mIndex, curD);
    const mStr = String(mIndex + 1).padStart(2, '0');
    const dStr = String(validD).padStart(2, '0');
    setSelectedIso(`${viewYear}-${mStr}-${dStr}`);
    setPickerMode('days');
  };

  const handleSelectYear = (yNum: number) => {
    setViewYear(yNum);
    const curD = parseInt(selectedIso.slice(8, 10), 10) || 1;
    const validD = clampDay(yNum, viewMonth, curD);
    const mStr = String(viewMonth + 1).padStart(2, '0');
    const dStr = String(validD).padStart(2, '0');
    setSelectedIso(`${yNum}-${mStr}-${dStr}`);
    setPickerMode('days');
  };

  // Calendar grid calculations
  const { daysInMonth, startDayOfWeek } = useMemo(() => {
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    const start = new Date(viewYear, viewMonth, 1).getDay();
    return { daysInMonth: days, startDayOfWeek: start };
  }, [viewYear, viewMonth]);

  const handleDayPress = (dayNum: number) => {
    const mStr = String(viewMonth + 1).padStart(2, '0');
    const dStr = String(dayNum).padStart(2, '0');
    const iso = `${viewYear}-${mStr}-${dStr}`;
    setSelectedIso(iso);
  };

  const handlePresetSelect = (iso: string) => {
    setSelectedIso(iso);
    const y = parseInt(iso.slice(0, 4), 10);
    const m = parseInt(iso.slice(5, 7), 10) - 1;
    if (!isNaN(y)) setViewYear(y);
    if (!isNaN(m)) setViewMonth(m);
    setPickerMode('days');
  };

  const handleConfirm = () => {
    onSelect(selectedIso);
    onClose();
  };

  const dayGridSwipe = useHorizontalSwipe({
    onSwipeLeft: handleNextMonth,
    onSwipeRight: handlePrevMonth,
  });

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
            styles.sheet,
            {
              backgroundColor: tokens.colors.card,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Top Handle */}
          <View style={styles.handleBar}>
            <View style={[styles.handle, { backgroundColor: tokens.colors.border }]} />
          </View>

          {/* Header Row with Right-Aligned Today Pill & Close */}
          <Row justify="space-between" align="center" gap="sm" style={styles.headerRow}>
            <Stack gap="none" style={{ flex: 1 }}>
              <ThemedText variant="header" style={{ fontSize: 17, fontWeight: '700' }}>
                {title}
              </ThemedText>
              <ThemedText
                variant="caption"
                style={{ color: tokens.colors.primaryDark, fontWeight: '600', marginTop: 2 }}
              >
                Selected: {formatDate(selectedIso)}
              </ThemedText>
            </Stack>

            <Row align="center" gap="xs">
              <Pressable
                onPress={() => handlePresetSelect(todayIso)}
                accessibilityRole="button"
                accessibilityLabel="Jump to today"
                style={({ pressed }) => [
                  styles.todayPillBtn,
                  selectedIso === todayIso
                    ? {
                        backgroundColor: tokens.colors.primary,
                        borderColor: tokens.colors.primary,
                      }
                    : {
                        backgroundColor: tokens.colors.primaryLight,
                        borderColor: tokens.colors.primaryBorder,
                      },
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <ThemedText
                  variant="caption"
                  style={{
                    fontWeight: '700',
                    fontSize: 12,
                    color: selectedIso === todayIso ? '#FFFFFF' : tokens.colors.primaryDark,
                  }}
                >
                  Today
                </ThemedText>
              </Pressable>

              <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn}>
                <Icon name="close" size={20} color={tokens.colors.textMuted} />
              </Pressable>
            </Row>
          </Row>

          {/* Month & Year Quick Selectors Bar (Grouped Left + Steppers Right) */}
          <View
            style={[
              styles.navCard,
              {
                backgroundColor: tokens.colors.surfaceSubtle,
                borderColor: tokens.colors.borderLight,
              },
            ]}
          >
            <Row justify="space-between" align="center" gap="sm">
              <Row align="center" gap="xs" style={{ flex: 1 }}>
                {/* Month Selector Pill */}
                <Pressable
                  onPress={() => setPickerMode((prev) => (prev === 'months' ? 'days' : 'months'))}
                  style={({ pressed }) => [
                    styles.selectorPill,
                    {
                      backgroundColor:
                        pickerMode === 'months'
                          ? tokens.colors.primaryLight
                          : tokens.colors.card,
                      borderColor:
                        pickerMode === 'months'
                          ? tokens.colors.primary
                          : tokens.colors.border,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Row align="center" gap="xs">
                    <Text
                      style={[
                        styles.selectorText,
                        {
                          color:
                            pickerMode === 'months'
                              ? tokens.colors.primaryDark
                              : tokens.colors.text,
                        },
                      ]}
                    >
                      {MONTH_NAMES[viewMonth]}
                    </Text>
                    <Icon
                      name="chevron_right"
                      size={15}
                      color={
                        pickerMode === 'months'
                          ? tokens.colors.primary
                          : tokens.colors.textMuted
                      }
                      style={{
                        transform: [
                          { rotate: pickerMode === 'months' ? '-90deg' : '90deg' },
                        ],
                      }}
                    />
                  </Row>
                </Pressable>

                {/* Year Selector Pill */}
                <Pressable
                  onPress={() => setPickerMode((prev) => (prev === 'years' ? 'days' : 'years'))}
                  style={({ pressed }) => [
                    styles.selectorPill,
                    {
                      backgroundColor:
                        pickerMode === 'years'
                          ? tokens.colors.primaryLight
                          : tokens.colors.card,
                      borderColor:
                        pickerMode === 'years'
                          ? tokens.colors.primary
                          : tokens.colors.border,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Row align="center" gap="xs">
                    <Text
                      style={[
                        styles.selectorText,
                        {
                          color:
                            pickerMode === 'years'
                              ? tokens.colors.primaryDark
                              : tokens.colors.text,
                        },
                      ]}
                    >
                      {viewYear}
                    </Text>
                    <Icon
                      name="chevron_right"
                      size={15}
                      color={
                        pickerMode === 'years'
                          ? tokens.colors.primary
                          : tokens.colors.textMuted
                      }
                      style={{
                        transform: [
                          { rotate: pickerMode === 'years' ? '-90deg' : '90deg' },
                        ],
                      }}
                    />
                  </Row>
                </Pressable>
              </Row>

              {/* Prev / Next Month Arrow Steppers */}
              <Row gap="xs" align="center">
                <Pressable
                  onPress={handlePrevMonth}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.navBtn,
                    {
                      backgroundColor: tokens.colors.card,
                      borderColor: tokens.colors.border,
                      opacity: pressed ? 0.6 : 1,
                    },
                  ]}
                >
                  <Icon name="arrow_back" size={16} color={tokens.colors.text} />
                </Pressable>
                <Pressable
                  onPress={handleNextMonth}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.navBtn,
                    {
                      backgroundColor: tokens.colors.card,
                      borderColor: tokens.colors.border,
                      opacity: pressed ? 0.6 : 1,
                    },
                  ]}
                >
                  <Icon name="arrow_forward" size={16} color={tokens.colors.text} />
                </Pressable>
              </Row>
            </Row>
          </View>

          {/* ----------------------------------------------------------- */}
          {/* VIEW MODE 1: 12-MONTH FAST SELECTION GRID                   */}
          {/* ----------------------------------------------------------- */}
          {pickerMode === 'months' ? (
            <View style={styles.modeContainer}>
              <ThemedText
                variant="caption"
                style={{
                  color: tokens.colors.textMuted,
                  marginBottom: 8,
                  fontWeight: '600',
                  textAlign: 'center',
                }}
              >
                SELECT MONTH FOR {viewYear}
              </ThemedText>
              <View style={styles.monthsGrid}>
                {SHORT_MONTH_NAMES.map((mName, idx) => {
                  const isCurrent = idx === viewMonth;
                  return (
                    <Pressable
                      key={mName}
                      style={({ pressed }) => [
                        styles.monthCell,
                        {
                          backgroundColor: isCurrent
                            ? tokens.colors.primary
                            : tokens.colors.surfaceSubtle,
                          borderColor: isCurrent
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                      onPress={() => handleSelectMonth(idx)}
                    >
                      <Text
                        style={[
                          styles.monthCellText,
                          {
                            color: isCurrent ? '#FFFFFF' : tokens.colors.text,
                            fontWeight: isCurrent ? '700' : '600',
                          },
                        ]}
                      >
                        {mName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* ----------------------------------------------------------- */}
          {/* VIEW MODE 2: SCROLLABLE YEARS FAST SELECTION GRID           */}
          {/* ----------------------------------------------------------- */}
          {pickerMode === 'years' ? (
            <View style={styles.modeContainer}>
              <ThemedText
                variant="caption"
                style={{
                  color: tokens.colors.textMuted,
                  marginBottom: 8,
                  fontWeight: '600',
                  textAlign: 'center',
                }}
              >
                SELECT YEAR
              </ThemedText>
              <ScrollView
                ref={yearScrollRef}
                style={styles.yearsScroll}
                contentContainerStyle={styles.yearsGrid}
                showsVerticalScrollIndicator={false}
              >
                {yearsList.map((yNum) => {
                  const isCurrent = yNum === viewYear;
                  return (
                    <Pressable
                      key={yNum}
                      style={({ pressed }) => [
                        styles.yearCell,
                        {
                          backgroundColor: isCurrent
                            ? tokens.colors.primary
                            : tokens.colors.surfaceSubtle,
                          borderColor: isCurrent
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                      onPress={() => handleSelectYear(yNum)}
                    >
                      <Text
                        style={[
                          styles.yearCellText,
                          {
                            color: isCurrent ? '#FFFFFF' : tokens.colors.text,
                            fontWeight: isCurrent ? '700' : '600',
                          },
                        ]}
                      >
                        {yNum}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* ----------------------------------------------------------- */}
          {/* VIEW MODE 3: STANDARD DAYS CALENDAR GRID                    */}
          {/* ----------------------------------------------------------- */}
          {pickerMode === 'days' ? (
            <View {...dayGridSwipe.panHandlers}>
              {/* Weekday Column Headers */}
              <View style={styles.weekdayRow}>
                {WEEKDAY_NAMES.map((w, idx) => (
                  <View key={w} style={styles.weekdayCol}>
                    <ThemedText
                      variant="caption"
                      style={{
                        color: idx === 0 ? tokens.colors.error : tokens.colors.textMuted,
                        fontWeight: '700',
                        fontSize: 12,
                        textAlign: 'center',
                      }}
                    >
                      {w}
                    </ThemedText>
                  </View>
                ))}
              </View>

              {/* Calendar Days Grid */}
              <View style={styles.grid}>
                {/* Blank offset pads */}
                {Array.from({ length: startDayOfWeek }).map((_, i) => (
                  <View key={`pad-${i}`} style={styles.dayCol} />
                ))}

                {/* Days of the month */}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const dayNum = i + 1;
                  const mStr = String(viewMonth + 1).padStart(2, '0');
                  const dStr = String(dayNum).padStart(2, '0');
                  const dayIso = `${viewYear}-${mStr}-${dStr}`;

                  const isSelected = selectedIso === dayIso;
                  const isToday = todayIso === dayIso;
                  const isDisabled = Boolean(minDate && dayIso < minDate);

                  return (
                    <View key={`day-${dayNum}`} style={styles.dayCol}>
                      <Pressable
                        disabled={isDisabled}
                        style={({ pressed }) => [
                          styles.dayButton,
                          isSelected && !isDisabled && {
                            backgroundColor: tokens.colors.primary,
                            shadowColor: tokens.colors.primary,
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.3,
                            shadowRadius: 3,
                            elevation: 3,
                          },
                          isToday &&
                          !isSelected &&
                          !isDisabled && {
                            borderColor: tokens.colors.primary,
                            borderWidth: 1.5,
                          },
                          isDisabled && { opacity: 0.32 },
                          pressed && !isDisabled && { opacity: 0.7 },
                        ]}
                        onPress={() => handleDayPress(dayNum)}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            {
                              color: isDisabled
                                ? tokens.colors.textMuted
                                : isSelected
                                  ? '#FFFFFF'
                                  : isToday
                                    ? tokens.colors.primary
                                    : tokens.colors.text,
                              fontWeight: isSelected || isToday ? '700' : '500',
                            },
                          ]}
                        >
                          {dayNum}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Action Row */}
          <Row gap="sm" style={styles.actionRow}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={onClose}
              style={{ flex: 1 }}
            />
            <Button
              title="Confirm Date"
              icon="check"
              variant="primary"
              onPress={handleConfirm}
              style={{ flex: 1.5 }}
            />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: Platform.OS === 'web' ? 'center' : 'flex-end',
    paddingHorizontal: Platform.OS === 'web' ? 16 : 0,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    ...(Platform.OS === 'web'
      ? { borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }
      : {}),
    paddingHorizontal: 16,
    maxHeight: '92%',
  },
  handleBar: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    paddingBottom: 8,
  },
  closeBtn: {
    padding: 4,
  },
  todayPillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCard: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginTop: 4,
    marginBottom: 10,
  },
  selectorPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  selectorText: {
    fontSize: 14,
    fontWeight: '700',
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeContainer: {
    paddingVertical: 8,
    minHeight: 220,
    justifyContent: 'center',
  },
  monthsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  monthCell: {
    width: '31%',
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  monthCellText: {
    fontSize: 14,
  },
  yearsScroll: {
    maxHeight: 220,
  },
  yearsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  yearCell: {
    width: '23%',
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  yearCellText: {
    fontSize: 13,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCol: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  dayButton: {
    width: '88%',
    height: '88%',
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontSize: 14,
  },
  actionRow: {
    marginTop: 14,
  },
});
