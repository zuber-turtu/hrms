import React from 'react';
import {
  Pressable,
  View,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { ThemedText } from '@/components/themed';
import { useTheme } from '@/theme';

export interface TruncatedReasonProps {
  reason?: string | null;
  maxChars?: number;
  numberOfLines?: number;
  onPressMore?: () => void;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  prefix?: string;
}

export function TruncatedReason({
  reason,
  maxChars = 68,
  numberOfLines = 2,
  onPressMore,
  style,
  containerStyle,
  prefix = '',
}: TruncatedReasonProps) {
  const { tokens } = useTheme();

  if (!reason || !reason.trim()) return null;

  const trimmed = reason.trim();
  const hasLineBreaks = trimmed.includes('\n');
  const isLong = trimmed.length > maxChars || hasLineBreaks;

  if (!isLong) {
    return (
      <View style={[styles.container, containerStyle]}>
        <ThemedText variant="caption" style={[styles.text, style]}>
          {prefix}{trimmed}
        </ThemedText>
      </View>
    );
  }

  // Slice at word boundary when truncating
  let shortText = trimmed.slice(0, maxChars);
  const lastSpace = shortText.lastIndexOf(' ');
  if (lastSpace > maxChars * 0.7) {
    shortText = shortText.slice(0, lastSpace);
  }
  // Replace newlines in snippet with a space
  shortText = shortText.replace(/\n+/g, ' ');

  return (
    <Pressable
      onPress={onPressMore}
      accessibilityRole="button"
      accessibilityLabel={`Reason: ${trimmed}. Tap to view full description.`}
      hitSlop={6}
      style={({ pressed }) => [
        styles.container,
        containerStyle,
        { opacity: pressed ? 0.75 : 1 },
      ]}
    >
      <ThemedText
        variant="caption"
        numberOfLines={numberOfLines}
        style={[styles.text, style]}
      >
        {prefix}{shortText}...{' '}
        <ThemedText
          variant="caption"
          style={[styles.moreLink, { color: tokens.colors.primaryDark }]}
        >
          (more)
        </ThemedText>
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 2,
  },
  text: {
    fontSize: 12,
    lineHeight: 17,
  },
  moreLink: {
    fontWeight: '700',
    fontSize: 12,
  },
});
