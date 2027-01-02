import React, { useState, useEffect, useRef } from 'react';
import { RefreshControl, Alert, Pressable, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { Screen, Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Icon } from '@/icons';
import { useTheme } from '@/theme';
import { ROUTES } from '@/constants';
import {
  Button,
  TextInput,
  Skeleton,
  EmptyState,
  ErrorState,
  SegmentedControl,
} from '@/components/ui';
import {
  selectAuthUser,
  selectIsManagerOrAdmin,
  selectIsHrOrAdmin,
  selectIsSuperAdmin,
  selectRoleRank,
  getRoleRank,
} from '@/features/auth/store/selectors';
import { CompanyInfoCard } from '../components/company-info-card';
import { DepartmentCard } from '../components/department-card';
import { ColleagueCard } from '../components/colleague-card';
import {
  CreateDepartmentSheet,
  CreateDesignationSheet,
  AdminResetPasswordSheet,
} from '../components/org-manage-sheets';
import {
  useGetCompanyProfileQuery,
  useGetDepartmentsQuery,
  useGetEmployeesPageQuery,
  useDeleteDepartmentMutation,
} from '../services/company-api';
import type { Colleague, Department } from '../types';

const STAFF_PAGE_SIZE = 20;
const DEPT_PAGE_SIZE = 20;

export function CompanyScreen() {
  const router = useRouter();
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const myRank = useSelector(selectRoleRank);

  const [activeTab, setActiveTab] = useState<'profile' | 'departments' | 'roster'>(
    isManager ? 'roster' : 'profile'
  );
  const effectiveTab: 'profile' | 'departments' | 'roster' =
    !isManager && activeTab === 'roster'
      ? 'profile'
      : !isHrOrAdmin && activeTab === 'departments'
        ? isManager
          ? 'roster'
          : 'profile'
        : activeTab;
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [staffPage, setStaffPage] = useState(1);
  const [deptVisibleCount, setDeptVisibleCount] = useState(DEPT_PAGE_SIZE);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [isAddDeptOpen, setIsAddDeptOpen] = useState(false);
  const [designationDept, setDesignationDept] = useState<Department | null>(null);
  const [resetTarget, setResetTarget] = useState<Colleague | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setStaffPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const {
    data: company,
    isLoading: isCompanyLoading,
    isError: isCompanyError,
    refetch: refetchCompany,
  } = useGetCompanyProfileQuery();

  const {
    data: departments = [],
    isLoading: isDeptsLoading,
    isError: isDeptsError,
    refetch: refetchDepts,
  } = useGetDepartmentsQuery(undefined, { skip: !isHrOrAdmin });

  const {
    data: staffPageData,
    isLoading: isColleaguesLoading,
    isFetching: isColleaguesFetching,
    isError: isColleaguesError,
    refetch: refetchColleagues,
  } = useGetEmployeesPageQuery(
    {
      q: debouncedSearch.trim() || undefined,
      page: staffPage,
      limit: STAFF_PAGE_SIZE,
      manageable_only: true,
    },
    { skip: !isManager || effectiveTab !== 'roster' }
  );

  const colleagues = staffPageData?.items ?? [];
  const staffTotalCount = staffPageData?.totalCount ?? colleagues.length;
  const staffHasNext = staffPageData?.hasNext ?? false;

  const [deleteDepartment] = useDeleteDepartmentMutation();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    const tasks: Promise<unknown>[] = [refetchCompany(), refetchDepts()];
    if (isManager && effectiveTab === 'roster') {
      if (staffPage !== 1) {
        setStaffPage(1);
      } else {
        tasks.push(refetchColleagues());
      }
    }
    if (effectiveTab === 'departments') {
      setDeptVisibleCount(DEPT_PAGE_SIZE);
    }
    await Promise.all(tasks);
    setRefreshing(false);
  };

  const confirmDeleteDept = (dept: Department) => {
    Alert.alert(
      'Delete Department',
      `Delete "${dept.name}"? Assigned employees will be moved to Unassigned.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteDepartment(dept.id).unwrap();
              refetchDepts();
            } catch (err: unknown) {
              const error = err as { data?: { detail?: string } };
              Alert.alert('Error', error.data?.detail || 'Could not delete department.');
            }
          },
        },
      ]
    );
  };

  const canResetStaffPassword = (colleague: Colleague): boolean => {
    if (!isHrOrAdmin) return false;
    if (authUser?.id && colleague.id === authUser.id) return false;
    if (isSuperAdmin) return true;
    return myRank > getRoleRank(colleague.role);
  };

  const canManageStaff = (colleague: Colleague): boolean => {
    if (!isHrOrAdmin) return false;
    if (isSuperAdmin) return true;
    if (authUser?.id && colleague.id === authUser.id) return true;
    return myRank >= getRoleRank(colleague.role);
  };

  const filteredColleagues = colleagues.filter((c) => {
    const canSee =
      isSuperAdmin ||
      (authUser?.id ? c.id === authUser.id : false) ||
      myRank > getRoleRank(c.role);
    return canSee;
  });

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
          effectiveTab === 'roster' &&
          offsetY + layoutMeasurement.height >= contentSize.height - 140 &&
          staffHasNext &&
          !isColleaguesFetching &&
          !isColleaguesLoading
        ) {
          setStaffPage((prev) => prev + 1);
        }
        if (
          effectiveTab === 'departments' &&
          offsetY + layoutMeasurement.height >= contentSize.height - 140 &&
          deptVisibleCount < departments.length
        ) {
          setDeptVisibleCount((prev) => prev + DEPT_PAGE_SIZE);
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
        {isManager ? (
          <SegmentedControl<'roster' | 'departments' | 'profile'>
            value={effectiveTab}
            onChange={setActiveTab}
            options={[
              { value: 'roster', label: 'Staff Roster' },
              ...(isHrOrAdmin ? [{ value: 'departments' as const, label: 'Departments' }] : []),
              { value: 'profile', label: 'Policies' },
            ]}
          />
        ) : null}

        {/* Tab 1: Staff Roster */}
        {effectiveTab === 'roster' ? (
          !isManager ? (
            <EmptyState
              title="Manager & HR Roster Access"
              description="Under corporate privacy policy, the full employee directory is accessible to Managers, HR, and Administrators."
              actionTitle="View Policies"
              onAction={() => setActiveTab('profile')}
            />
          ) : (
            <Stack gap="sm">
              <Row justify="space-between" align="center" gap="sm">
                <ThemedText variant="header" style={{ fontSize: 18 }}>
                  Staff Directory ({staffTotalCount})
                </ThemedText>
                {isHrOrAdmin ? (
                  <Button
                    title="Add Staff"
                    icon="person_add"
                    variant="primary"
                    size="sm"
                    onPress={() => router.push(ROUTES.APP.ADD_EMPLOYEE)}
                  />
                ) : null}
              </Row>

              <TextInput
                placeholder="Search by name, role, or department..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                leftIcon="search"
                clearable
              />

              {isColleaguesError ? (
                <ErrorState title="Could not load staff directory" onRetry={refetchColleagues} />
              ) : isColleaguesLoading && colleagues.length === 0 ? (
                <Stack gap="sm">
                  <Skeleton height={92} borderRadius={16} />
                  <Skeleton height={92} borderRadius={16} />
                  <Skeleton height={92} borderRadius={16} />
                </Stack>
              ) : filteredColleagues.length === 0 ? (
                <EmptyState
                  title="No Staff Found"
                  description={
                    searchQuery
                      ? `No team members matching "${searchQuery}".`
                      : 'No staff records are visible under your current department or zone scope.'
                  }
                  actionTitle={searchQuery ? 'Clear Search' : undefined}
                  onAction={searchQuery ? () => setSearchQuery('') : undefined}
                />
              ) : (
                <>
                  {filteredColleagues.map((colleague) => (
                    <ColleagueCard
                      key={colleague.id}
                      colleague={colleague}
                      canEdit={canManageStaff(colleague)}
                      onEditPress={(c) =>
                        router.push({
                          pathname: ROUTES.APP.EDIT_EMPLOYEE,
                          params: { id: c.id },
                        } as any)
                      }
                      canResetPassword={canResetStaffPassword(colleague)}
                      onResetPasswordPress={(c) => setResetTarget(c)}
                    />
                  ))}
                  {isColleaguesFetching && colleagues.length > 0 && staffHasNext ? (
                    <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                      <ActivityIndicator size="small" color={tokens.colors.primary} />
                      <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                        Loading more staff...
                      </ThemedText>
                    </Row>
                  ) : staffHasNext || staffTotalCount > STAFF_PAGE_SIZE ? (
                    <ThemedText
                      variant="caption"
                      style={{
                        textAlign: 'center',
                        color: tokens.colors.textMuted,
                        paddingVertical: 10,
                      }}
                    >
                      {staffHasNext
                        ? `Showing ${filteredColleagues.length} of ${staffTotalCount} — Scroll for more`
                        : `Showing all ${staffTotalCount} staff`}
                    </ThemedText>
                  ) : null}
                </>
              )}
            </Stack>
          )
        ) : null}

        {/* Tab 2: Departments & Designations */}
        {effectiveTab === 'departments' ? (
          <Stack gap="sm">
            <Row justify="space-between" align="center" gap="sm">
              <ThemedText variant="header" style={{ fontSize: 18 }}>
                Departments ({departments.length})
              </ThemedText>
              {isHrOrAdmin ? (
                <Button
                  title="Add Dept"
                  icon="add"
                  variant="primary"
                  size="sm"
                  onPress={() => setIsAddDeptOpen(true)}
                />
              ) : null}
            </Row>

            {isDeptsError ? (
              <ErrorState title="Could not load departments" onRetry={refetchDepts} />
            ) : isDeptsLoading && departments.length === 0 ? (
              <Stack gap="sm">
                <Skeleton height={96} borderRadius={16} />
                <Skeleton height={96} borderRadius={16} />
              </Stack>
            ) : departments.length === 0 ? (
              <EmptyState
                title="No Departments"
                description="No organizational departments have been configured yet."
                actionTitle={isHrOrAdmin ? 'Create First Department' : undefined}
                onAction={isHrOrAdmin ? () => setIsAddDeptOpen(true) : undefined}
              />
            ) : (
              <>
                {departments.slice(0, deptVisibleCount).map((dept) => (
                  <DepartmentCard
                    key={dept.id}
                    department={dept}
                    canManage={isHrOrAdmin}
                    onAddDesignation={(d) => setDesignationDept(d)}
                    onDeleteDepartment={confirmDeleteDept}
                  />
                ))}
                {departments.length > DEPT_PAGE_SIZE ? (
                  <ThemedText
                    variant="caption"
                    style={{
                      textAlign: 'center',
                      color: tokens.colors.textMuted,
                      paddingVertical: 10,
                    }}
                  >
                    {deptVisibleCount < departments.length
                      ? `Showing ${Math.min(deptVisibleCount, departments.length)} of ${departments.length} — Scroll for more`
                      : `Showing all ${departments.length} departments`}
                  </ThemedText>
                ) : null}
              </>
            )}
          </Stack>
        ) : null}

        {/* Tab 3: Company Profile & Policies */}
        {effectiveTab === 'profile' ? (
          isCompanyError ? (
            <ErrorState title="Could not load company profile" onRetry={refetchCompany} />
          ) : isCompanyLoading && !company ? (
            <Stack gap="md">
              <Skeleton height={180} borderRadius={16} />
              <Skeleton height={160} borderRadius={16} />
            </Stack>
          ) : (
            <CompanyInfoCard company={company} showTaxInfo={isHrOrAdmin} />
          )
        ) : null}
      </Stack>

      <CreateDepartmentSheet
        visible={isAddDeptOpen}
        onClose={() => setIsAddDeptOpen(false)}
        onSuccess={refetchDepts}
      />

      <CreateDesignationSheet
        visible={Boolean(designationDept)}
        department={designationDept}
        onClose={() => setDesignationDept(null)}
        onSuccess={refetchDepts}
      />

      <AdminResetPasswordSheet
        visible={Boolean(resetTarget)}
        employee={resetTarget}
        onClose={() => setResetTarget(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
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
