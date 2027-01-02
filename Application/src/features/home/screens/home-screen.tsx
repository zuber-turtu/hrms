import React, { useState } from 'react';
import { RefreshControl, Pressable, StyleSheet, View } from 'react-native';
import { useSelector } from 'react-redux';
import { useRouter } from 'expo-router';
import { Screen, Stack, Card, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button } from '@/components/ui';
import { Icon, type IconName } from '@/icons';
import { ROUTES } from '@/constants';
import { useTheme } from '@/theme';
import {
  selectAuthUser,
  selectIsManagerOrAdmin,
  selectIsHrOrAdmin,
  selectIsAdmin,
  selectIsSuperAdmin,
} from '@/features/auth/store/selectors';
import { useGetTeamPendingLeavesQuery } from '@/features/leaves/services/leaves-api';
import { useAttendance } from '@/features/attendance/hooks/use-attendance';
import {
  useGetCompanyProfileQuery,
  useGetEmployeesQuery,
} from '@/features/company/services/company-api';
import { useGetComplianceSummaryQuery } from '@/features/documents/services/documents-api';
import { useGetPayrollSummaryQuery } from '@/features/payroll/services/payroll-api';
import { useGetEmployeeProfileQuery } from '@/features/profile/services/profile-api';
import { useGetUnreadNotificationCountQuery } from '@/features/notifications/services/notifications-api';
import { WelcomeBanner } from '../components/welcome-banner';

export function HomeScreen() {
  const router = useRouter();
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const isAdmin = useSelector(selectIsAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);

  const { isCheckedIn, liveTimeStr, handleRefresh: refreshAttendance } = useAttendance(undefined, {
    skipLogs: true,
    skipStatus: isSuperAdmin,
  });
  const { data: company, refetch: refetchCompany } = useGetCompanyProfileQuery();
  const { data: unreadData, refetch: refetchUnread } = useGetUnreadNotificationCountQuery(
    undefined,
    { refetchOnFocus: true }
  );
  const unreadCount = unreadData?.unread_count ?? 0;
  const { data: rawPendingLeaves = [], refetch: refetchLeaves } =
    useGetTeamPendingLeavesQuery(undefined, { skip: !isManager });
  const pendingLeaves = rawPendingLeaves.filter(
    (app) => !authUser?.id || (app.employee_id ?? app.employeeId) !== authUser.id
  );
  const { data: employees = [], refetch: refetchEmployees } = useGetEmployeesQuery(undefined, {
    skip: !isHrOrAdmin,
  });
  const { data: complianceSummary, refetch: refetchCompliance } = useGetComplianceSummaryQuery(
    undefined,
    { skip: !isHrOrAdmin }
  );
  const { data: payrollSummary, refetch: refetchPayroll } = useGetPayrollSummaryQuery(undefined, {
    skip: !isHrOrAdmin,
  });
  const { data: myProfile, refetch: refetchProfile } = useGetEmployeeProfileQuery(undefined, {
    skip: isAdmin,
  });

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      refetchCompany(),
      refetchUnread(),
      !isSuperAdmin ? refreshAttendance() : Promise.resolve(),
      isManager ? refetchLeaves() : Promise.resolve(),
      isHrOrAdmin ? refetchEmployees() : Promise.resolve(),
      isHrOrAdmin ? refetchCompliance() : Promise.resolve(),
      isHrOrAdmin ? refetchPayroll() : Promise.resolve(),
      !isAdmin ? refetchProfile() : Promise.resolve(),
    ]);
    setRefreshing(false);
  };

  const lunchStart = company?.lunch_start_time || '13:00';
  const lunchEnd = company?.lunch_end_time || '14:00';
  const lunchHours = company?.lunch_break_hours ?? 1.0;

  const quickActions: { title: string; subtitle: string; icon: IconName; route: string }[] = [
    {
      title: isSuperAdmin ? 'Attendance Ledger' : 'Shift & Punch',
      subtitle: isSuperAdmin ? 'Workforce logs & overrides' : 'Clock in or out',
      icon: 'schedule',
      route: ROUTES.APP.ATTENDANCE,
    },
    {
      title: isManager ? 'Leaves & Approvals' : 'Leaves & WFH',
      subtitle: isManager ? 'Balances & team review' : 'Apply time off',
      icon: 'event_note',
      route: ROUTES.APP.LEAVES,
    },
    {
      title: isHrOrAdmin ? 'Payroll & Runs' : 'Payroll & Slips',
      subtitle: isHrOrAdmin ? 'Generate & finalize' : 'Breakdown & PDFs',
      icon: 'payments',
      route: ROUTES.APP.PAYROLL,
    },
    {
      title: isHrOrAdmin ? 'KYC Compliance' : 'My Documents',
      subtitle: isHrOrAdmin ? 'Audit & verify KYC' : 'Identity checklist',
      icon: 'description',
      route: ROUTES.APP.DOCUMENTS,
    },
    {
      title: isHrOrAdmin ? 'Staff & Org' : isManager ? 'Team & Policies' : 'Company Info',
      subtitle: isHrOrAdmin
        ? 'Directory & onboarding'
        : isManager
          ? 'Team roster & policies'
          : 'Policies & holidays',
      icon: 'apartment',
      route: ROUTES.APP.COMPANY,
    },
    ...(isAdmin
      ? [
          {
            title: 'Audit Logs',
            subtitle: 'Security event trail',
            icon: 'shield' as IconName,
            route: ROUTES.APP.AUDIT,
          },
        ]
      : []),
  ];

  return (
    <Screen
      scrollable
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Stack gap="md">
        <Stack gap="sm">
          {/* Top Header Bar with Notification Bell */}
          <Row justify="space-between" align="center">
            <ThemedText variant="title" style={{ fontSize: 22, fontWeight: '800', color: tokens.colors.text }}>
              Dashboard
            </ThemedText>
            <Pressable
              onPress={() => router.push(ROUTES.APP.NOTIFICATIONS as any)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              style={({ pressed }) => ({
                width: 40,
                height: 40,
                borderRadius: 12,
                backgroundColor: tokens.colors.card,
                borderWidth: 1,
                borderColor: tokens.colors.border,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Icon name="notifications" size={20} color={tokens.colors.text} />
              {unreadCount > 0 ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -4,
                    minWidth: 18,
                    height: 18,
                    borderRadius: 9,
                    paddingHorizontal: 4,
                    backgroundColor: tokens.colors.error,
                    borderWidth: 2,
                    borderColor: tokens.colors.background,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ThemedText style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', lineHeight: 12 }}>
                    {unreadCount > 99 ? '99+' : String(unreadCount)}
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>
          </Row>

          <WelcomeBanner
            userName={authUser?.name}
            role={authUser?.role}
            onPressProfile={() => router.push(ROUTES.APP.PROFILE as any)}
          />
        </Stack>

        {/* Reporting Manager & Assigned HR Card (Visible to Employees, Interns, Managers, HR) */}
        {!isAdmin && myProfile && (myProfile.reporting_manager_name || myProfile.assigned_hr_name) ? (
          <Card variant="outlined" padding="md">
            <Row justify="space-between" align="center" gap="md">
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText variant="caption" style={{ fontSize: 10, fontWeight: '700', color: tokens.colors.textMuted }}>
                  REPORTING MANAGER
                </ThemedText>
                <ThemedText variant="body" style={{ fontSize: 13, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                  {myProfile.reporting_manager_name || 'Department Manager'}
                </ThemedText>
              </View>
              <View style={{ width: 1, height: 28, backgroundColor: tokens.colors.borderLight }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText variant="caption" style={{ fontSize: 10, fontWeight: '700', color: tokens.colors.textMuted }}>
                  ASSIGNED HR
                </ThemedText>
                <ThemedText variant="body" style={{ fontSize: 13, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                  {myProfile.assigned_hr_name || 'HR Administration'}
                </ThemedText>
              </View>
            </Row>
          </Card>
        ) : null}

        {/* Live Attendance Shift Card (Hidden for Super Admin who is exempt) */}
        {!isSuperAdmin ? (
          <Pressable
            onPress={() => router.push(ROUTES.APP.ATTENDANCE as any)}
            style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
          >
            <Card
              variant="elevated"
              padding="md"
              style={[
                styles.shiftCard,
                {
                  borderColor: isCheckedIn ? tokens.colors.success : tokens.colors.border,
                },
              ]}
            >
              <Stack gap="sm">
                <Row justify="space-between" align="center">
                  <Row gap="sm" align="center">
                    <View
                      style={[
                        styles.shiftIndicator,
                        {
                          backgroundColor: isCheckedIn
                            ? tokens.colors.successLight
                            : tokens.colors.surface,
                        },
                      ]}
                    >
                      <Icon
                        name="schedule"
                        size={20}
                        color={isCheckedIn ? tokens.colors.successDark : tokens.colors.textMuted}
                      />
                    </View>
                    <Stack gap="none">
                      <ThemedText variant="caption" style={styles.shiftLabel}>
                        {isCheckedIn ? 'ACTIVE SHIFT TIMER' : "TODAY'S SHIFT"}
                      </ThemedText>
                      <ThemedText
                        variant="header"
                        style={[
                          styles.shiftTime,
                          {
                            color: isCheckedIn ? tokens.colors.successDark : tokens.colors.text,
                          },
                        ]}
                      >
                        {isCheckedIn ? liveTimeStr : 'Checked Out'}
                      </ThemedText>
                    </Stack>
                  </Row>
                  <Badge
                    label={isCheckedIn ? 'On Duty' : 'Clock In'}
                    variant={isCheckedIn ? 'success' : 'default'}
                    showDot={isCheckedIn}
                  />
                </Row>

                <Row
                  align="center"
                  gap="xs"
                  style={[
                    styles.lunchStrip,
                    {
                      backgroundColor: tokens.colors.warningSurface,
                      borderColor: tokens.colors.warningBorder,
                    },
                  ]}
                >
                  <Icon name="coffee" size={14} color={tokens.colors.warningDark} />
                  <ThemedText variant="caption" style={{ color: tokens.colors.warningDark, fontWeight: '600' }}>
                    Lunch Break: {lunchStart} – {lunchEnd} ({lunchHours}h)
                  </ThemedText>
                </Row>
              </Stack>
            </Card>
          </Pressable>
        ) : null}

        {/* HR / Admin Live Executive KPI Grid (Matches dashboard/dashboard.html) */}
        {isHrOrAdmin ? (
          <Stack gap="sm">
            <Row justify="space-between" align="center">
              <ThemedText variant="header" style={{ fontSize: 17 }}>
                Organization Snapshot
              </ThemedText>
              <Button
                title="Add Staff"
                icon="person_add"
                variant="primary"
                size="sm"
                onPress={() => router.push(ROUTES.APP.ADD_EMPLOYEE)}
              />
            </Row>

            <View style={styles.grid}>
              <Card variant="elevated" padding="md" style={styles.kpiCard}>
                <Row justify="space-between" align="center">
                  <Stack gap="none">
                    <ThemedText variant="caption" style={styles.kpiLabel}>ACTIVE STAFF</ThemedText>
                    <ThemedText variant="header" style={styles.kpiValue}>
                      {employees.length}
                    </ThemedText>
                  </Stack>
                  <View style={[styles.kpiIcon, { backgroundColor: tokens.colors.primaryLight }]}>
                    <Icon name="group" size={20} color={tokens.colors.primary} />
                  </View>
                </Row>
              </Card>

              <Card variant="elevated" padding="md" style={styles.kpiCard}>
                <Row justify="space-between" align="center">
                  <Stack gap="none">
                    <ThemedText variant="caption" style={styles.kpiLabel}>PENDING LEAVES</ThemedText>
                    <ThemedText
                      variant="header"
                      style={[
                        styles.kpiValue,
                        pendingLeaves.length > 0 ? { color: tokens.colors.warningDark } : undefined,
                      ]}
                    >
                      {pendingLeaves.length}
                    </ThemedText>
                  </Stack>
                  <View style={[styles.kpiIcon, { backgroundColor: tokens.colors.warningLight }]}>
                    <Icon name="event_note" size={20} color={tokens.colors.warningDark} />
                  </View>
                </Row>
              </Card>

              <Card variant="elevated" padding="md" style={styles.kpiCard}>
                <Row justify="space-between" align="center">
                  <Stack gap="none">
                    <ThemedText variant="caption" style={styles.kpiLabel}>PENDING KYC</ThemedText>
                    <ThemedText
                      variant="header"
                      style={[
                        styles.kpiValue,
                        (complianceSummary?.pending_verifications ?? 0) > 0
                          ? { color: tokens.colors.warningDark }
                          : undefined,
                      ]}
                    >
                      {complianceSummary?.pending_verifications ?? 0}
                    </ThemedText>
                  </Stack>
                  <View style={[styles.kpiIcon, { backgroundColor: tokens.colors.primaryLight }]}>
                    <Icon name="fact_check" size={20} color={tokens.colors.primary} />
                  </View>
                </Row>
              </Card>

              <Card variant="elevated" padding="md" style={styles.kpiCard}>
                <Row justify="space-between" align="center">
                  <Stack gap="none">
                    <ThemedText variant="caption" style={styles.kpiLabel}>PAYROLL DRAFTS</ThemedText>
                    <ThemedText variant="header" style={styles.kpiValue}>
                      {payrollSummary?.draft_count ?? 0}
                    </ThemedText>
                  </Stack>
                  <View style={[styles.kpiIcon, { backgroundColor: tokens.colors.infoLight }]}>
                    <Icon name="receipt_long" size={20} color={tokens.colors.infoDark} />
                  </View>
                </Row>
              </Card>
            </View>
          </Stack>
        ) : null}

        {/* Manager Approvals Action Alert */}
        {isManager && pendingLeaves.length > 0 ? (
          <Pressable
            onPress={() => router.push(ROUTES.APP.LEAVES as any)}
            style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
          >
            <Card
              variant="elevated"
              padding="md"
              style={[
                styles.approvalAlertCard,
                {
                  borderLeftColor: tokens.colors.warning,
                  backgroundColor: tokens.colors.warningSurface,
                },
              ]}
            >
              <Row justify="space-between" align="center" gap="sm">
                <Row gap="sm" align="center" style={{ flex: 1 }}>
                  <View style={[styles.alertIconBox, { backgroundColor: tokens.colors.warningLight }]}>
                    <Icon name="pending_actions" size={20} color={tokens.colors.warningDark} />
                  </View>
                  <Stack gap="none" style={{ flex: 1 }}>
                    <ThemedText variant="header" style={{ fontSize: 15 }}>
                      Team Approvals Pending
                    </ThemedText>
                    <ThemedText variant="muted" style={{ fontSize: 12 }}>
                      {pendingLeaves.length} leave{' '}
                      {pendingLeaves.length === 1 ? 'request' : 'requests'} awaiting review
                    </ThemedText>
                  </Stack>
                </Row>
                <Icon name="chevron_right" size={20} color={tokens.colors.warningDark} />
              </Row>
            </Card>
          </Pressable>
        ) : null}

        {/* Core Workspace Portals Grid */}
        <Stack gap="sm">
          <ThemedText variant="header" style={{ fontSize: 17 }}>
            Core Portals
          </ThemedText>
          <View style={styles.grid}>
            {quickActions.map((action) => (
              <Pressable
                key={action.title}
                onPress={() => router.push(action.route as any)}
                style={({ pressed }) => [
                  styles.gridCell,
                  { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
                ]}
              >
                <Card variant="elevated" padding="md" style={styles.actionCard}>
                  <View
                    style={[
                      styles.actionMedallion,
                      { backgroundColor: tokens.colors.primaryLight },
                    ]}
                  >
                    <Icon name={action.icon} size={22} color={tokens.colors.primary} />
                  </View>
                  <Stack gap="none">
                    <ThemedText variant="body" style={styles.actionTitle} numberOfLines={1}>
                      {action.title}
                    </ThemedText>
                    <ThemedText variant="caption" numberOfLines={1}>
                      {action.subtitle}
                    </ThemedText>
                  </Stack>
                </Card>
              </Pressable>
            ))}
          </View>
        </Stack>
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  shiftCard: {
    borderWidth: 1.5,
  },
  shiftIndicator: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  shiftTime: {
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  lunchStrip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  kpiCard: {
    width: '48.2%',
    flexGrow: 1,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  kpiIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approvalAlertCard: {
    borderLeftWidth: 4,
  },
  alertIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  gridCell: {
    width: '48.2%',
    flexGrow: 1,
  },
  actionCard: {
    minHeight: 108,
    justifyContent: 'space-between',
    gap: 10,
  },
  actionMedallion: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: {
    fontWeight: '700',
    fontSize: 14,
  },
});
