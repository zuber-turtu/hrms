import React, { useState, useRef } from 'react';
import { Alert, Pressable, type TextInput as RNTextInput } from 'react-native';
import { Sheet, Button, TextInput, AlertBanner } from '@/components/ui';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { useTheme } from '@/theme';
import { validatePasswordStrength } from '@/utils/password-policy';
import { useChangePasswordMutation } from '../services/profile-api';

export interface ChangePasswordSheetProps {
  visible: boolean;
  onClose: () => void;
  onPasswordChanged?: () => void;
  onForgotPassword?: () => void;
}

export function ChangePasswordSheet({
  visible,
  onClose,
  onPasswordChanged,
  onForgotPassword,
}: ChangePasswordSheetProps) {
  const { tokens } = useTheme();
  const newPassRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const confirmPassRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const [changePasswordMutation, { isLoading }] = useChangePasswordMutation();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMessage(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    setErrorMessage(null);

    if (!currentPassword) {
      setErrorMessage('Please enter your current password.');
      return;
    }
    const passwordErr = validatePasswordStrength(newPassword);
    if (passwordErr) {
      setErrorMessage(passwordErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirm password do not match.');
      return;
    }

    try {
      await changePasswordMutation({
        current_password: currentPassword,
        new_password: newPassword,
      }).unwrap();

      Alert.alert(
        'Password Updated',
        'Your password has been changed and all previous sessions were signed out. Please sign in again with your new password.',
        [
          {
            text: 'Sign In Again',
            onPress: () => {
              handleClose();
              onPasswordChanged?.();
            },
          },
        ]
      );
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      setErrorMessage(
        error.data?.detail ||
          error.message ||
          'Failed to change password. Please verify your current password.'
      );
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={handleClose}
      title="Change Password"
      footer={
        <Row gap="sm">
          <Button
            title="Cancel"
            variant="outline"
            size="md"
            onPress={handleClose}
            style={{ flex: 1 }}
          />
          <Button
            title="Update Password"
            icon="lock"
            variant="primary"
            size="md"
            onPress={handleSubmit}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="muted">
          Changing your password invalidates all existing active sessions for security.
        </ThemedText>

        <TextInput
          label="Current Password"
          placeholder="Enter current password"
          secureTextEntry
          value={currentPassword}
          onChangeText={setCurrentPassword}
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => newPassRef.current?.focus()}
        />

        <TextInput
          ref={newPassRef}
          label="New Password"
          placeholder="Min 8 chars (A-Z, a-z, 0-9, special)"
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => confirmPassRef.current?.focus()}
        />

        <TextInput
          ref={confirmPassRef}
          label="Confirm New Password"
          placeholder="Re-type new password"
          secureTextEntry
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
        />

        {onForgotPassword ? (
          <Pressable
            onPress={() => {
              handleClose();
              onForgotPassword();
            }}
            hitSlop={8}
            style={({ pressed }) => ({
              alignSelf: 'flex-end',
              opacity: pressed ? 0.65 : 1,
            })}
          >
            <ThemedText
              variant="caption"
              style={{
                color: tokens.colors.primaryDark,
                fontWeight: '700',
                fontSize: 12,
              }}
            >
              Forgot current password? Reset via Email
            </ThemedText>
          </Pressable>
        ) : null}

        {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
      </Stack>
    </Sheet>
  );
}
