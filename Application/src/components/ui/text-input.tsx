import React, { useState, forwardRef, useRef, useImperativeHandle } from 'react';
import {
  TextInput as RNTextInput,
  View,
  Text,
  Pressable,
  StyleSheet,
  type TextInputProps as RNTextInputProps,
} from 'react-native';
import { useTheme } from '@/theme';
import { Icon, type IconName } from '@/icons';
import { useScrollIntoView } from '@/components/layout';

export interface TextInputProps extends RNTextInputProps {
  label?: string;
  rightLabel?: React.ReactNode;
  helperText?: string;
  error?: string;
  leftIcon?: IconName;
  prefix?: string | React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
}

export const TextInput = forwardRef<React.ComponentRef<typeof RNTextInput>, TextInputProps>(function TextInput(
  {
    label,
    rightLabel,
    helperText,
    error,
    leftIcon,
    prefix,
    clearable,
    onClear,
    secureTextEntry,
    style,
    onFocus,
    onBlur,
    ...props
  },
  ref
) {
  const { tokens } = useTheme();
  const [isFocused, setIsFocused] = useState(false);
  const [isHidden, setIsHidden] = useState(Boolean(secureTextEntry));
  const scrollIntoView = useScrollIntoView();
  const innerRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);

  useImperativeHandle(ref, () => innerRef.current as React.ComponentRef<typeof RNTextInput>);

  const handleWrapperPress = () => {
    innerRef.current?.focus();
  };

  const labelColor = isFocused
    ? tokens.colors.primary
    : tokens.colors.text;

  const borderColor = error
    ? tokens.colors.error
    : isFocused
      ? tokens.colors.primary
      : tokens.colors.border;

  return (
    <View style={styles.container}>
      {label || rightLabel ? (
        <View style={styles.labelRow}>
          {label ? (
            <Text
              style={[
                styles.label,
                {
                  fontFamily: tokens.typography.fonts.heading,
                  color: labelColor,
                  fontSize: tokens.typography.fontSizes.sm,
                  fontWeight: tokens.typography.fontWeights.semibold,
                },
              ]}
            >
              {label}
            </Text>
          ) : (
            <View />
          )}
          {rightLabel}
        </View>
      ) : null}

      <Pressable
        onPress={handleWrapperPress}
        style={[
          styles.inputWrapper,
          {
            backgroundColor: isFocused ? tokens.colors.card : tokens.colors.surfaceSubtle,
            borderColor,
            borderWidth: isFocused || error ? 1.5 : 1,
            borderRadius: tokens.radii.md,
          },
        ]}
      >
        {leftIcon ? (
          <View style={styles.leftIconWrapper} pointerEvents="none">
            <Icon
              name={leftIcon}
              size={18}
              color={isFocused ? tokens.colors.primary : tokens.colors.textMuted}
            />
          </View>
        ) : null}

        {prefix ? (
          <View style={styles.prefixWrapper} pointerEvents="none">
            {typeof prefix === 'string' ? (
              <Text
                style={[
                  styles.prefixText,
                  {
                    color: isFocused ? tokens.colors.primary : tokens.colors.text,
                    fontFamily: tokens.typography.fonts.heading,
                  },
                ]}
              >
                {prefix}
              </Text>
            ) : (
              prefix
            )}
            <View
              style={[
                styles.prefixDivider,
                { backgroundColor: tokens.colors.border },
              ]}
            />
          </View>
        ) : null}

        <RNTextInput
          ref={innerRef}
          style={[
            styles.input,
            {
              color: tokens.colors.text,
              fontSize: tokens.typography.fontSizes.base,
            },
            style,
          ]}
          placeholderTextColor={tokens.colors.textMuted}
          secureTextEntry={secureTextEntry ? isHidden : false}
          onFocus={(e) => {
            setIsFocused(true);
            scrollIntoView?.(e.target);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            onBlur?.(e);
          }}
          {...props}
        />

        {clearable && Boolean(props.value) && !secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear text"
            onPress={() => {
              onClear?.();
              props.onChangeText?.('');
              innerRef.current?.focus();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.toggleBtn}
          >
            <Icon
              name="close"
              size={18}
              color={tokens.colors.textMuted}
            />
          </Pressable>
        ) : null}

        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isHidden ? 'Show password' : 'Hide password'}
            onPress={() => setIsHidden((prev) => !prev)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.toggleBtn}
          >
            <Icon
              name={isHidden ? 'visibility' : 'visibility_off'}
              size={18}
              color={isFocused ? tokens.colors.primary : tokens.colors.textMuted}
            />
          </Pressable>
        ) : null}
      </Pressable>

      {error ? (
        <Text
          style={[
            styles.feedbackText,
            {
              color: tokens.colors.error,
              fontSize: tokens.typography.fontSizes.xs,
            },
          ]}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text
          style={[
            styles.feedbackText,
            {
              color: tokens.colors.textMuted,
              fontSize: tokens.typography.fontSizes.xs,
            },
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 3,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  label: {
    letterSpacing: 0.15,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
  },
  leftIconWrapper: {
    marginRight: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefixWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  prefixText: {
    fontSize: 14,
    fontWeight: '600',
    paddingRight: 8,
  },
  prefixDivider: {
    width: 1,
    height: 18,
    marginRight: 2,
  },
  input: {
    flex: 1,
    paddingVertical: 10,
  },
  toggleBtn: {
    paddingLeft: 8,
    paddingRight: 2,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackText: {
    marginTop: 1,
  },
});
