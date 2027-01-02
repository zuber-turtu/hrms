import React, { type ReactNode } from 'react';
import { View, type ViewProps, StyleSheet } from 'react-native';
import { useTheme } from '@/theme';

export interface CardProps extends ViewProps {
  children: ReactNode;
  padding?: 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'elevated' | 'outlined' | 'subtle';
}

export function Card({
  children,
  padding = 'md',
  variant = 'elevated',
  style,
  ...props
}: CardProps) {
  const { tokens } = useTheme();

  const variantStyles = {
    elevated: {
      backgroundColor: tokens.colors.card,
      borderColor: tokens.colors.border,
      ...tokens.shadows.sm,
    },
    outlined: {
      backgroundColor: tokens.colors.card,
      borderColor: tokens.colors.border,
    },
    subtle: {
      backgroundColor: tokens.colors.surfaceSubtle,
      borderColor: tokens.colors.borderLight,
    },
  }[variant];

  return (
    <View
      style={[
        styles.card,
        {
          borderRadius: tokens.radii.lg,
          padding: tokens.spacing[padding],
        },
        variantStyles,
        style,
      ]}
      {...props}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
});

