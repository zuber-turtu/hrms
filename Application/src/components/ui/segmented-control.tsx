import React from 'react';
import { View, Pressable, Text, StyleSheet } from 'react-native';
import { useTheme } from '@/theme';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  badgeCount?: number;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
          borderRadius: tokens.radii.md,
        },
      ]}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            onPress={() => onChange(opt.value)}
            style={[
              styles.tab,
              {
                borderRadius: tokens.radii.sm + 1,
                backgroundColor: isActive ? tokens.colors.card : 'transparent',
              },
              isActive ? tokens.shadows.sm : undefined,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: isActive ? tokens.colors.primaryDark : tokens.colors.textMuted,
                  fontWeight: isActive ? '700' : '600',
                },
              ]}
            >
              {opt.label}
            </Text>
            {typeof opt.badgeCount === 'number' && opt.badgeCount > 0 ? (
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor: isActive ? tokens.colors.primary : tokens.colors.warning,
                  },
                ]}
              >
                <Text style={[styles.countText, { color: tokens.colors.onPrimary }]}>
                  {opt.badgeCount > 99 ? '99+' : opt.badgeCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 4,
    borderWidth: 1,
    gap: 4,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    gap: 6,
  },
  label: {
    fontSize: 13,
  },
  countPill: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 10,
    fontWeight: '800',
  },
});
