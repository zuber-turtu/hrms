import React, {
  type ReactNode,
  useState,
  useEffect,
  useRef,
  useCallback,
  createContext,
  useContext,
} from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  type ViewStyle,
  type StyleProp,
  type ScrollViewProps,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

export type ScrollIntoViewHandler = (target: any, additionalOffset?: number) => void;

export const ScrollIntoViewContext = createContext<ScrollIntoViewHandler | null>(null);

export function useScrollIntoView() {
  return useContext(ScrollIntoViewContext);
}

export interface ScreenProps {
  children: ReactNode;
  scrollable?: boolean;
  hasHeader?: boolean;
  keyboardAware?: boolean;
  refreshControl?: React.ReactElement<any>;
  style?: ViewStyle;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollViewRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  onScroll?: ScrollViewProps['onScroll'];
  scrollEventThrottle?: number;
  overlay?: ReactNode;
}

export function Screen({
  children,
  scrollable = false,
  hasHeader = false,
  keyboardAware = true,
  refreshControl,
  style,
  contentContainerStyle,
  scrollViewRef,
  onScroll,
  scrollEventThrottle,
  overlay,
}: ScreenProps) {
  const { tokens } = useTheme();
  const edges: Edge[] = hasHeader ? ['left', 'right', 'bottom'] : ['top', 'left', 'right'];

  const internalScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const activeScrollRef = scrollViewRef || internalScrollRef;

  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!keyboardAware) return;

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardAware]);

  const scrollToTarget: ScrollIntoViewHandler = useCallback(
    (target: any, additionalOffset = 120) => {
      if (!target || !activeScrollRef.current) return;

      // Small delay allows keyboard animations / frame calculations to settle
      setTimeout(() => {
        try {
          if (
            typeof activeScrollRef.current?.scrollResponderScrollNativeHandleToKeyboard ===
            'function'
          ) {
            activeScrollRef.current.scrollResponderScrollNativeHandleToKeyboard(
              target,
              additionalOffset,
              true
            );
          }
        } catch {
          // Graceful fallback if node is unmounted
        }
      }, 80);
    },
    [activeScrollRef]
  );

  const containerStyle = [
    styles.container,
    { backgroundColor: tokens.colors.background },
    style,
  ];

  const isIos = Platform.OS === 'ios';

  const body = scrollable ? (
    <ScrollView
      ref={activeScrollRef}
      style={styles.flex}
      contentContainerStyle={[
        styles.content,
        {
          padding: tokens.spacing.md,
          // Expand bottom padding when keyboard is open so fields at the bottom
          // can be comfortably scrolled well above the keyboard
          paddingBottom:
            keyboardHeight > 0
              ? isIos
                ? tokens.spacing.xl + 20
                : keyboardHeight + 80
              : tokens.spacing.xl,
        },
        contentContainerStyle,
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={isIos ? 'interactive' : 'on-drag'}
      refreshControl={refreshControl}
      onScroll={onScroll}
      scrollEventThrottle={scrollEventThrottle}
    >
      <ScrollIntoViewContext.Provider value={scrollToTarget}>
        {children}
      </ScrollIntoViewContext.Provider>
    </ScrollView>
  ) : (
    <View
      style={[
        styles.flex,
        {
          paddingHorizontal: tokens.spacing.md,
          paddingTop: tokens.spacing.md,
          paddingBottom: 0,
        },
        contentContainerStyle,
      ]}
    >
      <ScrollIntoViewContext.Provider value={scrollToTarget}>
        {children}
      </ScrollIntoViewContext.Provider>
    </View>
  );

  return (
    <SafeAreaView style={containerStyle} edges={edges}>
      {keyboardAware ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={isIos ? 'padding' : undefined}
          keyboardVerticalOffset={isIos ? (hasHeader ? 88 : 0) : 0}
        >
          {body}
          {overlay}
        </KeyboardAvoidingView>
      ) : (
        <View style={styles.flex}>
          {body}
          {overlay}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
});
