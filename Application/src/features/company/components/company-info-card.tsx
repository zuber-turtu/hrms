import React from 'react';
import { StyleSheet, Pressable } from 'react-native';
import * as Linking from 'expo-linking';
import { Card, Stack, Row, Divider } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import type { CompanyProfile } from '../types';

export interface CompanyInfoCardProps {
  company?: CompanyProfile;
  showTaxInfo?: boolean;
}

export function CompanyInfoCard({ company, showTaxInfo = true }: CompanyInfoCardProps) {
  const { tokens } = useTheme();

  if (!company) return null;

  const handleOpenEmail = () => {
    if (company.support_email) {
      Linking.openURL(`mailto:${company.support_email}`);
    }
  };

  const handleOpenWebsite = () => {
    if (company.website) {
      const url = company.website.startsWith('http')
        ? company.website
        : `https://${company.website}`;
      Linking.openURL(url);
    }
  };

  return (
    <Stack gap="md">
      <Card variant="elevated" padding="lg">
        <Stack gap="md">
          <Row justify="space-between" align="center">
            <ThemedText variant="caption" style={{ fontWeight: '700', letterSpacing: 0.6 }}>
              CORPORATE IDENTITY
            </ThemedText>
            {showTaxInfo && company.cin ? <Badge label={`CIN: ${company.cin}`} variant="info" /> : null}
          </Row>

          <Stack gap="none">
            <ThemedText variant="title" style={{ fontSize: 22, fontWeight: '800' }}>
              {company.name || 'Company HRMS'}
            </ThemedText>
            {company.tagline ? (
              <ThemedText variant="muted" style={{ marginTop: 2 }}>
                {company.tagline}
              </ThemedText>
            ) : null}
          </Stack>

          {company.address ? (
            <Stack gap="xs">
              <ThemedText variant="caption" style={{ fontWeight: '700' }}>REGISTERED OFFICE</ThemedText>
              <ThemedText variant="body">{company.address}</ThemedText>
            </Stack>
          ) : null}

          {showTaxInfo && (company.gstin || company.pan) ? (
            <Row gap="sm" style={{ flexWrap: 'wrap' }}>
              {company.gstin ? <Badge label={`GSTIN: ${company.gstin}`} variant="default" /> : null}
              {company.pan ? <Badge label={`PAN: ${company.pan}`} variant="default" /> : null}
            </Row>
          ) : null}

          {company.support_email || company.website ? (
            <>
              <Divider />
              <Row justify="space-between" align="center" gap="sm" style={{ flexWrap: 'wrap' }}>
                {company.support_email ? (
                  <Pressable onPress={handleOpenEmail} style={styles.linkRow}>
                    <Icon name="mail" size={16} color={tokens.colors.primary} />
                    <ThemedText variant="body" style={[styles.linkText, { color: tokens.colors.primary }]}>
                      {company.support_email}
                    </ThemedText>
                  </Pressable>
                ) : null}

                {company.website ? (
                  <Pressable onPress={handleOpenWebsite} style={styles.linkRow}>
                    <Icon name="public" size={16} color={tokens.colors.primary} />
                    <ThemedText variant="body" style={[styles.linkText, { color: tokens.colors.primary }]}>
                      Visit Website
                    </ThemedText>
                  </Pressable>
                ) : null}
              </Row>
            </>
          ) : null}
        </Stack>
      </Card>

      <Card variant="elevated" padding="lg">
        <Stack gap="md">
          <Row justify="space-between" align="center">
            <ThemedText variant="caption" style={{ fontWeight: '700', letterSpacing: 0.6 }}>
              WORKING POLICIES & SCHEDULE
            </ThemedText>
            <Badge
              label={company.geofence_enabled ? 'GPS Geofenced' : 'Open Location'}
              variant={company.geofence_enabled ? 'success' : 'default'}
              showDot
            />
          </Row>

          <Row justify="space-between">
            <Stack gap="xs" style={{ flex: 1 }}>
              <ThemedText variant="caption">STANDARD SHIFT</ThemedText>
              <ThemedText variant="body" style={{ fontWeight: '700' }}>
                {company.standard_hours_per_day ?? 8.0} hrs / day
              </ThemedText>
            </Stack>
            <Stack gap="xs" style={{ flex: 1 }}>
              <ThemedText variant="caption">HALF-DAY THRESHOLD</ThemedText>
              <ThemedText variant="body" style={{ fontWeight: '700' }}>
                {company.half_day_threshold_hours ?? 4.5} hrs
              </ThemedText>
            </Stack>
          </Row>

          <Divider />

          <Row justify="space-between">
            <Stack gap="xs" style={{ flex: 1 }}>
              <ThemedText variant="caption">LUNCH BREAK</ThemedText>
              <ThemedText variant="body" style={{ fontWeight: '600' }}>
                {company.lunch_start_time || '13:00'} – {company.lunch_end_time || '14:00'} (
                {company.lunch_break_hours ?? 1}h)
              </ThemedText>
            </Stack>
            <Stack gap="xs" style={{ flex: 1 }}>
              <ThemedText variant="caption">GEOFENCE RADIUS</ThemedText>
              <ThemedText variant="body" style={{ fontWeight: '600' }}>
                {company.geofence_radius_meters ?? 200} meters
              </ThemedText>
            </Stack>
          </Row>
        </Stack>
      </Card>
    </Stack>
  );
}

const styles = StyleSheet.create({
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  linkText: {
    fontWeight: '600',
    fontSize: 13,
  },
});
