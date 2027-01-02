import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { ThemedText } from '@/components/themed';
import { Icon, type IconName } from '@/icons';
import { useTheme } from '@/theme';

export interface AlertBannerProps {
  variant?: 'error' | 'warning' | 'info' | 'success';
  title?: string;
  message: string;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}

export function AlertBanner({
  variant = 'error',
  title,
  message,
  icon,
  style,
}: AlertBannerProps) {
  const { tokens } = useTheme();

  const palette = {
    error: {
      bg: tokens.colors.errorLight,
      border: tokens.colors.errorBorder,
      text: tokens.colors.errorDark,
      iconColor: tokens.colors.error,
      defaultIcon: 'error' as IconName,
    },
    warning: {
      bg: tokens.colors.warningSurface,
      border: tokens.colors.warningBorder,
      text: tokens.colors.warningDark,
      iconColor: tokens.colors.warning,
      defaultIcon: 'error' as IconName,
    },
    info: {
      bg: tokens.colors.infoLight,
      border: tokens.colors.infoBorder,
      text: tokens.colors.infoDark,
      iconColor: tokens.colors.info,
      defaultIcon: 'description' as IconName,
    },
    success: {
      bg: tokens.colors.successLight,
      border: tokens.colors.successBorder,
      text: tokens.colors.successDark,
      iconColor: tokens.colors.success,
      defaultIcon: 'check_circle' as IconName,
    },
  }[variant];

  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.container,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: tokens.radii.md,
        },
        style,
      ]}
    >
      <Icon name={icon ?? palette.defaultIcon} size={16} color={palette.iconColor} />
      <View style={styles.textWrap}>
        {title ? (
          <ThemedText variant="caption" style={[styles.title, { color: palette.text }]}>
            {title}
          </ThemedText>
        ) : null}
        <ThemedText variant="caption" style={[styles.message, { color: palette.text }]}>
          {message}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontWeight: '700',
  },
  message: {
    fontWeight: '600',
  },
});
