import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import * as Linking from 'expo-linking';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { formatRoleLabel } from '@/features/auth/store/selectors';
import type { Colleague } from '../types';

export interface ColleagueCardProps {
  colleague: Colleague;
  canResetPassword?: boolean;
  canEdit?: boolean;
  onResetPasswordPress?: (colleague: Colleague) => void;
  onEditPress?: (colleague: Colleague) => void;
}

export function ColleagueCard({
  colleague,
  canResetPassword = false,
  canEdit = false,
  onResetPasswordPress,
  onEditPress,
}: ColleagueCardProps) {
  const { tokens } = useTheme();

  const initials = (colleague.name || 'User')
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const handleCall = () => {
    if (colleague.phone_number) {
      Linking.openURL(`tel:${colleague.phone_number}`);
    }
  };

  const hasActions =
    Boolean(colleague.phone_number) ||
    Boolean(canEdit && onEditPress) ||
    Boolean(canResetPassword && onResetPasswordPress);

  return (
    <Card variant="elevated" padding="md">
      <Stack gap="sm">
        <Row gap="md" align="center">
          <View style={[styles.avatar, { backgroundColor: tokens.colors.primaryDark }]}>
            <ThemedText style={[styles.avatarText, { color: tokens.colors.onDark }]}>
              {initials}
            </ThemedText>
          </View>

          <Stack gap="none" style={{ flex: 1 }}>
            <Row justify="space-between" align="center" gap="xs">
              <ThemedText variant="header" style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>
                {colleague.name}
              </ThemedText>
              <Badge label={formatRoleLabel(colleague.role)} variant="info" />
            </Row>
            <ThemedText variant="muted" style={{ fontSize: 12 }} numberOfLines={1}>
              {[colleague.designation_title, colleague.department_name || 'General']
                .filter(Boolean)
                .join(' • ')}
            </ThemedText>
          </Stack>
        </Row>

        {hasActions ? (
          <Row gap="xs" align="center" style={{ marginTop: 4 }}>
            {colleague.phone_number ? (
              <Button
                title="Call"
                icon="call"
                variant="outline"
                size="sm"
                onPress={handleCall}
                style={{ flex: 1 }}
              />
            ) : null}
            {canEdit && onEditPress ? (
              <Button
                title="Edit"
                icon="edit"
                variant="outline"
                size="sm"
                onPress={() => onEditPress(colleague)}
                style={{ flex: 1 }}
              />
            ) : null}
            {canResetPassword && onResetPasswordPress ? (
              <Pressable
                onPress={() => onResetPasswordPress(colleague)}
                accessibilityRole="button"
                accessibilityLabel={`Reset password for ${colleague.name}`}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.resetIconBtn,
                  {
                    backgroundColor: tokens.colors.warningLight,
                    borderColor: tokens.colors.warningBorder,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Icon name="key" size={18} color={tokens.colors.warningDark} />
              </Pressable>
            ) : null}
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '700',
  },
  resetIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
