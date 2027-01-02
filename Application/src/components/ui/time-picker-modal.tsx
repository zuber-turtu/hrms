import React, { useState, useEffect, useMemo } from 'react';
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
import { Row, Stack } from '../layout';
import { Button } from './button';
import { ThemedText } from '../themed';

export interface TimePickerModalProps {
  visible: boolean;
  value?: string; // "HH:MM" 24-hour format, e.g. "09:30" or "18:30"
  title?: string;
  onSelect: (timeString: string) => void;
  onClose: () => void;
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

const QUICK_PRESETS: { label: string; time24: string }[] = [
  { label: '09:00 AM', time24: '09:00' },
  { label: '09:30 AM', time24: '09:30' },
  { label: '10:00 AM', time24: '10:00' },
  { label: '01:00 PM', time24: '13:00' },
  { label: '02:00 PM', time24: '14:00' },
  { label: '06:00 PM', time24: '18:00' },
  { label: '06:30 PM', time24: '18:30' },
  { label: '07:00 PM', time24: '19:00' },
];

function parse24HourTo12(time24?: string): { hour12: number; minute: number; period: 'AM' | 'PM' } {
  if (!time24 || !time24.includes(':')) {
    return { hour12: 9, minute: 30, period: 'AM' };
  }
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  let m = parseInt(mStr, 10);
  if (isNaN(h) || h < 0 || h > 23) h = 9;
  if (isNaN(m) || m < 0 || m > 59) m = 30;

  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  let hour12 = h % 12;
  if (hour12 === 0) hour12 = 12;

  return { hour12, minute: m, period };
}

function format12To24(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  let h24 = hour12;
  if (period === 'AM') {
    if (hour12 === 12) h24 = 0;
  } else {
    if (hour12 !== 12) h24 = hour12 + 12;
  }
  return `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function TimePickerModal({
  visible,
  value,
  title = 'Select Time',
  onSelect,
  onClose,
}: TimePickerModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  const [selectedHour, setSelectedHour] = useState<number>(9);
  const [selectedMinute, setSelectedMinute] = useState<number>(30);
  const [period, setPeriod] = useState<'AM' | 'PM'>('AM');
  const [activeTab, setActiveTab] = useState<'hours' | 'minutes'>('hours');

  useEffect(() => {
    if (visible) {
      const parsed = parse24HourTo12(value);
      setSelectedHour(parsed.hour12);
      setSelectedMinute(parsed.minute);
      setPeriod(parsed.period);
      setActiveTab('hours');
    }
  }, [visible, value]);

  const current24 = useMemo(
    () => format12To24(selectedHour, selectedMinute, period),
    [selectedHour, selectedMinute, period]
  );

  const formattedDisplayTime = useMemo(() => {
    const hh = String(selectedHour).padStart(2, '0');
    const mm = String(selectedMinute).padStart(2, '0');
    return `${hh}:${mm} ${period}`;
  }, [selectedHour, selectedMinute, period]);

  const handlePresetSelect = (presetTime24: string) => {
    const parsed = parse24HourTo12(presetTime24);
    setSelectedHour(parsed.hour12);
    setSelectedMinute(parsed.minute);
    setPeriod(parsed.period);
  };

  const handleConfirm = () => {
    onSelect(current24);
    onClose();
  };

  const adjustMinute = (delta: number) => {
    setSelectedMinute((prev) => {
      let next = prev + delta;
      if (next < 0) next = 59;
      if (next > 59) next = 0;
      return next;
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.colors.card,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          {/* Sheet Drag Handle */}
          <View style={styles.handleBar}>
            <View
              style={[styles.handle, { backgroundColor: tokens.colors.border }]}
            />
          </View>

          {/* Modal Header */}
          <Row justify="space-between" align="center" style={styles.headerRow}>
            <ThemedText variant="header" style={styles.title}>
              {title}
            </ThemedText>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              style={({ pressed }) => [
                styles.closeButton,
                {
                  backgroundColor: pressed
                    ? tokens.colors.surfaceSubtle
                    : 'transparent',
                },
              ]}
            >
              <Icon name="close" size={20} color={tokens.colors.textMuted} />
            </Pressable>
          </Row>

          {/* Big Digital Clock Display */}
          <View
            style={[
              styles.displayCard,
              {
                backgroundColor: tokens.colors.surfaceSubtle,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <Row justify="center" align="center" gap="sm">
              {/* Hour Box */}
              <Pressable
                onPress={() => setActiveTab('hours')}
                style={[
                  styles.timeBox,
                  {
                    backgroundColor:
                      activeTab === 'hours'
                        ? tokens.colors.primaryLight
                        : tokens.colors.card,
                    borderColor:
                      activeTab === 'hours'
                        ? tokens.colors.primary
                        : tokens.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.timeBoxText,
                    {
                      color:
                        activeTab === 'hours'
                          ? tokens.colors.primaryDark
                          : tokens.colors.text,
                    },
                  ]}
                >
                  {String(selectedHour).padStart(2, '0')}
                </Text>
                <Text
                  style={[
                    styles.timeBoxLabel,
                    {
                      color:
                        activeTab === 'hours'
                          ? tokens.colors.primary
                          : tokens.colors.textMuted,
                    },
                  ]}
                >
                  HOUR
                </Text>
              </Pressable>

              <Text
                style={[
                  styles.colonText,
                  { color: tokens.colors.textMuted },
                ]}
              >
                :
              </Text>

              {/* Minute Box */}
              <Pressable
                onPress={() => setActiveTab('minutes')}
                style={[
                  styles.timeBox,
                  {
                    backgroundColor:
                      activeTab === 'minutes'
                        ? tokens.colors.primaryLight
                        : tokens.colors.card,
                    borderColor:
                      activeTab === 'minutes'
                        ? tokens.colors.primary
                        : tokens.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.timeBoxText,
                    {
                      color:
                        activeTab === 'minutes'
                          ? tokens.colors.primaryDark
                          : tokens.colors.text,
                    },
                  ]}
                >
                  {String(selectedMinute).padStart(2, '0')}
                </Text>
                <Text
                  style={[
                    styles.timeBoxLabel,
                    {
                      color:
                        activeTab === 'minutes'
                          ? tokens.colors.primary
                          : tokens.colors.textMuted,
                    },
                  ]}
                >
                  MIN
                </Text>
              </Pressable>

              {/* AM / PM Toggle */}
              <Stack gap="xs" style={styles.periodCol}>
                <Pressable
                  onPress={() => setPeriod('AM')}
                  style={[
                    styles.periodButton,
                    {
                      backgroundColor:
                        period === 'AM'
                          ? tokens.colors.primary
                          : tokens.colors.card,
                      borderColor:
                        period === 'AM'
                          ? tokens.colors.primary
                          : tokens.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.periodText,
                      {
                        color:
                          period === 'AM' ? '#FFFFFF' : tokens.colors.text,
                      },
                    ]}
                  >
                    AM
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setPeriod('PM')}
                  style={[
                    styles.periodButton,
                    {
                      backgroundColor:
                        period === 'PM'
                          ? tokens.colors.primary
                          : tokens.colors.card,
                      borderColor:
                        period === 'PM'
                          ? tokens.colors.primary
                          : tokens.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.periodText,
                      {
                        color:
                          period === 'PM' ? '#FFFFFF' : tokens.colors.text,
                      },
                    ]}
                  >
                    PM
                  </Text>
                </Pressable>
              </Stack>
            </Row>
          </View>

          {/* Quick Presets Carousel */}
          <Stack gap="xs" style={{ marginVertical: 8 }}>
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              POPULAR TIMINGS
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <Row gap="xs" style={{ paddingVertical: 2 }}>
                {QUICK_PRESETS.map((preset) => {
                  const isSelected = current24 === preset.time24;
                  return (
                    <Pressable
                      key={preset.time24}
                      onPress={() => handlePresetSelect(preset.time24)}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: isSelected
                            ? tokens.colors.primaryLight
                            : tokens.colors.surfaceSubtle,
                          borderColor: isSelected
                            ? tokens.colors.primary
                            : tokens.colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          {
                            color: isSelected
                              ? tokens.colors.primaryDark
                              : tokens.colors.text,
                            fontWeight: isSelected ? '700' : '500',
                          },
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </Row>
            </ScrollView>
          </Stack>

          {/* Selection Grid: Hours or Minutes */}
          <View style={styles.gridSection}>
            <Row justify="space-between" align="center" style={{ marginBottom: 8 }}>
              <ThemedText variant="caption" style={{ fontWeight: '700' }}>
                {activeTab === 'hours' ? 'CHOOSE HOUR (1 – 12)' : 'CHOOSE MINUTE (00 – 55)'}
              </ThemedText>

              {activeTab === 'minutes' ? (
                <Row align="center" gap="xs">
                  <Pressable
                    onPress={() => adjustMinute(-1)}
                    style={[styles.stepperButton, { borderColor: tokens.colors.border }]}
                  >
                    <Text style={[styles.stepperText, { color: tokens.colors.text }]}>-1m</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => adjustMinute(1)}
                    style={[styles.stepperButton, { borderColor: tokens.colors.border }]}
                  >
                    <Text style={[styles.stepperText, { color: tokens.colors.text }]}>+1m</Text>
                  </Pressable>
                </Row>
              ) : null}
            </Row>

            {activeTab === 'hours' ? (
              <View style={styles.gridContainer}>
                {HOURS_12.map((hNum) => {
                  const isSelected = selectedHour === hNum;
                  return (
                    <Pressable
                      key={hNum}
                      onPress={() => {
                        setSelectedHour(hNum);
                        setActiveTab('minutes');
                      }}
                      style={({ pressed }) => [
                        styles.gridCell,
                        {
                          backgroundColor: isSelected
                            ? tokens.colors.primary
                            : tokens.colors.surfaceSubtle,
                          borderColor: isSelected
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.gridCellText,
                          {
                            color: isSelected ? '#FFFFFF' : tokens.colors.text,
                            fontWeight: isSelected ? '700' : '600',
                          },
                        ]}
                      >
                        {hNum}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.gridContainer}>
                {MINUTES_5.map((mNum) => {
                  const isSelected = selectedMinute === mNum;
                  return (
                    <Pressable
                      key={mNum}
                      onPress={() => setSelectedMinute(mNum)}
                      style={({ pressed }) => [
                        styles.gridCell,
                        {
                          backgroundColor: isSelected
                            ? tokens.colors.primary
                            : tokens.colors.surfaceSubtle,
                          borderColor: isSelected
                            ? tokens.colors.primary
                            : tokens.colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.gridCellText,
                          {
                            color: isSelected ? '#FFFFFF' : tokens.colors.text,
                            fontWeight: isSelected ? '700' : '600',
                          },
                        ]}
                      >
                        {String(mNum).padStart(2, '0')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {/* Action Row */}
          <Row gap="sm" style={styles.actionRow}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={onClose}
              style={{ flex: 1 }}
            />
            <Button
              title={`Confirm (${formattedDisplayTime})`}
              icon="check"
              variant="primary"
              onPress={handleConfirm}
              style={{ flex: 1.6 }}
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
    justifyContent: 'flex-end',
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
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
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
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  closeButton: {
    padding: 6,
    borderRadius: 18,
  },
  displayCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  timeBox: {
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    minWidth: 70,
  },
  timeBoxText: {
    fontSize: 26,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  timeBoxLabel: {
    fontSize: 9,
    fontWeight: '700',
    marginTop: 2,
  },
  colonText: {
    fontSize: 24,
    fontWeight: '800',
    marginHorizontal: 2,
  },
  periodCol: {
    marginLeft: 8,
  },
  periodButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  periodText: {
    fontSize: 11,
    fontWeight: '700',
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 12,
  },
  gridSection: {
    marginTop: 6,
    marginBottom: 12,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  gridCell: {
    width: '22%',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCellText: {
    fontSize: 15,
  },
  stepperButton: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  stepperText: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionRow: {
    marginTop: 4,
  },
});
