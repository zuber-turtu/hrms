import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  RefreshControl,
  Pressable,
  ScrollView,
  View,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useSelector } from 'react-redux';
import { Screen, Stack, Card, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import {
  Skeleton,
  EmptyState,
  ErrorState,
  SegmentedControl,
  Badge,
  Button,
  TextInput,
  showAppAlert,
} from '@/components/ui';
import { Icon, type IconName } from '@/icons';
import { formatDate } from '@/lib';
import { useTheme } from '@/theme';
import {
  selectAuthUser,
  selectIsAdmin,
  selectIsHrOrAdmin,
  selectIsSuperAdmin,
  selectRoleRank,
  getRoleRank,
} from '@/features/auth/store/selectors';
import { useGetEmployeesPageQuery } from '@/features/company/services/company-api';
import { DocumentItem } from '../components/document-item';
import { ComplianceSummaryCard } from '../components/compliance-summary-card';
import { UploadDocumentSheet } from '../components/upload-document-sheet';
import { viewAuthorizedDocument } from '../utils/view-document';
import {
  useGetDocumentTypesQuery,
  useGetEmployeeDocumentsQuery,
  useGetComplianceSummaryQuery,
  useGetTeamDocumentProgressQuery,
  useVerifyDocumentMutation,
  useDeleteDocumentMutation,
} from '../services/documents-api';
import type { DocumentType, EmployeeDocument } from '../types';

export interface DocumentsScreenProps {
  employeeId?: number;
}

const TEAM_PAGE_SIZE = 20;

function formatRoleLabel(role?: string): string {
  if (!role) return 'Employee';
  return role
    .split('_')
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function getCategoryIcon(category?: string): IconName {
  const c = (category || '').toLowerCase();
  if (c === 'kyc') return 'shield';
  if (c === 'experience') return 'work';
  if (c === 'company letters') return 'verified_user';
  return 'description';
}

export function DocumentsScreen({ employeeId }: DocumentsScreenProps) {
  const { tokens } = useTheme();
  const authUser = useSelector(selectAuthUser);
  const isAdmin = useSelector(selectIsAdmin);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const myRank = useSelector(selectRoleRank);

  const hasExplicitTarget = Boolean(employeeId && employeeId !== authUser?.id && isHrOrAdmin);
  const [rawScope, setRawScope] = useState<'my' | 'team'>(
    isAdmin || hasExplicitTarget ? 'team' : 'my'
  );
  const effectiveScope: 'my' | 'team' = isAdmin || hasExplicitTarget
    ? 'team'
    : isHrOrAdmin
      ? rawScope
      : 'my';

  const [selectedStaffId, setSelectedStaffId] = useState<number | undefined>(
    hasExplicitTarget ? employeeId : undefined
  );
  const [teamSearch, setTeamSearch] = useState('');
  const [debouncedTeamSearch, setDebouncedTeamSearch] = useState('');
  const [teamPage, setTeamPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTeamSearch(teamSearch);
      setTeamPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [teamSearch]);

  const activeEmployeeId =
    effectiveScope === 'my' ? authUser?.id : selectedStaffId;

  const {
    data: employeesPageData,
    isLoading: isEmployeesLoading,
    isFetching: isEmployeesFetching,
    refetch: refetchEmployees,
  } = useGetEmployeesPageQuery(
    {
      q: debouncedTeamSearch.trim() || undefined,
      page: teamPage,
      limit: TEAM_PAGE_SIZE,
      manageable_only: true,
    },
    {
      skip: !isHrOrAdmin || effectiveScope !== 'team',
    }
  );

  const teamEmployees = employeesPageData?.items ?? [];
  const teamTotalCount = employeesPageData?.totalCount ?? teamEmployees.length;
  const teamHasNext = employeesPageData?.hasNext ?? false;

  const {
    data: documentTypes = [],
    isLoading: isTypesLoading,
    refetch: refetchTypes,
  } = useGetDocumentTypesQuery();

  const {
    data: documents = [],
    isLoading: isDocsLoading,
    isError,
    refetch: refetchDocs,
  } = useGetEmployeeDocumentsQuery(activeEmployeeId ?? 0, {
    skip: !activeEmployeeId,
  });

  const { data: complianceSummary, refetch: refetchCompliance } = useGetComplianceSummaryQuery(
    undefined,
    { skip: !isHrOrAdmin || effectiveScope !== 'team' }
  );

  const { data: teamProgress = [], refetch: refetchTeamProgress } = useGetTeamDocumentProgressQuery(
    undefined,
    { skip: !isHrOrAdmin || effectiveScope !== 'team' }
  );

  const progressByEmpId = useMemo(() => {
    const map: Record<number, { uploaded: number; total: number }> = {};
    teamProgress.forEach((p) => {
      map[p.employee_id] = { uploaded: p.uploaded, total: p.total };
    });
    return map;
  }, [teamProgress]);

  const [verifyMutation] = useVerifyDocumentMutation();
  const [deleteMutation] = useDeleteDocumentMutation();

  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'verified' | 'rejected'>('all');
  const [uploadSheetState, setUploadSheetState] = useState<{
    visible: boolean;
    docType: DocumentType | null;
  }>({ visible: false, docType: null });
  const [refreshing, setRefreshing] = useState(false);
  const [viewingDocId, setViewingDocId] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const isLoading = isTypesLoading || isDocsLoading;

  const handleRefreshAll = async () => {
    const tasks: Promise<unknown>[] = [refetchTypes()];
    if (activeEmployeeId) tasks.push(refetchDocs());
    if (isHrOrAdmin && effectiveScope === 'team') {
      if (teamPage !== 1) {
        setTeamPage(1);
      } else {
        tasks.push(refetchEmployees());
      }
      tasks.push(refetchCompliance(), refetchTeamProgress());
    }
    await Promise.all(tasks);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await handleRefreshAll();
    setRefreshing(false);
  };

  // Strict RBAC-filtered vertical employee list (server already filters manageable_only + q)
  const manageableEmployees = useMemo(() => {
    if (!isHrOrAdmin) return [];
    return teamEmployees.filter((e) => {
      if (e.id === authUser?.id) return false;
      if (!isSuperAdmin && myRank <= getRoleRank(e.role)) return false;
      return true;
    });
  }, [
    teamEmployees,
    isHrOrAdmin,
    isSuperAdmin,
    myRank,
    authUser?.id,
  ]);

  const selectedEmployee = useMemo(
    () => teamEmployees.find((e) => e.id === activeEmployeeId),
    [teamEmployees, activeEmployeeId]
  );

  const isSelfVault = !activeEmployeeId || activeEmployeeId === authUser?.id;

  const canUploadForTarget = useMemo(() => {
    if (isSelfVault) return true;
    if (!isHrOrAdmin) return false;
    if (isSuperAdmin) return true;
    const targetRank = getRoleRank(selectedEmployee?.role);
    return myRank > targetRank;
  }, [isSelfVault, isHrOrAdmin, isSuperAdmin, selectedEmployee?.role, myRank]);

  const canVerifyTarget = useMemo(() => {
    if (!isHrOrAdmin || isSelfVault) return false;
    if (isSuperAdmin) return true;
    const targetRank = getRoleRank(selectedEmployee?.role);
    return myRank > targetRank;
  }, [isHrOrAdmin, isSelfVault, isSuperAdmin, selectedEmployee?.role, myRank]);

  const applicableTypes = useMemo(() => {
    const empDeptId =
      selectedEmployee?.department_id ?? (isSelfVault ? authUser?.departmentId : undefined);
    return documentTypes.filter((dt) => !dt.department_id || dt.department_id === empDeptId);
  }, [documentTypes, selectedEmployee?.department_id, isSelfVault, authUser?.departmentId]);

  const checklistItems = useMemo(() => {
    return applicableTypes.map((dt) => {
      const matched = documents.find(
        (d) => (d.document_type_id ?? d.documentTypeId) === dt.id
      );
      return { type: dt, document: matched };
    });
  }, [applicableTypes, documents]);

  const complianceProgress = useMemo(() => {
    const mandatory = checklistItems.filter((item) =>
      Boolean(item.type.is_mandatory ?? item.type.isMandatory)
    );
    if (mandatory.length === 0) {
      return { verified: 0, total: 0, pct: 100 };
    }
    const verified = mandatory.filter(
      (item) => (item.document?.status || '').toLowerCase() === 'verified'
    ).length;
    const pct = Math.round((verified / mandatory.length) * 100);
    return { verified, total: mandatory.length, pct };
  }, [checklistItems]);

  const customDocuments = useMemo(() => {
    const custom = documents.filter((d) => !(d.document_type_id ?? d.documentTypeId));
    if (filterStatus === 'all') return custom;
    return custom.filter((d) => (d.status || '').toLowerCase() === filterStatus);
  }, [documents, filterStatus]);

  const filteredChecklistItems = useMemo(() => {
    if (filterStatus === 'all') return checklistItems;
    return checklistItems.filter((item) => {
      const st = item.document ? (item.document.status || 'pending').toLowerCase() : 'missing';
      return st === filterStatus;
    });
  }, [checklistItems, filterStatus]);

  const handleViewDoc = async (doc: EmployeeDocument) => {
    setViewingDocId(doc.id);
    try {
      await viewAuthorizedDocument(doc);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to open document.';
      showAppAlert(
        'Unable to Open Document',
        msg.includes('403') || msg.includes('401')
          ? 'You do not have permission to view this document.'
          : msg,
        undefined,
        { type: 'error' }
      );
    } finally {
      setViewingDocId(null);
    }
  };

  const handleVerify = async (docId: number, status: 'verified' | 'rejected') => {
    try {
      await verifyMutation({ documentId: docId, status }).unwrap();
      showAppAlert('Status Updated', `Document has been marked as ${status}.`, undefined, {
        type: 'success',
      });
      handleRefreshAll();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string }; message?: string };
      showAppAlert(
        'Verification Blocked',
        error.data?.detail || 'Failed to update document status.',
        undefined,
        { type: 'error' }
      );
    }
  };

  const handleDelete = (doc: EmployeeDocument) => {
    const docName = doc.custom_title || doc.customTitle || doc.title || doc.file_name || 'Document';
    showAppAlert(
      'Delete Document',
      `Are you sure you want to permanently delete "${docName}"? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel', variant: 'outline' },
        {
          text: 'Delete',
          style: 'destructive',
          variant: 'danger',
          onPress: async () => {
            try {
              await deleteMutation(doc.id).unwrap();
              handleRefreshAll();
            } catch (err: unknown) {
              const error = err as { data?: { detail?: string }; message?: string };
              showAppAlert(
                'Delete Failed',
                error.data?.detail || 'Unable to delete document.',
                undefined,
                { type: 'error' }
              );
            }
          },
        },
      ],
      { type: 'confirm', icon: 'delete' }
    );
  };

  const showTeamList = effectiveScope === 'team' && !selectedStaffId;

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
          showTeamList &&
          offsetY + layoutMeasurement.height >= contentSize.height - 140 &&
          teamHasNext &&
          !isEmployeesFetching &&
          !isEmployeesLoading
        ) {
          setTeamPage((prev) => prev + 1);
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
        {/* Personal / Team Mode Switcher (HR, HR Admin, Manager only; Admin/Super Admin are Team-only; Employees are Personal-only) */}
        {isHrOrAdmin && !isAdmin && !hasExplicitTarget ? (
          <SegmentedControl<'my' | 'team'>
            value={effectiveScope}
            onChange={(val) => {
              setRawScope(val);
              setSelectedStaffId(undefined);
              setFilterStatus('all');
            }}
            options={[
              { value: 'my', label: 'My Documents' },
              { value: 'team', label: 'Team Documents' },
            ]}
          />
        ) : null}

        {showTeamList ? (
          <Stack gap="md">
            {complianceSummary ? (
              <ComplianceSummaryCard summary={complianceSummary} />
            ) : null}

            <TextInput
              placeholder="Search employee name, ID, or department..."
              value={teamSearch}
              onChangeText={setTeamSearch}
              leftIcon="search"
              clearable
            />

            <ThemedText variant="header" style={{ fontSize: 16 }}>
              Team Employees ({teamTotalCount})
            </ThemedText>

            {isEmployeesLoading && teamEmployees.length === 0 ? (
              <Stack gap="sm">
                <Skeleton height={74} borderRadius={16} />
                <Skeleton height={74} borderRadius={16} />
                <Skeleton height={74} borderRadius={16} />
              </Stack>
            ) : manageableEmployees.length === 0 ? (
              <EmptyState
                title="No Employees Available"
                description={
                  teamSearch.trim()
                    ? 'No team members match your search.'
                    : 'No subordinate employees are under your role scope.'
                }
              />
            ) : (
              <Stack gap="sm">
                {manageableEmployees.map((emp) => {
                  const prog = progressByEmpId[emp.id];
                  const isAllUploaded = Boolean(prog && prog.total > 0 && prog.uploaded >= prog.total);
                  return (
                    <Pressable
                      key={emp.id}
                      onPress={() => {
                        setSelectedStaffId(emp.id);
                        setFilterStatus('all');
                      }}
                      android_ripple={{ color: `${tokens.colors.primary}15` }}
                      style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
                    >
                      <Card variant="elevated" padding="md">
                        <Row justify="space-between" align="center" gap="sm">
                          <Row align="center" gap="sm" style={{ flex: 1 }}>
                            <View
                              style={[
                                styles.empAvatar,
                                { backgroundColor: tokens.colors.primaryLight },
                              ]}
                            >
                              <ThemedText
                                variant="body"
                                style={{ fontWeight: '800', color: tokens.colors.primaryDark }}
                              >
                                {(emp.name || 'E').charAt(0).toUpperCase()}
                              </ThemedText>
                            </View>
                            <Stack gap="none" style={{ flex: 1 }}>
                              <ThemedText variant="body" style={{ fontWeight: '700' }} numberOfLines={1}>
                                {emp.name}
                              </ThemedText>
                              <ThemedText
                                variant="caption"
                                style={{ color: tokens.colors.textMuted }}
                                numberOfLines={1}
                              >
                                {formatRoleLabel(emp.role)} • {emp.department_name || 'General'}
                              </ThemedText>
                            </Stack>
                          </Row>
                          <Row align="center" gap="xs">
                            {prog && prog.total > 0 ? (
                              <Badge
                                label={
                                  isAllUploaded
                                    ? `${prog.uploaded}/${prog.total} • All`
                                    : `${prog.uploaded}/${prog.total}`
                                }
                                variant={isAllUploaded ? 'success' : prog.uploaded > 0 ? 'warning' : 'default'}
                                showDot={isAllUploaded}
                              />
                            ) : null}
                            <Icon name="chevron_right" size={20} color={tokens.colors.textMuted} />
                          </Row>
                        </Row>
                      </Card>
                    </Pressable>
                  );
                })}
                {isEmployeesFetching && teamEmployees.length > 0 && teamHasNext ? (
                  <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                    <ActivityIndicator size="small" color={tokens.colors.primary} />
                    <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                      Loading more employees...
                    </ThemedText>
                  </Row>
                ) : teamHasNext || teamTotalCount > TEAM_PAGE_SIZE ? (
                  <ThemedText
                    variant="caption"
                    style={{
                      textAlign: 'center',
                      color: tokens.colors.textMuted,
                      paddingVertical: 10,
                    }}
                  >
                    {teamHasNext
                      ? `Showing ${manageableEmployees.length} of ${teamTotalCount} — Scroll for more`
                      : `Showing all ${teamTotalCount} employees`}
                  </ThemedText>
                ) : null}
              </Stack>
            )}
          </Stack>
        ) : (
          <Stack gap="md">
            {/* Back to Team List button when inspecting an employee */}
            {effectiveScope === 'team' && !hasExplicitTarget ? (
              <Row justify="flex-start">
                <Button
                  title="Back to Team List"
                  icon="arrow_back"
                  variant="outline"
                  size="sm"
                  onPress={() => setSelectedStaffId(undefined)}
                />
              </Row>
            ) : null}

            {/* Vault Header & KYC Progress Card */}
            <Card variant="elevated" padding="md">
              <Stack gap="sm">
                <Row justify="space-between" align="center" gap="sm">
                  <Stack gap="none" style={{ flex: 1 }}>
                    <ThemedText variant="header" style={{ fontSize: 17 }}>
                      {selectedEmployee && !isSelfVault
                        ? `${selectedEmployee.name}'s KYC Vault`
                        : 'Documents & KYC Vault'}
                    </ThemedText>
                    <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                      {complianceProgress.total > 0
                        ? `${complianceProgress.verified} / ${complianceProgress.total} Mandatory Verified`
                        : 'Employee Document Vault'}
                    </ThemedText>
                  </Stack>
                  <Badge
                    label={
                      complianceProgress.pct === 100
                        ? '100% Compliant'
                        : `${complianceProgress.pct}% Complete`
                    }
                    variant={complianceProgress.pct === 100 ? 'success' : 'warning'}
                    showDot
                  />
                </Row>

                <View style={[styles.track, { backgroundColor: tokens.colors.surfaceSubtle }]}>
                  <View
                    style={[
                      styles.fill,
                      { width: `${complianceProgress.pct}%`, backgroundColor: tokens.colors.primary },
                    ]}
                  />
                </View>

                {canUploadForTarget ? (
                  <Button
                    title="Upload Other Document"
                    icon="add"
                    variant="primary"
                    size="sm"
                    onPress={() => setUploadSheetState({ visible: true, docType: null })}
                  />
                ) : null}
              </Stack>
            </Card>

            {/* Status Filter */}
            <SegmentedControl<'all' | 'pending' | 'verified' | 'rejected'>
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: 'all', label: 'All' },
                { value: 'pending', label: 'Pending' },
                { value: 'verified', label: 'Verified' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />

            {/* Required & Configured Document Checklist */}
            <Stack gap="sm">
              <ThemedText variant="header" style={{ fontSize: 16 }}>
                Required & Configured Documents ({filteredChecklistItems.length})
              </ThemedText>

              {isError ? (
                <ErrorState title="Could not load documents" onRetry={handleRefreshAll} />
              ) : isLoading && documentTypes.length === 0 ? (
                <Stack gap="sm">
                  <Skeleton height={110} borderRadius={16} />
                  <Skeleton height={110} borderRadius={16} />
                </Stack>
              ) : filteredChecklistItems.length === 0 ? (
                <EmptyState
                  title="No Matching Checklist Items"
                  description={
                    filterStatus === 'all'
                      ? 'No document types are configured for this profile yet.'
                      : `No checklist documents with "${filterStatus}" status.`
                  }
                  actionTitle={filterStatus !== 'all' ? 'Show All' : undefined}
                  onAction={filterStatus !== 'all' ? () => setFilterStatus('all') : undefined}
                />
              ) : (
                filteredChecklistItems.map(({ type: dt, document: doc }) => {
                  const isMandatory = Boolean(dt.is_mandatory ?? dt.isMandatory);
                  const docStatus = doc ? (doc.status || 'pending').toLowerCase() : 'missing';
                  const isAdminOnly = dt.who_uploads === 'admin_only';
                  const allowUpload = canUploadForTarget && (!isAdminOnly || isHrOrAdmin);
                  const allowReupload = allowUpload && (docStatus !== 'verified' || isHrOrAdmin);
                  const allowDelete = Boolean(
                    doc && canUploadForTarget && (docStatus !== 'verified' || isHrOrAdmin)
                  );
                  const maxKb =
                    dt.max_file_size_kb ??
                    (dt.max_file_size_mb ? dt.max_file_size_mb * 1024 : 2048);
                  const maxLabel =
                    maxKb >= 1024
                      ? `${(maxKb / 1024).toFixed(maxKb % 1024 === 0 ? 0 : 1)} MB`
                      : `${maxKb} KB`;
                  const extsLabel = (dt.allowed_extensions || 'pdf,jpg,jpeg,png').toUpperCase();
                  const rejectionReason = doc?.rejection_reason ?? doc?.rejectionReason;

                  return (
                    <Card key={dt.id} variant="elevated" padding="md">
                      <Stack gap="xs">
                        <Row justify="space-between" align="center" gap="sm">
                          <Row align="center" gap="xs" style={{ flex: 1 }}>
                            <View
                              style={[
                                styles.catIcon,
                                {
                                  backgroundColor:
                                    docStatus === 'verified'
                                      ? tokens.colors.successLight
                                      : docStatus === 'pending'
                                        ? tokens.colors.warningLight
                                        : docStatus === 'rejected'
                                          ? tokens.colors.errorLight
                                          : tokens.colors.surfaceSubtle,
                                },
                              ]}
                            >
                              <Icon
                                name={getCategoryIcon(dt.category)}
                                size={18}
                                color={
                                  docStatus === 'verified'
                                    ? tokens.colors.successDark
                                    : docStatus === 'pending'
                                      ? tokens.colors.warningDark
                                      : docStatus === 'rejected'
                                        ? tokens.colors.errorDark
                                        : tokens.colors.textMuted
                                }
                              />
                            </View>
                            <Stack gap="none" style={{ flex: 1 }}>
                              <Row align="center" gap="xs" style={{ flexWrap: 'wrap' }}>
                                <ThemedText variant="body" style={{ fontWeight: '700' }}>
                                  {dt.title}
                                </ThemedText>
                                {isMandatory ? (
                                  <ThemedText
                                    variant="caption"
                                    style={{
                                      color: tokens.colors.error,
                                      fontWeight: '700',
                                      fontSize: 10,
                                    }}
                                  >
                                    * REQUIRED
                                  </ThemedText>
                                ) : null}
                              </Row>
                              <ThemedText
                                variant="caption"
                                style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                              >
                                {dt.category} • {extsLabel} • Max {maxLabel}
                              </ThemedText>
                            </Stack>
                          </Row>

                          <Badge
                            label={
                              docStatus === 'missing'
                                ? 'Needs Upload'
                                : docStatus === 'pending'
                                  ? 'Under Review'
                                  : docStatus === 'verified'
                                    ? 'Verified'
                                    : 'Rejected'
                            }
                            variant={
                              docStatus === 'verified'
                                ? 'success'
                                : docStatus === 'pending'
                                  ? 'warning'
                                  : docStatus === 'rejected'
                                    ? 'error'
                                    : 'warning'
                            }
                            showDot
                          />
                        </Row>

                        {dt.description ? (
                          <View
                            style={[
                              styles.noteBox,
                              {
                                backgroundColor: tokens.colors.surfaceSubtle,
                                borderColor: tokens.colors.borderLight,
                              },
                            ]}
                          >
                            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                              Note: {dt.description}
                            </ThemedText>
                          </View>
                        ) : null}

                        {docStatus === 'rejected' && rejectionReason ? (
                          <View
                            style={[
                              styles.noteBox,
                              {
                                backgroundColor: tokens.colors.errorLight,
                                borderColor: tokens.colors.errorBorder,
                              },
                            ]}
                          >
                            <ThemedText
                              variant="caption"
                              style={{ color: tokens.colors.errorDark, fontWeight: '600' }}
                            >
                              Re-upload Requested: {rejectionReason}
                            </ThemedText>
                          </View>
                        ) : null}

                        {doc ? (
                          <Row justify="space-between" align="center">
                            <ThemedText
                              variant="caption"
                              style={{ color: tokens.colors.textMuted, flex: 1 }}
                              numberOfLines={1}
                            >
                              {doc.file_name || doc.fileName}
                            </ThemedText>
                            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                              {doc.file_size_formatted || ''} •{' '}
                              {formatDate(doc.uploaded_at ?? doc.uploadedAt ?? doc.created_at)}
                            </ThemedText>
                          </Row>
                        ) : null}

                        <Row gap="xs" style={{ marginTop: 4, flexWrap: 'wrap' }}>
                          {doc ? (
                            <Button
                              title="View"
                              icon="visibility"
                              variant="outline"
                              size="sm"
                              isLoading={viewingDocId === doc.id}
                              disabled={viewingDocId !== null}
                              onPress={() => handleViewDoc(doc)}
                              style={{ flex: 1 }}
                            />
                          ) : null}

                          {!doc && allowUpload ? (
                            <Button
                              title="Upload"
                              icon="add"
                              variant="primary"
                              size="sm"
                              onPress={() => setUploadSheetState({ visible: true, docType: dt })}
                              style={{ flex: 1 }}
                            />
                          ) : null}

                          {!doc && !allowUpload && isAdminOnly ? (
                            <Badge label="HR Managed Document" variant="default" />
                          ) : null}

                          {doc && allowReupload ? (
                            <Button
                              title="Re-upload"
                              icon="refresh"
                              variant="outline"
                              size="sm"
                              onPress={() => setUploadSheetState({ visible: true, docType: dt })}
                              style={{ flex: 1 }}
                            />
                          ) : null}

                          {allowDelete && doc ? (
                            <Button
                              title="Delete"
                              icon="delete"
                              variant="outline"
                              size="sm"
                              onPress={() => handleDelete(doc)}
                            />
                          ) : null}
                        </Row>

                        {canVerifyTarget && doc && docStatus === 'pending' ? (
                          <Row gap="xs" style={{ marginTop: 2 }}>
                            <Button
                              title="Reject"
                              icon="close"
                              variant="outline"
                              size="sm"
                              onPress={() => handleVerify(doc.id, 'rejected')}
                              style={{ flex: 1 }}
                            />
                            <Button
                              title="Verify"
                              icon="check"
                              variant="primary"
                              size="sm"
                              onPress={() => handleVerify(doc.id, 'verified')}
                              style={{ flex: 1 }}
                            />
                          </Row>
                        ) : null}
                      </Stack>
                    </Card>
                  );
                })
              )}
            </Stack>

            {/* Additional / Custom Documents */}
            {customDocuments.length > 0 ? (
              <Stack gap="sm">
                <ThemedText variant="header" style={{ fontSize: 16 }}>
                  Additional Documents ({customDocuments.length})
                </ThemedText>
                {customDocuments.map((doc) => {
                  const st = (doc.status || 'pending').toLowerCase();
                  const allowDelete = canUploadForTarget && (st !== 'verified' || isHrOrAdmin);
                  return (
                    <DocumentItem
                      key={doc.id}
                      document={doc}
                      canVerify={canVerifyTarget}
                      canDelete={allowDelete}
                      onVerify={(status) => handleVerify(doc.id, status)}
                      onDelete={() => handleDelete(doc)}
                    />
                  );
                })}
                {isEmployeesFetching && teamEmployees.length > 0 && teamHasNext ? (
                  <Row justify="center" align="center" gap="xs" style={{ paddingVertical: 10 }}>
                    <ActivityIndicator size="small" color={tokens.colors.primary} />
                    <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                      Loading more employees...
                    </ThemedText>
                  </Row>
                ) : teamHasNext || teamTotalCount > TEAM_PAGE_SIZE ? (
                  <ThemedText
                    variant="caption"
                    style={{
                      textAlign: 'center',
                      color: tokens.colors.textMuted,
                      paddingVertical: 10,
                    }}
                  >
                    {teamHasNext
                      ? `Showing ${manageableEmployees.length} of ${teamTotalCount} — Scroll for more`
                      : `Showing all ${teamTotalCount} employees`}
                  </ThemedText>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
        )}
      </Stack>

      <UploadDocumentSheet
        visible={uploadSheetState.visible}
        onClose={() => setUploadSheetState({ visible: false, docType: null })}
        empId={activeEmployeeId}
        documentType={uploadSheetState.docType}
        onSuccess={handleRefreshAll}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  empAvatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  catIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteBox: {
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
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
