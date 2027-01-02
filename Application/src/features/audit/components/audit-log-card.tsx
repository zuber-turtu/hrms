import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { useTheme } from '@/theme';
import type { AuditLog } from '../types';

export interface AuditLogCardProps {
  log: AuditLog;
}

function getActionVariant(action: string): 'error' | 'warning' | 'success' | 'info' | 'default' {
  const upper = action.toUpperCase();
  if (upper.includes('DELETE') || upper.includes('REJECT') || upper.includes('RESET')) return 'error';
  if (upper.includes('OVERRIDE') || upper.includes('EDIT') || upper.includes('UPDATE')) return 'warning';
  if (upper.includes('CREATE') || upper.includes('APPROVE') || upper.includes('CHECK_IN')) return 'success';
  if (upper.includes('PASSWORD') || upper.includes('ROLE')) return 'info';
  return 'default';
}

function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function AuditLogCard({ log }: AuditLogCardProps) {
  const { tokens } = useTheme();
  const variant = getActionVariant(log.action);
  const formattedAction = log.action.replace(/_/g, ' ');

  return (
    <Card variant="elevated" padding="md">
      <Stack gap="sm">
        <Row justify="space-between" align="center" gap="sm">
          <Badge label={formattedAction} variant={variant} showDot />
          <ThemedText variant="caption" style={styles.timestamp}>
            {formatAuditTime(log.timestamp)}
          </ThemedText>
        </Row>

        <Row justify="space-between" align="center">
          <ThemedText variant="body" style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>
            {log.entity}
            {log.entity_id ? ` #${log.entity_id}` : ''}
          </ThemedText>
          <ThemedText variant="caption" style={{ color: tokens.colors.primary, fontWeight: '600' }}>
            {log.actor_email || 'System'}
          </ThemedText>
        </Row>

        {log.old_value || log.new_value ? (
          <View
            style={[
              styles.diffBox,
              {
                backgroundColor: tokens.colors.surfaceSubtle,
                borderColor: tokens.colors.borderLight,
              },
            ]}
          >
            {log.old_value ? (
              <ThemedText variant="caption" style={[styles.diffLine, { color: tokens.colors.errorDark }]}>
                − {log.old_value}
              </ThemedText>
            ) : null}
            {log.new_value ? (
              <ThemedText variant="caption" style={[styles.diffLine, { color: tokens.colors.successDark }]}>
                + {log.new_value}
              </ThemedText>
            ) : null}
          </View>
        ) : null}
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  timestamp: {
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  diffBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  diffLine: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
});
