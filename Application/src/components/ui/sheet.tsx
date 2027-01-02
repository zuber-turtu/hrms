import React, { type ReactNode } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { Icon } from '@/icons';

export interface SheetProps {
  isVisible?: boolean;
  visible?: boolean;
  title?: string;
  scrollable?: boolean;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function Sheet({
  isVisible,
  visible,
  title,
  scrollable = true,
  footer,
  onClose,
  children,
}: SheetProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const show = Boolean(isVisible ?? visible);

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const bottomSafePad = Math.max(insets.bottom, 12);

  return (
    <Modal
      visible={show}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={[styles.backdrop, { backgroundColor: tokens.colors.overlay }]}
          onPress={handleClose}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.colors.card,
              borderTopLeftRadius: tokens.radii.xl,
              borderTopRightRadius: tokens.radii.xl,
              paddingBottom: footer ? 0 : bottomSafePad,
            },
          ]}
        >
          {/* Drag Handle & Header */}
          <View style={styles.headerBlock}>
            <View
              style={[
                styles.handle,
                {
                  backgroundColor: tokens.colors.border,
                  borderRadius: tokens.radii.full,
                },
              ]}
            />
            {title ? (
              <View style={styles.titleRow}>
                <Text
                  numberOfLines={1}
                  style={[styles.titleText, { color: tokens.colors.text }]}
                >
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close sheet"
                  onPress={handleClose}
                  style={[styles.closeBtn, { backgroundColor: tokens.colors.surface }]}
                >
                  <Icon name="close" size={16} color={tokens.colors.textMuted} />
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* Scrollable Keyboard-Aware Body */}
          {scrollable ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={styles.bodyContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
              nestedScrollEnabled
              automaticallyAdjustKeyboardInsets
            >
              {children}
            </ScrollView>
          ) : (
            <View style={styles.bodyContent}>{children}</View>
          )}

          {/* Optional Sticky Footer (Pinned Cancel / Submit Actions) */}
          {footer ? (
            <View
              style={[
                styles.footerBar,
                {
                  backgroundColor: tokens.colors.card,
                  borderTopColor: tokens.colors.borderLight,
                  paddingBottom: bottomSafePad,
                },
              ]}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    minHeight: 180,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  headerBlock: {
    paddingTop: 12,
    paddingHorizontal: 20,
  },
  handle: {
    width: 40,
    height: 4,
    alignSelf: 'center',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleText: {
    fontSize: 18,
    fontWeight: '800',
    flex: 1,
    marginRight: 12,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  footerBar: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 20,
  },
});
