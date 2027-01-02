import React, { useState, useRef } from 'react';
import { StyleSheet, Pressable, type TextInput as RNTextInput } from 'react-native';
import { Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Button, TextInput, AlertBanner } from '@/components/ui';
import { useTheme } from '@/theme';

export interface LoginFormProps {
  onSubmit: (credentials: { email: string; password: string }) => void;
  onForgotPassword: (currentEmail: string) => void;
  isLoading: boolean;
  errorMessage?: string | null;
}

export function LoginForm({
  onSubmit,
  onForgotPassword,
  isLoading,
  errorMessage,
}: LoginFormProps) {
  const { tokens } = useTheme();
  const passwordRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ email: false, password: false });

  const trimmedEmail = email.trim();
  const emailError =
    touched.email && !trimmedEmail
      ? 'Please enter your work email.'
      : touched.email && !trimmedEmail.includes('@')
        ? 'Please enter a valid email address.'
        : undefined;

  const passwordError =
    touched.password && !password ? 'Please enter your password.' : undefined;

  const canSubmit = Boolean(trimmedEmail && trimmedEmail.includes('@') && password);

  const handleSubmit = () => {
    setTouched({ email: true, password: true });
    if (!canSubmit) return;
    onSubmit({ email: trimmedEmail.toLowerCase(), password });
  };

  return (
    <Stack gap="md">
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

      <TextInput
        label="Work Email"
        leftIcon="mail"
        placeholder="name@company.in"
        value={email}
        onChangeText={setEmail}
        onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
        error={emailError}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
      />

      <TextInput
        ref={passwordRef}
        label="Password"
        rightLabel={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Forgot password"
            onPress={() => onForgotPassword(trimmedEmail)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={({ pressed }) => [{ opacity: pressed ? 0.65 : 1 }]}
          >
            <ThemedText
              variant="caption"
              style={[
                styles.forgotText,
                {
                  color: tokens.colors.primary,
                  fontFamily: tokens.typography.fonts.heading,
                },
              ]}
            >
              Forgot password?
            </ThemedText>
          </Pressable>
        }
        leftIcon="lock"
        placeholder="Enter your password"
        value={password}
        onChangeText={setPassword}
        onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
        error={passwordError}
        secureTextEntry
        returnKeyType="done"
        onSubmitEditing={handleSubmit}
      />

      <Button
        title="Sign In"
        icon="login"
        onPress={handleSubmit}
        isLoading={isLoading}
        disabled={!canSubmit}
        size="md"
        style={{ marginTop: 2 }}
      />
    </Stack>
  );
}

const styles = StyleSheet.create({
  forgotText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
