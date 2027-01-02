import React from 'react';
import {
  Pressable,
  Text,
  ActivityIndicator,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/theme';
import { Icon, type IconName } from '@/icons';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}

export function Button({
  title,
  onPress,
  icon,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  style,
}: ButtonProps) {
  const { tokens } = useTheme();
  const isInteractive = !disabled && !isLoading;

  const bgColors: Record<string, string> = {
    primary: tokens.colors.primary,
    secondary: tokens.colors.primaryLight,
    outline: tokens.colors.card,
    danger: tokens.colors.error,
    ghost: 'transparent',
  };

  const textColors: Record<string, string> = {
    primary: tokens.colors.onPrimary,
    secondary: tokens.colors.primaryDark,
    outline: tokens.colors.primary,
    danger: tokens.colors.onPrimary,
    ghost: tokens.colors.primary,
  };

  const minHeights: Record<string, number> = {
    sm: 38,
    md: 46,
    lg: 52,
  };

  const fontSizes: Record<string, number> = {
    sm: tokens.typography.fontSizes.sm,
    md: tokens.typography.fontSizes.base,
    lg: tokens.typography.fontSizes.base + 1,
  };

  const iconSizes: Record<string, number> = {
    sm: 16,
    md: 18,
    lg: 20,
  };

  const borderColors: Record<string, string> = {
    primary: 'transparent',
    secondary: tokens.colors.primaryBorder,
    outline: tokens.colors.border,
    danger: 'transparent',
    ghost: 'transparent',
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !isInteractive, busy: isLoading }}
      onPress={isInteractive ? onPress : undefined}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: minHeights[size],
          backgroundColor: bgColors[variant],
          paddingHorizontal: size === 'sm' ? tokens.spacing.sm + 4 : tokens.spacing.md,
          paddingVertical: size === 'sm' ? 6 : 10,
          borderRadius: tokens.radii.md,
          borderColor: borderColors[variant],
          borderWidth: variant === 'outline' || variant === 'secondary' ? 1 : 0,
          opacity: !isInteractive ? 0.55 : pressed ? 0.84 : 1,
          transform: [{ scale: pressed && isInteractive ? 0.985 : 1 }],
        },
        variant === 'primary' && isInteractive ? tokens.shadows.sm : undefined,
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator color={textColors[variant]} size="small" />
      ) : (
        <>
          {icon ? (
            <Icon
              name={icon}
              size={iconSizes[size]}
              color={textColors[variant]}
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.text,
              {
                color: textColors[variant],
                fontSize: fontSizes[size],
                fontWeight: tokens.typography.fontWeights.semibold,
              },
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  text: {
    textAlign: 'center',
    letterSpacing: 0.15,
  },
});
