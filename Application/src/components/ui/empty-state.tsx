import React from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme';
import { ThemedText } from '@/components/themed';
import { Button } from './button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionTitle?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export function EmptyState({
  icon,
  title,
  description,
  actionTitle,
  onAction,
  style,
}: EmptyStateProps) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          padding: tokens.spacing.xl,
          borderRadius: tokens.radii.lg,
          backgroundColor: tokens.colors.surfaceSubtle,
          borderColor: tokens.colors.borderLight,
        },
        style,
      ]}
    >
      {icon ? <View style={styles.iconContainer}>{icon}</View> : null}
      <ThemedText variant="header" style={styles.title}>
        {title}
      </ThemedText>
      {description ? (
        <ThemedText variant="muted" style={styles.description}>
          {description}
        </ThemedText>
      ) : null}
      {actionTitle && onAction ? (
        <Button
          title={actionTitle}
          variant="outline"
          size="sm"
          onPress={onAction}
          style={styles.action}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    marginVertical: 12,
  },
  iconContainer: {
    marginBottom: 12,
  },
  title: {
    textAlign: 'center',
    marginBottom: 4,
  },
  description: {
    textAlign: 'center',
    maxWidth: 260,
    marginBottom: 16,
  },
  action: {
    marginTop: 8,
  },
});
