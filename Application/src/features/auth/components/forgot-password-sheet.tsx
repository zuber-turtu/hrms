import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { Sheet, Button, TextInput, AlertBanner } from '@/components/ui';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { useForgotPasswordMutation } from '../services/auth-api';

export interface ForgotPasswordSheetProps {
  visible: boolean;
  initialEmail?: string;
  lockEmail?: boolean;
  onClose: () => void;
}

export function ForgotPasswordSheet({
  visible,
  initialEmail = '',
  lockEmail = false,
  onClose,
}: ForgotPasswordSheetProps) {
  const [email, setEmail] = useState(initialEmail);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [forgotPassword, { isLoading }] = useForgotPasswordMutation();

  useEffect(() => {
    if (visible) {
      setEmail(initialEmail);
      setStatusMessage(null);
      setIsSuccess(false);
    }
  }, [visible, initialEmail]);

  const trimmedEmail = email.trim().toLowerCase();
  const isValidEmail = Boolean(trimmedEmail && trimmedEmail.includes('@') && trimmedEmail.includes('.'));

  const handleSubmit = async () => {
    if (!isValidEmail) {
      setStatusMessage('Please enter a valid work email address.');
      setIsSuccess(false);
      return;
    }

    try {
      setStatusMessage(null);
      const res = await forgotPassword({ email: trimmedEmail }).unwrap();
      setIsSuccess(true);
      setStatusMessage(res.message || 'If an account exists, a secure reset link has been dispatched to your email.');
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      setIsSuccess(false);
      setStatusMessage(error.data?.detail || 'Unable to request password reset. Please try again.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Reset Password"
      footer={
        <Row gap="sm">
          <Button
            title="Cancel"
            variant="outline"
            onPress={onClose}
            style={{ flex: 1 }}
          />
          <Button
            title="Send Reset Link"
            icon="mail"
            variant="primary"
            onPress={handleSubmit}
            isLoading={isLoading}
            disabled={!isValidEmail || isSuccess}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <ThemedText variant="muted" style={{ fontSize: 13, lineHeight: 19 }}>
          {lockEmail
            ? 'We will send a secure password reset link to your signed-in account email.'
            : 'Enter your registered work email to receive secure instructions to reset your account password.'}
        </ThemedText>

        {statusMessage ? (
          <AlertBanner
            variant={isSuccess ? 'success' : 'error'}
            message={statusMessage}
          />
        ) : null}

        <TextInput
          label="Registered Work Email"
          leftIcon="mail"
          placeholder="name@company.in"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (statusMessage) setStatusMessage(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          editable={!lockEmail}
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
        />
      </Stack>
    </Sheet>
  );
}
