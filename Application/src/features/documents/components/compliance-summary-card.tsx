import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import type { ComplianceSummary } from '../types';

export interface ComplianceSummaryCardProps {
  summary?: ComplianceSummary;
  isLoading?: boolean;
}

export function ComplianceSummaryCard({ summary, isLoading }: ComplianceSummaryCardProps) {
  const { tokens } = useTheme();

  if (isLoading || !summary) {
    return null;
  }

  const rate = summary.compliance_rate ?? 0;
  const isHealthy = rate >= 80;

  return (
    <Card
      variant="elevated"
      padding="md"
      style={[
        styles.card,
        { backgroundColor: tokens.colors.card, borderColor: tokens.colors.border },
      ]}
    >
      <Stack gap="sm">
        <Row justify="space-between" align="center">
          <Row align="center" gap="xs">
            <Icon name="verified_user" size={16} color={tokens.colors.primary} />
            <ThemedText variant="body" style={[styles.title, { color: tokens.colors.text }]}>
              Corporate KYC Compliance
            </ThemedText>
          </Row>
          <View
            style={[
              styles.ratePill,
              { backgroundColor: isHealthy ? tokens.colors.successLight : tokens.colors.warningLight },
            ]}
          >
            <ThemedText
              variant="caption"
              style={[
                styles.rateText,
                { color: isHealthy ? tokens.colors.successDark : tokens.colors.warningDark },
              ]}
            >
              {rate}%
            </ThemedText>
          </View>
        </Row>

        <View style={[styles.progressTrack, { backgroundColor: tokens.colors.surface }]}>
          <View
            style={[
              styles.progressBar,
              {
                width: `${Math.min(100, Math.max(0, rate))}%`,
                backgroundColor: isHealthy ? tokens.colors.success : tokens.colors.warning,
              },
            ]}
          />
        </View>

        <Row justify="space-between" gap="xs" style={styles.metricsRow}>
          <View style={[styles.metricItem, { backgroundColor: tokens.colors.surfaceSubtle }]}>
            <ThemedText variant="caption" style={[styles.metricLabel, { color: tokens.colors.textMuted }]}>
              Fully Verified
            </ThemedText>
            <ThemedText variant="body" style={[styles.metricValue, { color: tokens.colors.text }]}>
              {summary.fully_compliant_employees} / {summary.total_employees}
            </ThemedText>
          </View>

          <View style={[styles.metricItem, { backgroundColor: tokens.colors.surfaceSubtle }]}>
            <ThemedText variant="caption" style={[styles.metricLabel, { color: tokens.colors.textMuted }]}>
              Pending Review
            </ThemedText>
            <ThemedText
              variant="body"
              style={[
                styles.metricValue,
                { color: summary.pending_verifications > 0 ? tokens.colors.warningDark : tokens.colors.text },
              ]}
            >
              {summary.pending_verifications}
            </ThemedText>
          </View>

          <View style={[styles.metricItem, { backgroundColor: tokens.colors.surfaceSubtle }]}>
            <ThemedText variant="caption" style={[styles.metricLabel, { color: tokens.colors.textMuted }]}>
              Rejected
            </ThemedText>
            <ThemedText
              variant="body"
              style={[
                styles.metricValue,
                { color: summary.rejected_documents > 0 ? tokens.colors.error : tokens.colors.text },
              ]}
            >
              {summary.rejected_documents}
            </ThemedText>
          </View>
        </Row>
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  title: {
    fontWeight: '700',
  },
  ratePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  rateText: {
    fontWeight: '800',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 3,
  },
  metricsRow: {
    marginTop: 4,
  },
  metricItem: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 10,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
