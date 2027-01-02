import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, Stack, Card, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import {
  useGetNotificationsPageQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from '../services/notifications-api';
import type { AppNotification } from '../types';

const PAGE_SIZE = 20;

function formatNotifTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function NotificationsScreen() {
  const router = useRouter();
  const { tokens } = useTheme();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    setPage(1);
  }, [unreadOnly]);

  const queryParams = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      unread_only: unreadOnly,
    }),
    [page, unreadOnly]
  );

  const {
    data: pageData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetNotificationsPageQuery(queryParams, {
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
  });

  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, { isLoading: isMarkingAll }] = useMarkAllNotificationsReadMutation();

  const items = pageData?.items ?? [];
  const totalCount = pageData?.totalCount ?? items.length;
  const unreadCount = pageData?.unreadCount ?? 0;
  const hasNext = pageData?.hasNext ?? false;

  const onRefresh = async () => {
    setRefreshing(true);
    if (page !== 1) {
      setPage(1);
    } else {
      await refetch();
    }
    setRefreshing(false);
  };

  const handleOpenNotification = async (item: AppNotification) => {
    if (!item.is_read) {
      try {
        await markRead(item.id).unwrap();
      } catch {
        // Navigate even if mark-read fails silently
      }
    }
    if (item.mobile_route) {
      router.push(item.mobile_route as any);
    }
  };

  return (
    <Screen
      scrollable
      hasHeader
      scrollViewRef={scrollViewRef}
      onScroll={(e) => {
        const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
        const offsetY = contentOffset.y;
        if (offsetY > 320 && !showScrollTop) setShowScrollTop(true);
        else if (offsetY <= 320 && showScrollTop) setShowScrollTop(false);

        if (
          offsetY + layoutMeasurement.height >= contentSize.height - 140 &&
          hasNext &&
          !isFetching &&
          !isLoading
        ) {
          setPage((p) => p + 1);
        }
      }}
      scrollEventThrottle={100}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      overlay={
        showScrollTop ? (
          <Pressable
            onPress={() => scrollViewRef.current?.scrollTo({ y: 0, animated: true })}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top"
            style={({ pressed }) => [
              styles.scrollTopBtn,
              {
                backgroundColor: tokens.colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon
              name="arrow_back"
              size={20}
              color="#FFFFFF"
              style={{ transform: [{ rotate: '90deg' }] }}
            />
          </Pressable>
        ) : null
      }
    >
      <Stack gap="md">
        <Row justify="space-between" align="center" gap="sm" style={{ flexWrap: 'wrap' }}>
          <Row gap="xs" align="center">
            <Chip
              label="All"
              selected={!unreadOnly}
              mutedWhenUnselected
              onPress={() => setUnreadOnly(false)}
            />
            <Chip
              label={`Unread (${unreadCount})`}
              selected={unreadOnly}
              mutedWhenUnselected
              onPress={() => setUnreadOnly(true)}
            />
          </Row>

          {unreadCount > 0 ? (
            <Button
              title="Mark All Read"
              size="sm"
              variant="outline"
              isLoading={isMarkingAll}
              onPress={() => markAllRead()}
            />
          ) : null}
        </Row>

        {isError ? (
          <ErrorState
            title="Could not load notifications"
            message="Check your network connection and pull to refresh."
            onRetry={refetch}
          />
        ) : isLoading && items.length === 0 ? (
          <Stack gap="sm">
            <Skeleton height={88} borderRadius={16} />
            <Skeleton height={88} borderRadius={16} />
            <Skeleton height={88} borderRadius={16} />
          </Stack>
        ) : items.length === 0 ? (
          <EmptyState
            title={unreadOnly ? 'No Unread Notifications' : 'No Notifications Yet'}
            description={
              unreadOnly
                ? 'You have read all your notifications.'
                : 'Updates for leaves, attendance, payslips, and documents will appear here.'
            }
          />
        ) : (
          <Stack gap="sm">
            {items.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => handleOpenNotification(item)}
                style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
              >
                <Card
                  variant="elevated"
                  padding="md"
                  style={
                    !item.is_read
                      ? {
                          borderColor: tokens.colors.primaryBorder,
                          backgroundColor: tokens.colors.surfaceSubtle,
                        }
                      : undefined
                  }
                >
                  <Row align="flex-start" gap="sm">
                    <View
                      style={[
                        styles.dot,
                        {
                          backgroundColor: !item.is_read
                            ? tokens.colors.primary
                            : tokens.colors.border,
                        },
                      ]}
                    />
                    <Stack gap="xs" style={{ flex: 1 }}>
                      <Row justify="space-between" align="center" gap="xs">
                        <ThemedText
                          variant="body"
                          style={{ fontWeight: '700', flex: 1 }}
                          numberOfLines={1}
                        >
                          {item.title}
                        </ThemedText>
                        <Badge label={item.category} variant="default" />
                      </Row>
                      <ThemedText variant="muted" style={{ fontSize: 13 }}>
                        {item.message}
                      </ThemedText>
                      <ThemedText
                        variant="caption"
                        style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                      >
                        {formatNotifTime(item.created_at)}
                      </ThemedText>
                    </Stack>
                  </Row>
                </Card>
              </Pressable>
            ))}

            {isFetching && items.length > 0 && hasNext ? (
              <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                <ActivityIndicator size="small" color={tokens.colors.primary} />
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  Loading more notifications...
                </ThemedText>
              </Row>
            ) : hasNext || totalCount > PAGE_SIZE ? (
              <ThemedText
                variant="caption"
                style={{ textAlign: 'center', color: tokens.colors.textMuted, paddingVertical: 6 }}
              >
                {hasNext
                  ? `Showing ${items.length} of ${totalCount} — Scroll for more`
                  : `Showing all ${totalCount} notifications`}
              </ThemedText>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginTop: 6,
  },
  scrollTopBtn: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
});
