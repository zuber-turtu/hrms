import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSelector } from 'react-redux';
import { Screen, Stack, Card, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { TextInput, Skeleton, EmptyState, ErrorState, Badge, Chip } from '@/components/ui';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { selectIsAdmin } from '@/features/auth/store/selectors';
import { useGetAuditLogsPageQuery } from '../services/audit-api';
import { AuditLogCard } from '../components/audit-log-card';

const ENTITY_FILTERS = ['All', 'Attendance', 'Employee', 'Payslip', 'EmployeeDocument', 'Department'];
const AUDIT_PAGE_SIZE = 20;

export function AuditScreen() {
  const { tokens } = useTheme();
  const isAdmin = useSelector(selectIsAdmin);
  const [selectedEntity, setSelectedEntity] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [selectedEntity, debouncedSearch]);

  const queryParams = useMemo(
    () => ({
      page,
      limit: AUDIT_PAGE_SIZE,
      entity: selectedEntity === 'All' ? undefined : selectedEntity,
      q: debouncedSearch || undefined,
    }),
    [page, selectedEntity, debouncedSearch]
  );

  const {
    data: pageData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetAuditLogsPageQuery(queryParams, { skip: !isAdmin });

  const logs = pageData?.items ?? [];
  const totalCount = pageData?.totalCount ?? logs.length;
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

  if (!isAdmin) {
    return (
      <Screen hasHeader>
        <Stack gap="md">
          <EmptyState
            title="Restricted Governance Area"
            description="Security Audit Logs are strictly restricted to Admin and Super Admin accounts under corporate HRBAC policy."
          />
        </Stack>
      </Screen>
    );
  }

  return (
    <Screen
      scrollable
      hasHeader
      scrollViewRef={scrollViewRef}
      onScroll={(e) => {
        const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
        const offsetY = contentOffset.y;
        if (offsetY > 320 && !showScrollTop) {
          setShowScrollTop(true);
        } else if (offsetY <= 320 && showScrollTop) {
          setShowScrollTop(false);
        }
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
        {/* Executive Audit Banner */}
        <Card
          variant="elevated"
          padding="md"
          style={{ backgroundColor: tokens.colors.primaryDark, borderColor: tokens.colors.primaryDark }}
        >
          <Row justify="space-between" align="center">
            <Stack gap="xs" style={{ flex: 1 }}>
              <ThemedText
                variant="caption"
                style={{ color: tokens.colors.onDarkMuted, fontWeight: '700', letterSpacing: 0.8 }}
              >
                IMMUTABLE GOVERNANCE LOG
              </ThemedText>
              <ThemedText variant="header" style={{ color: tokens.colors.onDark, fontSize: 18 }}>
                {totalCount} Recorded Events
              </ThemedText>
            </Stack>
            <Badge label="Admin Only" variant="success" showDot />
          </Row>
        </Card>

        <TextInput
          placeholder="Search actor email, action, or value change..."
          value={searchQuery}
          onChangeText={setSearchQuery}
        />

        {/* Entity Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {ENTITY_FILTERS.map((entity) => (
            <Chip
              key={entity}
              label={entity === 'EmployeeDocument' ? 'Documents' : entity}
              selected={selectedEntity === entity}
              mutedWhenUnselected
              onPress={() => setSelectedEntity(entity)}
            />
          ))}
        </ScrollView>

        {isError ? (
          <ErrorState
            title="Could not load audit trail"
            message="Verify your admin session and server connectivity."
            onRetry={refetch}
          />
        ) : isLoading && logs.length === 0 ? (
          <Stack gap="sm">
            <Skeleton height={100} borderRadius={16} />
            <Skeleton height={100} borderRadius={16} />
            <Skeleton height={100} borderRadius={16} />
          </Stack>
        ) : logs.length === 0 ? (
          <EmptyState
            title="No Matching Audit Events"
            description={
              searchQuery
                ? `No events match "${searchQuery}". Try clearing your search filter.`
                : 'No administrative actions have been recorded for this category yet.'
            }
            actionTitle={searchQuery ? 'Clear Search' : undefined}
            onAction={searchQuery ? () => setSearchQuery('') : undefined}
          />
        ) : (
          <Stack gap="sm">
            {logs.map((log) => (
              <AuditLogCard key={log.id} log={log} />
            ))}
            {isFetching && logs.length > 0 && hasNext ? (
              <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                <ActivityIndicator size="small" color={tokens.colors.primary} />
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  Loading more events...
                </ThemedText>
              </Row>
            ) : hasNext || totalCount > AUDIT_PAGE_SIZE ? (
              <ThemedText
                variant="caption"
                style={{ textAlign: 'center', color: tokens.colors.textMuted, paddingVertical: 6 }}
              >
                {hasNext
                  ? `Showing ${logs.length} of ${totalCount} — Scroll for more`
                  : `Showing all ${totalCount} events`}
              </ThemedText>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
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
