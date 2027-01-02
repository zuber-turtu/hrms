import React, { useState } from 'react';
import { View, StyleSheet, Image, Pressable } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { API_BASE_URL } from '@/constants/env';
import { formatRoleLabel } from '@/features/auth/store/selectors';
import type { EmployeeProfile } from '../types';

export interface ProfileCardProps {
  profile?: EmployeeProfile;
  onEditPress?: () => void;
}

export function ProfileCard({ profile, onEditPress }: ProfileCardProps) {
  const { tokens } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);

  if (!profile) return null;

  const department = profile.department_name ?? profile.departmentName;
  const designation = profile.designation_title ?? profile.designationTitle;
  const avatarUrl = profile.avatar_url ?? profile.avatarUrl;
  const roleLabel = formatRoleLabel(profile.role);

  const getAvatarUri = (url?: string) => {
    if (!url) return null;
    if (url.startsWith('http')) return url;
    const baseUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    return `${baseUrl}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  const avatarUri = getAvatarUri(avatarUrl);

  const initials = (profile.name || 'User')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Card variant="elevated" padding="none" style={styles.card}>
      {/* Top Profile Header */}
      <View style={[styles.mainSection, { backgroundColor: tokens.colors.card }]}>
        <Row gap="md" align="center">
          {/* Avatar Container with Active Indicator */}
          <View style={styles.avatarWrapper}>
            <View
              style={[
                styles.avatar,
                {
                  backgroundColor: tokens.colors.primaryLight,
                  borderColor: tokens.colors.primaryBorder,
                },
              ]}
            >
              {avatarUri && !imageFailed ? (
                <Image
                  source={{ uri: avatarUri }}
                  style={styles.avatarImg}
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <ThemedText style={[styles.avatarText, { color: tokens.colors.primaryDark }]}>
                  {initials}
                </ThemedText>
              )}
            </View>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: tokens.colors.success,
                  borderColor: tokens.colors.card,
                },
              ]}
            />
          </View>

          {/* User Details */}
          <Stack gap="none" style={{ flex: 1 }}>
            <Row justify="space-between" align="center">
              <ThemedText
                variant="header"
                style={[styles.nameText, { color: tokens.colors.text }]}
                numberOfLines={1}
              >
                {profile.name}
              </ThemedText>

              {onEditPress ? (
                <Pressable
                  onPress={onEditPress}
                  style={({ pressed }) => [
                    styles.editPill,
                    {
                      backgroundColor: tokens.colors.primaryLight,
                      borderColor: tokens.colors.primaryBorder,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                  hitSlop={8}
                  accessibilityLabel="Edit Profile"
                >
                  <Icon name="edit" size={13} color={tokens.colors.primary} />
                  <ThemedText
                    style={[styles.editPillText, { color: tokens.colors.primaryDark }]}
                  >
                    Edit
                  </ThemedText>
                </Pressable>
              ) : null}
            </Row>

            {designation || department ? (
              <ThemedText
                variant="caption"
                style={[styles.designationText, { color: tokens.colors.primaryMid }]}
                numberOfLines={1}
              >
                {[designation, department].filter(Boolean).join(' • ')}
              </ThemedText>
            ) : null}

            <ThemedText
              variant="caption"
              style={[styles.emailText, { color: tokens.colors.textMuted }]}
              numberOfLines={1}
            >
              {profile.company_email || profile.personal_email || profile.email}
            </ThemedText>

            <Row gap="xs" align="center" style={{ marginTop: 8, flexWrap: 'wrap' }}>
              <Badge
                label={roleLabel}
                variant="info"
                showDot
              />
              <Badge
                label={profile.employee_code || profile.employeeCode || `#${String(profile.id).padStart(4, '0')}`}
                variant="default"
              />
            </Row>
          </Stack>
        </Row>
      </View>

      {/* Glance Strip: 3 Metrics */}
      <View
        style={[
          styles.glanceStrip,
          {
            backgroundColor: tokens.colors.surfaceSubtle,
            borderTopColor: tokens.colors.borderLight,
          },
        ]}
      >
        <Row justify="space-between" align="center">
          <View style={styles.glanceCol}>
            <ThemedText variant="caption" style={[styles.glanceLabel, { color: tokens.colors.textMuted }]}>
              STATUS
            </ThemedText>
            <Row align="center" gap="xs" style={{ marginTop: 2 }}>
              <View style={[styles.indicatorDot, { backgroundColor: tokens.colors.success }]} />
              <ThemedText variant="caption" style={[styles.glanceValue, { color: tokens.colors.text }]}>
                Active
              </ThemedText>
            </Row>
          </View>

          <View style={[styles.glanceDivider, { backgroundColor: tokens.colors.borderLight }]} />

          <View style={styles.glanceCol}>
            <ThemedText variant="caption" style={[styles.glanceLabel, { color: tokens.colors.textMuted }]}>
              DEPARTMENT
            </ThemedText>
            <ThemedText
              variant="caption"
              style={[styles.glanceValue, { color: tokens.colors.text, marginTop: 2 }]}
              numberOfLines={1}
            >
              {department || 'General'}
            </ThemedText>
          </View>
        </Row>

        {profile.role !== 'super_admin' &&
        profile.role !== 'admin' &&
        (profile.reporting_manager_name || profile.assigned_hr_name) ? (
          <Row
            justify="space-between"
            align="center"
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: tokens.colors.borderLight,
            }}
          >
            <View style={styles.glanceCol}>
              <ThemedText variant="caption" style={[styles.glanceLabel, { color: tokens.colors.textMuted }]}>
                REPORTING MANAGER
              </ThemedText>
              <ThemedText
                variant="caption"
                style={[styles.glanceValue, { color: tokens.colors.text, marginTop: 2 }]}
                numberOfLines={1}
              >
                {profile.reporting_manager_name || 'Department Manager'}
              </ThemedText>
            </View>

            <View style={[styles.glanceDivider, { backgroundColor: tokens.colors.borderLight }]} />

            <View style={styles.glanceCol}>
              <ThemedText variant="caption" style={[styles.glanceLabel, { color: tokens.colors.textMuted }]}>
                ASSIGNED HR
              </ThemedText>
              <ThemedText
                variant="caption"
                style={[styles.glanceValue, { color: tokens.colors.text, marginTop: 2 }]}
                numberOfLines={1}
              >
                {profile.assigned_hr_name || 'HR Administration'}
              </ThemedText>
            </View>
          </Row>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    overflow: 'hidden',
  },
  mainSection: {
    padding: 16,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarText: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  statusDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
  },
  nameText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  designationText: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  emailText: {
    fontSize: 12,
    marginTop: 2,
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  editPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  glanceStrip: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
  },
  glanceCol: {
    alignItems: 'center',
    flex: 1,
  },
  glanceLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  glanceValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  indicatorDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  glanceDivider: {
    width: 1,
    height: 22,
  },
});
