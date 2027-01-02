import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Platform,
  type AlertButton as RNAlertButton,
} from 'react-native';
import { useTheme } from '@/theme';
import { Icon, type IconName } from '@/icons';

export type DialogType = 'success' | 'error' | 'warning' | 'info' | 'confirm';

export interface DialogButton {
  text?: string;
  title?: string; // alias for text
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  isLoading?: boolean;
}

export interface DialogOptions {
  title: string;
  message?: string;
  type?: DialogType;
  icon?: IconName;
  buttons?: DialogButton[];
  dismissible?: boolean;
  onDismiss?: () => void;
  children?: ReactNode;
}

interface DialogContextValue {
  showDialog: (options: DialogOptions) => void;
  hideDialog: () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

// Global imperative reference so showAppAlert can be used anywhere in the codebase
let globalDialogHandler: ((options: DialogOptions) => void) | null = null;
let globalHideHandler: (() => void) | null = null;

/**
 * Show a branded application dialog from anywhere (inside or outside React components).
 * Works as a superior, styled drop-in replacement for React Native's Alert.alert().
 */
export function showAppAlert(
  title: string,
  message?: string,
  buttons?: (DialogButton | RNAlertButton)[],
  options?: Partial<DialogOptions>
) {
  if (globalDialogHandler) {
    // Intelligently infer type if not explicitly supplied
    let inferredType: DialogType = options?.type || 'info';
    if (!options?.type) {
      const lower = `${title} ${message || ''}`.toLowerCase();
      if (
        lower.includes('success') ||
        lower.includes('onboarded') ||
        lower.includes('created') ||
        lower.includes('approved') ||
        lower.includes('updated') ||
        lower.includes('saved') ||
        lower.includes('completed') ||
        lower.includes('regularized') ||
        lower.includes('generated')
      ) {
        inferredType = 'success';
      } else if (
        lower.includes('failed') ||
        lower.includes('error') ||
        lower.includes('blocked') ||
        lower.includes('missing') ||
        lower.includes('invalid') ||
        lower.includes('short') ||
        lower.includes('weak') ||
        lower.includes('required')
      ) {
        inferredType = 'error';
      } else if (
        lower.includes('delete') ||
        lower.includes('reject') ||
        lower.includes('remove') ||
        lower.includes('warning') ||
        lower.includes('confirm')
      ) {
        inferredType = 'warning';
      }
    }

    globalDialogHandler({
      title,
      message,
      type: inferredType,
      buttons: buttons as DialogButton[],
      ...options,
    });
  } else {
    // Graceful fallback if provider is not mounted
    console.warn('[AppDialog] DialogProvider is not mounted yet. Alert:', title);
  }
}

/**
 * Dismiss any currently open application dialog.
 */
export function hideAppAlert() {
  globalHideHandler?.();
}

/**
 * Hook to access dialog operations inside React components.
 */
export function useDialog(): DialogContextValue {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('useDialog must be used within a <DialogProvider>');
  }
  return context;
}

export interface DialogProviderProps {
  children: ReactNode;
}

export function DialogProvider({ children }: DialogProviderProps) {
  const { tokens } = useTheme();
  const [currentDialog, setCurrentDialog] = useState<DialogOptions | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  const showDialog = useCallback(
    (options: DialogOptions) => {
      setCurrentDialog(options);
      setIsOpen(true);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 65,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [fadeAnim, scaleAnim]
  );

  const hideDialog = useCallback(() => {
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 140,
      useNativeDriver: true,
    }).start(() => {
      setIsOpen(false);
      currentDialog?.onDismiss?.();
      setCurrentDialog(null);
      scaleAnim.setValue(0.9);
    });
  }, [fadeAnim, scaleAnim, currentDialog]);

  // Register global handlers
  globalDialogHandler = showDialog;
  globalHideHandler = hideDialog;

  // Type styling configurations
  const getTypeConfig = (type: DialogType = 'info') => {
    switch (type) {
      case 'success':
        return {
          icon: 'check_circle' as IconName,
          iconColor: tokens.colors.success,
          badgeBg: tokens.colors.successLight,
          badgeBorder: tokens.colors.successBorder,
        };
      case 'error':
        return {
          icon: 'error' as IconName,
          iconColor: tokens.colors.error,
          badgeBg: tokens.colors.errorLight,
          badgeBorder: tokens.colors.errorBorder,
        };
      case 'warning':
        return {
          icon: 'warning' as IconName,
          iconColor: tokens.colors.warning,
          badgeBg: tokens.colors.warningLight,
          badgeBorder: tokens.colors.warningBorder,
        };
      case 'confirm':
        return {
          icon: 'shield' as IconName,
          iconColor: tokens.colors.primary,
          badgeBg: tokens.colors.primaryLight,
          badgeBorder: tokens.colors.primaryBorder,
        };
      case 'info':
      default:
        return {
          icon: 'info' as IconName,
          iconColor: tokens.colors.info,
          badgeBg: tokens.colors.infoLight,
          badgeBorder: tokens.colors.infoBorder,
        };
    }
  };

  const typeConfig = getTypeConfig(currentDialog?.type);
  const activeIcon = currentDialog?.icon || typeConfig.icon;

  // Prepare buttons
  const buttons: DialogButton[] =
    currentDialog?.buttons && currentDialog.buttons.length > 0
      ? currentDialog.buttons
      : [{ title: 'OK', style: 'default' }];

  const isMultiButtonList = buttons.length > 2;

  return (
    <DialogContext.Provider value={{ showDialog, hideDialog }}>
      {children}

      <Modal
        visible={isOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => {
          if (currentDialog?.dismissible !== false) {
            hideDialog();
          }
        }}
      >
        <Animated.View style={[styles.backdrop, { opacity: fadeAnim }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (currentDialog?.dismissible !== false) {
                hideDialog();
              }
            }}
          />

          <Animated.View
            style={[
              styles.dialogCard,
              {
                backgroundColor: tokens.colors.card,
                borderColor: tokens.colors.borderLight,
                opacity: fadeAnim,
                transform: [{ scale: scaleAnim }],
              },
              tokens.shadows.lg,
            ]}
          >
            {/* Centered Top Icon Badge */}
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: typeConfig.badgeBg,
                  borderColor: typeConfig.badgeBorder,
                },
              ]}
            >
              <Icon name={activeIcon} size={28} color={typeConfig.iconColor} />
            </View>

            {/* Title & Body */}
            <View style={styles.contentSection}>
              <Text
                style={[
                  styles.title,
                  {
                    color: tokens.colors.text,
                    fontFamily: tokens.typography.fonts.heading,
                  },
                ]}
              >
                {currentDialog?.title}
              </Text>

              {currentDialog?.message ? (
                <Text
                  style={[
                    styles.message,
                    {
                      color: tokens.colors.textMuted,
                      fontFamily: tokens.typography.fonts.sans,
                    },
                  ]}
                >
                  {currentDialog.message}
                </Text>
              ) : null}

              {currentDialog?.children ? (
                <View style={styles.customChildren}>{currentDialog.children}</View>
              ) : null}
            </View>

            {/* Action Buttons Section */}
            {isMultiButtonList ? (
              // 3+ buttons: stacked list layout
              <View style={styles.stackedButtons}>
                {buttons.map((btn, index) => {
                  const label = btn.title || btn.text || 'Action';
                  const isCancel = btn.style === 'cancel';
                  const isDestructive = btn.style === 'destructive';

                  return (
                    <Pressable
                      key={index}
                      onPress={() => {
                        hideDialog();
                        btn.onPress?.();
                      }}
                      style={({ pressed }) => [
                        styles.stackedButton,
                        {
                          backgroundColor: isCancel
                            ? tokens.colors.surfaceSubtle
                            : isDestructive
                            ? tokens.colors.errorLight
                            : tokens.colors.primaryLight,
                          borderColor: isCancel
                            ? tokens.colors.border
                            : isDestructive
                            ? tokens.colors.errorBorder
                            : tokens.colors.primaryBorder,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.buttonText,
                          {
                            color: isCancel
                              ? tokens.colors.text
                              : isDestructive
                              ? tokens.colors.error
                              : tokens.colors.primaryDark,
                            fontWeight: isCancel ? '600' : '700',
                          },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : buttons.length === 2 ? (
              // 2 buttons: side-by-side balanced row
              <View style={styles.buttonRow}>
                {buttons.map((btn, index) => {
                  const label = btn.title || btn.text || 'Action';
                  const isCancel = btn.style === 'cancel' || btn.variant === 'outline';
                  const isDestructive = btn.style === 'destructive' || btn.variant === 'danger';

                  const btnBg = isCancel
                    ? tokens.colors.surfaceSubtle
                    : isDestructive
                    ? tokens.colors.error
                    : tokens.colors.primary;

                  const btnText = isCancel
                    ? tokens.colors.text
                    : '#FFFFFF';

                  const btnBorder = isCancel
                    ? tokens.colors.border
                    : isDestructive
                    ? tokens.colors.errorDark
                    : tokens.colors.primaryMid;

                  return (
                    <Pressable
                      key={index}
                      onPress={() => {
                        hideDialog();
                        btn.onPress?.();
                      }}
                      style={({ pressed }) => [
                        styles.dualButton,
                        {
                          backgroundColor: btnBg,
                          borderColor: btnBorder,
                          opacity: pressed ? 0.8 : 1,
                          flex: isCancel ? 1 : 1.25,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.buttonText,
                          {
                            color: btnText,
                            fontWeight: '700',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              // Single full-width primary button
              <Pressable
                onPress={() => {
                  hideDialog();
                  buttons[0]?.onPress?.();
                }}
                style={({ pressed }) => [
                  styles.singleButton,
                  {
                    backgroundColor: tokens.colors.primary,
                    borderColor: tokens.colors.primaryMid,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text style={[styles.buttonText, { color: '#FFFFFF', fontWeight: '700' }]}>
                  {buttons[0]?.title || buttons[0]?.text || 'OK'}
                </Text>
              </Pressable>
            )}
          </Animated.View>
        </Animated.View>
      </Modal>
    </DialogContext.Provider>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 24, 24, 0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  contentSection: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  customChildren: {
    width: '100%',
    marginTop: 12,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  dualButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  singleButton: {
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  stackedButtons: {
    width: '100%',
    gap: 8,
  },
  stackedButton: {
    width: '100%',
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  buttonText: {
    fontSize: 14,
    textAlign: 'center',
    letterSpacing: 0.1,
  },
});
