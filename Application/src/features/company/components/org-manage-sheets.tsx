import React, { useState, useRef } from 'react';
import { Alert, type TextInput as RNTextInput } from 'react-native';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Sheet, TextInput, Button } from '@/components/ui';
import {
  useCreateDepartmentMutation,
  useCreateDesignationMutation,
  useAdminResetPasswordMutation,
} from '../services/company-api';
import { validatePasswordStrength } from '@/utils/password-policy';
import type { Colleague, Department } from '../types';

export function CreateDepartmentSheet({
  visible,
  onClose,
  onSuccess,
}: {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const codeRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [createDepartment, { isLoading }] = useCreateDepartmentMutation();

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Department Name Required', 'Enter a department name.');
      return;
    }
    try {
      await createDepartment({
        name: name.trim(),
        code: code.trim() ? code.trim().toUpperCase() : undefined,
      }).unwrap();
      setName('');
      setCode('');
      onClose();
      onSuccess?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Error', error.data?.detail || 'Could not create department.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add Department"
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Create"
            icon="add"
            variant="primary"
            onPress={handleSave}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <TextInput
          label="Department Name"
          placeholder="e.g., Engineering"
          value={name}
          onChangeText={setName}
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => codeRef.current?.focus()}
        />
        <TextInput
          ref={codeRef}
          label="Short Code (Optional)"
          placeholder="e.g., ENG"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          returnKeyType="done"
          onSubmitEditing={handleSave}
        />
      </Stack>
    </Sheet>
  );
}

export function CreateDesignationSheet({
  visible,
  department,
  onClose,
  onSuccess,
}: {
  visible: boolean;
  department: Department | null;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const [title, setTitle] = useState('');
  const [createDesignation, { isLoading }] = useCreateDesignationMutation();

  if (!department) return null;

  const handleSave = async () => {
    if (!title.trim()) {
      Alert.alert('Title Required', 'Enter a designation title.');
      return;
    }
    try {
      await createDesignation({
        deptId: department.id,
        title: title.trim(),
      }).unwrap();
      setTitle('');
      onClose();
      onSuccess?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Error', error.data?.detail || 'Could not add designation.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Add Role — ${department.name}`}
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Add Role"
            icon="add"
            variant="primary"
            onPress={handleSave}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <TextInput
          label="Designation Title"
          placeholder="e.g., Senior Software Engineer"
          value={title}
          onChangeText={setTitle}
          returnKeyType="done"
          onSubmitEditing={handleSave}
        />
      </Stack>
    </Sheet>
  );
}

export function AdminResetPasswordSheet({
  visible,
  employee,
  onClose,
}: {
  visible: boolean;
  employee: Colleague | null;
  onClose: () => void;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [resetPassword, { isLoading }] = useAdminResetPasswordMutation();

  if (!employee) return null;

  const handleReset = async () => {
    const passwordErr = validatePasswordStrength(newPassword);
    if (passwordErr) {
      Alert.alert('Invalid Password', passwordErr);
      return;
    }
    try {
      await resetPassword({ empId: employee.id, new_password: newPassword }).unwrap();
      Alert.alert(
        'Password Reset',
        `Credentials for ${employee.name} have been updated and emailed. All active sessions have been revoked.`
      );
      setNewPassword('');
      onClose();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Reset Blocked', error.data?.detail || 'Not permitted to reset credentials for this account.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Reset Staff Password"
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Reset Password"
            icon="key"
            variant="danger"
            onPress={handleReset}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="muted">
          Set a new temporary password for {employee.name} ({employee.email}). Their existing sessions will be signed out immediately.
        </ThemedText>
        <TextInput
          label="New Password"
          placeholder="Min 8 chars (A-Z, a-z, 0-9, special)"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          returnKeyType="done"
          onSubmitEditing={handleReset}
        />
      </Stack>
    </Sheet>
  );
}
