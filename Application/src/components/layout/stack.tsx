import React, { type ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { useTheme } from '@/theme';

export interface StackProps extends ViewProps {
  children: ReactNode;
  gap?: 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export function Stack({ children, gap = 'md', style, ...props }: StackProps) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        {
          flexDirection: 'column',
          gap: tokens.spacing[gap],
        },
        style,
      ]}
      {...props}
    >
      {children}
    </View>
  );
}

