import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Button, Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';

export const MONTH_NAMES = [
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

export const SHORT_MONTH_NAMES = [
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

export interface MonthNavigatorProps {
  year: number;
  month: number; // 1-12
  onChange: (year: number, month: number) => void;
  allowFuture?: boolean;
  rightAction?: React.ReactNode;
  labelOverride?: string;
  hideQuickJump?: boolean;
}

export function MonthNavigator({
  year,
  month,
  onChange,
  allowFuture = false,
  rightAction,
  labelOverride,
  hideQuickJump = false,
}: MonthNavigatorProps) {
  const { tokens } = useTheme();
  const [isPickerVisible, setIsPickerVisible] = useState(false);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const maxYear = allowFuture ? currentYear + 2 : currentYear;

  const isCurrentMonth = year === currentYear && month === currentMonth;
  const isFutureOrCurrent = allowFuture
    ? year > maxYear || (year === maxYear && month >= 12)
    : year > currentYear || (year === currentYear && month >= currentMonth);

  const handlePrev = () => {
    if (month === 1) {
      onChange(year - 1, 12);
    } else {
      onChange(year, month - 1);
    }
  };

  const handleNext = () => {
    if (isFutureOrCurrent) return;
    if (month === 12) {
      if (year + 1 <= maxYear) {
        onChange(year + 1, 1);
      }
    } else {
      if (allowFuture || year < currentYear || (year === currentYear && month + 1 <= currentMonth)) {
        onChange(year, month + 1);
      }
    }
  };

  const handleJumpToCurrent = () => {
    onChange(currentYear, currentMonth);
  };

  const monthLabel = MONTH_NAMES[month - 1] || 'Month';
  const shortMonthLabel = SHORT_MONTH_NAMES[month - 1] || monthLabel;
  const showQuickJump = !hideQuickJump && !isCurrentMonth;

  return (
    <View style={styles.container}>
      <Row justify="space-between" align="center" style={styles.ribbonRow}>
        {/* Previous Month Arrow */}
        <Pressable
          onPress={handlePrev}
          accessibilityLabel="Previous month"
          style={({ pressed }) => [
            styles.navButton,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.borderLight,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Icon name="arrow_back" size={16} color={tokens.colors.text} />
        </Pressable>

        {/* Center Month Selector Pill */}
        <Pressable
          onPress={() => setIsPickerVisible(true)}
          style={({ pressed }) => [
            styles.centerPill,
            {
              backgroundColor: tokens.colors.card,
              borderColor: tokens.colors.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Row align="center" gap="xs">
            <Icon name="calendar_today" size={14} color={tokens.colors.primaryDark} />
            <ThemedText variant="body" numberOfLines={1} style={styles.periodText}>
              {labelOverride || `${showQuickJump ? shortMonthLabel : monthLabel} ${year}`}
            </ThemedText>
            <Icon
              name="chevron_right"
              size={14}
              color={tokens.colors.textMuted}
              style={{ transform: [{ rotate: '90deg' }] }}
            />
          </Row>
        </Pressable>

        {/* Next Month Arrow - Disabled for current or future months */}
        <Pressable
          onPress={handleNext}
          disabled={isFutureOrCurrent}
          accessibilityLabel="Next month"
          accessibilityState={{ disabled: isFutureOrCurrent }}
          style={({ pressed }) => [
            styles.navButton,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.borderLight,
              opacity: isFutureOrCurrent ? 0.3 : pressed ? 0.7 : 1,
            },
          ]}
        >
          <Icon
            name="arrow_forward"
            size={16}
            color={isFutureOrCurrent ? tokens.colors.textMuted : tokens.colors.text}
          />
        </Pressable>

        {/* Inline One-Row Back to Current Month Button */}
        {showQuickJump ? (
          <Pressable
            onPress={handleJumpToCurrent}
            accessibilityRole="button"
            accessibilityLabel="Back to current month"
            style={({ pressed }) => [
              styles.quickJumpBtn,
              {
                backgroundColor: tokens.colors.primaryLight,
                borderColor: tokens.colors.primaryBorder,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Icon name="refresh" size={16} color={tokens.colors.primaryDark} />
          </Pressable>
        ) : null}

        {/* Optional Right Action (e.g. All History Toggle Pill) */}
        {rightAction ? (
          <View style={{ marginLeft: 6 }}>{rightAction}</View>
        ) : null}
      </Row>

      <MonthYearPickerModal
        visible={isPickerVisible}
        selectedYear={year}
        selectedMonth={month}
        allowFuture={allowFuture}
        onSelect={(y, m) => {
          onChange(y, m);
          setIsPickerVisible(false);
        }}
        onClose={() => setIsPickerVisible(false)}
      />
    </View>
  );
}

interface MonthYearPickerModalProps {
  visible: boolean;
  selectedYear: number;
  selectedMonth: number;
  allowFuture?: boolean;
  onSelect: (year: number, month: number) => void;
  onClose: () => void;
}

export function MonthYearPickerModal({
  visible,
  selectedYear,
  selectedMonth,
  allowFuture = false,
  onSelect,
  onClose,
}: MonthYearPickerModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [activeYear, setActiveYear] = useState(selectedYear);

  useEffect(() => {
    if (visible) {
      setActiveYear(selectedYear);
    }
  }, [visible, selectedYear]);

  // Generate selectable years: past years plus next 2 years if allowFuture is true
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const availableYears = allowFuture
    ? [
        currentYear - 2,
        currentYear - 1,
        currentYear,
        currentYear + 1,
        currentYear + 2,
      ]
    : [
        currentYear - 3,
        currentYear - 2,
        currentYear - 1,
        currentYear,
      ];

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable
          style={[
            styles.modalContent,
            {
              backgroundColor: tokens.colors.card,
              borderColor: tokens.colors.border,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <Stack gap="md">
            {/* Header */}
            <Row justify="space-between" align="center">
              <ThemedText variant="title" style={{ fontSize: 18 }}>
                Select Period
              </ThemedText>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                style={[
                  styles.closeBtn,
                  { backgroundColor: tokens.colors.surfaceSubtle },
                ]}
              >
                <Icon name="close" size={16} color={tokens.colors.textMuted} />
              </Pressable>
            </Row>

            {/* Year Selector Horizontal Chips */}
            <Stack gap="xs">
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontWeight: '700' }}>
                YEAR
              </ThemedText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Row gap="xs">
                  {availableYears.map((yr) => {
                    const isSelected = yr === activeYear;
                    return (
                      <Pressable
                        key={yr}
                        onPress={() => setActiveYear(yr)}
                        style={[
                          styles.yearChip,
                          {
                            backgroundColor: isSelected
                              ? tokens.colors.primaryDark
                              : tokens.colors.surfaceSubtle,
                            borderColor: isSelected
                              ? tokens.colors.primaryDark
                              : tokens.colors.borderLight,
                          },
                        ]}
                      >
                        <ThemedText
                          variant="caption"
                          style={{
                            color: isSelected
                              ? tokens.colors.onDark
                              : tokens.colors.text,
                            fontWeight: isSelected ? '700' : '500',
                          }}
                        >
                          {yr}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </Row>
              </ScrollView>
            </Stack>

            {/* Months 3x4 Grid */}
            <Stack gap="xs">
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, fontWeight: '700' }}>
                MONTH ({activeYear})
              </ThemedText>
              <View style={styles.monthGrid}>
                {SHORT_MONTH_NAMES.map((shortName, idx) => {
                  const mNum = idx + 1;
                  const isSelected =
                    activeYear === selectedYear && mNum === selectedMonth;
                  const isFutureMonth = !allowFuture && (
                    activeYear > currentYear ||
                    (activeYear === currentYear && mNum > currentMonth)
                  );

                  return (
                    <Pressable
                      key={shortName}
                      disabled={isFutureMonth}
                      onPress={() => onSelect(activeYear, mNum)}
                      style={[
                        styles.monthCell,
                        {
                          backgroundColor: isSelected
                            ? tokens.colors.primaryLight
                            : tokens.colors.surfaceSubtle,
                          borderColor: isSelected
                            ? tokens.colors.primaryBorder
                            : tokens.colors.borderLight,
                          opacity: isFutureMonth ? 0.3 : 1,
                        },
                      ]}
                    >
                      <ThemedText
                        variant="body"
                        style={{
                          fontWeight: isSelected ? '700' : '600',
                          fontSize: 13,
                          color: isSelected
                            ? tokens.colors.primaryDark
                            : isFutureMonth
                              ? tokens.colors.textMuted
                              : tokens.colors.text,
                        }}
                      >
                        {shortName}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </Stack>

            <Button
              title="Close"
              variant="outline"
              size="md"
              onPress={onClose}
              style={{ marginTop: 4 }}
            />
          </Stack>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
  },
  ribbonRow: {
    width: '100%',
  },
  navButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPill: {
    flex: 1,
    marginHorizontal: 6,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  periodText: {
    fontWeight: '700',
    fontSize: 14,
  },
  quickJumpBtn: {
    width: 38,
    height: 38,
    marginLeft: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  monthCell: {
    width: '31%',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
