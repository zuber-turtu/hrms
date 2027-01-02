import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '@/theme';
import { ThemedText } from '@/components/themed';
import { Icon } from '@/icons';
import { Button } from './button';

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({
  title = 'Unable to load data',
  message = 'We could not reach the HRMS server. Check your connection and try again.',
  onRetry,
  retryLabel = 'Try Again',
}: ErrorStateProps) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.errorLight,
          borderColor: tokens.colors.errorBorder,
          borderRadius: tokens.radii.lg,
        },
      ]}
    >
      <View style={[styles.iconCircle, { backgroundColor: tokens.colors.errorSurfaceSubtle }]}>
        <Icon name="error" size={24} color={tokens.colors.error} />
      </View>
      <ThemedText variant="header" style={[styles.title, { color: tokens.colors.errorDark }]}>
        {title}
      </ThemedText>
      <ThemedText variant="muted" style={[styles.message, { color: tokens.colors.errorDark }]}>
        {message}
      </ThemedText>
      {onRetry ? (
        <Button
          title={retryLabel}
          icon="refresh"
          variant="outline"
          size="sm"
          onPress={onRetry}
          style={{ marginTop: 8, minWidth: 140, borderColor: tokens.colors.error }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    gap: 6,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  title: {
    fontSize: 16,
    textAlign: 'center',
  },
  message: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
