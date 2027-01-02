import React from 'react';
import { Text, type TextProps, StyleSheet } from 'react-native';
import { useTheme } from '@/theme';

export interface ThemedTextProps extends TextProps {
  variant?: 'body' | 'title' | 'caption' | 'muted' | 'header';
}

export function ThemedText({
  variant = 'body',
  style,
  children,
  ...props
}: ThemedTextProps) {
  const { tokens } = useTheme();

  const variantStyles = {
    body: {
      color: tokens.colors.text,
      fontFamily: tokens.typography.fonts.sans,
      fontSize: tokens.typography.fontSizes.base,
      fontWeight: tokens.typography.fontWeights.regular,
      letterSpacing: 0.1,
    },
    header: {
      color: tokens.colors.text,
      fontFamily: tokens.typography.fonts.heading,
      fontSize: tokens.typography.fontSizes.xl,
      fontWeight: tokens.typography.fontWeights.bold,
      letterSpacing: -0.3,
    },
    title: {
      color: tokens.colors.text,
      fontFamily: tokens.typography.fonts.heading,
      fontSize: tokens.typography.fontSizes.title,
      fontWeight: tokens.typography.fontWeights.bold,
      letterSpacing: -0.5,
    },
    caption: {
      color: tokens.colors.textMuted,
      fontFamily: tokens.typography.fonts.sans,
      fontSize: tokens.typography.fontSizes.xs,
      fontWeight: tokens.typography.fontWeights.regular,
      letterSpacing: 0.2,
    },
    muted: {
      color: tokens.colors.textMuted,
      fontFamily: tokens.typography.fonts.sans,
      fontSize: tokens.typography.fontSizes.sm,
      fontWeight: tokens.typography.fontWeights.regular,
      letterSpacing: 0.1,
    },
  };

  return (
    <Text style={[variantStyles[variant], style]} {...props}>
      {children}
    </Text>
  );
}

