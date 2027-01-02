import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Card, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { useTheme } from '@/theme';
import type { Department } from '../types';

export interface DepartmentCardProps {
  department: Department;
  canManage?: boolean;
  onAddDesignation?: (dept: Department) => void;
  onDeleteDepartment?: (dept: Department) => void;
}

export function DepartmentCard({
  department,
  canManage = false,
  onAddDesignation,
  onDeleteDepartment,
}: DepartmentCardProps) {
  const { tokens } = useTheme();

  return (
    <Card variant="elevated" padding="md">
      <Stack gap="sm">
        <Row justify="space-between" align="center" gap="sm">
          <ThemedText variant="header" style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>
            {department.name}
          </ThemedText>
          {department.code ? <Badge label={department.code} variant="info" /> : null}
        </Row>

        <Stack gap="xs">
          <ThemedText variant="caption" style={{ fontWeight: '700', letterSpacing: 0.5 }}>
            DESIGNATIONS ({department.designations?.length || 0})
          </ThemedText>
          {department.designations && department.designations.length > 0 ? (
            <Row gap="xs" style={{ flexWrap: 'wrap' }}>
              {department.designations.map((desig) => (
                <View
                  key={desig.id}
                  style={[
                    styles.designationPill,
                    {
                      backgroundColor: tokens.colors.primaryLight,
                      borderColor: tokens.colors.primaryBorder,
                    },
                  ]}
                >
                  <ThemedText
                    variant="caption"
                    style={{ fontWeight: '600', color: tokens.colors.primaryDark }}
                  >
                    {desig.title}
                  </ThemedText>
                </View>
              ))}
            </Row>
          ) : (
            <ThemedText variant="muted" style={{ fontSize: 12 }}>
              No designations configured yet.
            </ThemedText>
          )}
        </Stack>

        {canManage ? (
          <Row gap="xs" style={{ marginTop: 2 }}>
            {onAddDesignation ? (
              <Button
                title="Add Role"
                icon="add"
                variant="secondary"
                size="sm"
                onPress={() => onAddDesignation(department)}
                style={{ flex: 1 }}
              />
            ) : null}
            {onDeleteDepartment ? (
              <Button
                title="Delete"
                icon="delete"
                variant="outline"
                size="sm"
                onPress={() => onDeleteDepartment(department)}
              />
            ) : null}
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

const styles = StyleSheet.create({
  designationPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 4,
  },
});
