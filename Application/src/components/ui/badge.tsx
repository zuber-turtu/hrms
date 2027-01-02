import React from 'react';
import { View, Text, StyleSheet, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme';

export interface BadgeProps {
  label: string;
  variant?: 'success' | 'warning' | 'error' | 'info' | 'default';
  showDot?: boolean;
  style?: ViewStyle;
}

export function Badge({ label, variant = 'default', showDot = false, style }: BadgeProps) {
  const { tokens } = useTheme();

  const variantStyles = {
    default: {
      bg: tokens.colors.surface,
      border: tokens.colors.border,
      text: tokens.colors.textMuted,
      dot: tokens.colors.textMuted,
    },
    success: {
      bg: tokens.colors.successLight,
      border: tokens.colors.successBorder,
      text: tokens.colors.successDark,
      dot: tokens.colors.success,
    },
    warning: {
      bg: tokens.colors.warningLight,
      border: tokens.colors.warningBorder,
      text: tokens.colors.warningDark,
      dot: tokens.colors.warning,
    },
    error: {
      bg: tokens.colors.errorLight,
      border: tokens.colors.errorBorder,
      text: tokens.colors.errorDark,
      dot: tokens.colors.error,
    },
    info: {
      bg: tokens.colors.infoLight,
      border: tokens.colors.infoBorder,
      text: tokens.colors.infoDark,
      dot: tokens.colors.info,
    },
  };

  const current = variantStyles[variant] ?? variantStyles.default;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: current.bg,
          borderColor: current.border,
          borderRadius: tokens.radii.full,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: tokens.spacing.xs / 1.5,
        },
        style,
      ]}
    >
      {showDot ? (
        <View
          style={[
            styles.dot,
            { backgroundColor: current.dot },
          ]}
        />
      ) : null}
      <Text
        style={[
          styles.text,
          {
            color: current.text,
            fontSize: tokens.typography.fontSizes.xs,
            fontWeight: tokens.typography.fontWeights.semibold,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  text: {
    letterSpacing: 0.3,
    textTransform: 'capitalize',
  },
});

