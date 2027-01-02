import React from 'react';
import { View, type ViewProps } from 'react-native';
import { useTheme } from '@/theme';

export interface ThemedViewProps extends ViewProps {
  variant?: 'background' | 'surface' | 'card';
}

export function ThemedView({
  variant = 'background',
  style,
  children,
  ...props
}: ThemedViewProps) {
  const { tokens } = useTheme();

  const variantStyles = {
    background: { backgroundColor: tokens.colors.background },
    surface: { backgroundColor: tokens.colors.surface },
    card: { backgroundColor: tokens.colors.card },
  };

  return (
    <View style={[variantStyles[variant], style]} {...props}>
      {children}
    </View>
  );
}

