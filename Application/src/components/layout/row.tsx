import React, { type ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { useTheme } from '@/theme';

export interface RowProps extends ViewProps {
  children: ReactNode;
  gap?: 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  align?: 'flex-start' | 'center' | 'flex-end';
  justify?: 'flex-start' | 'center' | 'space-between' | 'flex-end';
}

export function Row({
  children,
  gap = 'sm',
  align = 'center',
  justify = 'flex-start',
  style,
  ...props
}: RowProps) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: align,
          justifyContent: justify,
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

