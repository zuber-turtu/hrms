import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  Text,
  Platform,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { Icon, type IconName } from '@/icons';

export interface FloatingAlertProps {
  message: string | null;
  title?: string;
  variant?: 'error' | 'warning' | 'info' | 'success';
  icon?: IconName;
  duration?: number; // Auto-dismiss time in ms (default: 3500ms)
  topOffset?: number;
  onDismiss: () => void;
  style?: StyleProp<ViewStyle>;
}

export function FloatingAlert({
  message,
  title,
  variant = 'error',
  icon,
  duration = 3500,
  topOffset,
  onDismiss,
  style,
}: FloatingAlertProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  const translateY = useRef(new Animated.Value(-90)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.94)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const palette = {
    error: {
      bg: tokens.colors.errorLight,
      border: tokens.colors.errorBorder,
      text: tokens.colors.errorDark,
      iconColor: tokens.colors.error,
      defaultIcon: 'error' as IconName,
    },
    warning: {
      bg: tokens.colors.warningSurface,
      border: tokens.colors.warningBorder,
      text: tokens.colors.warningDark,
      iconColor: tokens.colors.warning,
      defaultIcon: 'warning' as IconName,
    },
    info: {
      bg: tokens.colors.infoLight,
      border: tokens.colors.infoBorder,
      text: tokens.colors.infoDark,
      iconColor: tokens.colors.info,
      defaultIcon: 'info' as IconName,
    },
    success: {
      bg: tokens.colors.successLight,
      border: tokens.colors.successBorder,
      text: tokens.colors.successDark,
      iconColor: tokens.colors.success,
      defaultIcon: 'check_circle' as IconName,
    },
  }[variant];

  const handleDismiss = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -90,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onDismiss();
    });
  };

  useEffect(() => {
    if (message) {
      // Clear any prior timer
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      // Smooth entrance animation
      translateY.setValue(-90);
      opacity.setValue(0);
      scale.setValue(0.94);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 7,
          tension: 60,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 7,
          tension: 60,
          useNativeDriver: true,
        }),
      ]).start();

      // Auto dismiss after duration
      if (duration > 0) {
        timerRef.current = setTimeout(() => {
          handleDismiss();
        }, duration);
      }
    } else {
      translateY.setValue(-90);
      opacity.setValue(0);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [message]);

  if (!message) {
    return null;
  }

  // Anchor top position (12px under header by default or custom offset)
  const topAnchor = topOffset !== undefined ? topOffset : 12;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.overlayContainer,
        {
          top: topAnchor,
          opacity,
          transform: [{ translateY }, { scale }],
        },
      ]}
    >
      <Pressable
        accessibilityRole="alert"
        onPress={handleDismiss}
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            opacity: pressed ? 0.88 : 1,
          },
          tokens.shadows.lg,
          style,
        ]}
      >
        {/* Left Icon Badge */}
        <View style={styles.iconCircle}>
          <Icon
            name={icon ?? palette.defaultIcon}
            size={18}
            color={palette.iconColor}
          />
        </View>

        {/* Center Content */}
        <View style={styles.textWrap}>
          {title ? (
            <Text
              style={[
                styles.title,
                {
                  color: palette.text,
                  fontFamily: tokens.typography.fonts.heading,
                },
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
          ) : null}
          <Text
            style={[
              styles.message,
              {
                color: palette.text,
                fontFamily: tokens.typography.fonts.sans,
              },
            ]}
            numberOfLines={2}
          >
            {message}
          </Text>
        </View>

        {/* Right Close Button */}
        <View style={styles.closeWrap}>
          <Icon name="close" size={16} color={palette.iconColor} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlayContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  message: {
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  closeWrap: {
    padding: 4,
    opacity: 0.7,
  },
});
