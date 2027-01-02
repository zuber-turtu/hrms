import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  Image,
  StyleSheet,
  Switch,
  Pressable,
  Modal,
  Platform,
  KeyboardAvoidingView,
  ActivityIndicator,
  type TextInput as RNTextInput,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSelector } from 'react-redux';
import { Screen, Stack, Row, Card } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { validatePasswordStrength } from '@/utils/password-policy';
import {
  Button,
  TextInput,
  Chip,
  FloatingAlert,
  Badge,
  SegmentedControl,
  DatePickerModal,
  Skeleton,
  showAppAlert,
} from '@/components/ui';
import { Icon, type IconName } from '@/icons';
import { useTheme } from '@/theme';
import { getLocalIsoDate, formatDate } from '@/lib';
import { API_BASE_URL } from '@/constants/env';
import {
  selectRoleRank,
  selectIsSuperAdmin,
  selectIsHrOrAdmin,
  selectAuthUser,
  getRoleRank,
  formatRoleLabel,
} from '@/features/auth/store/selectors';
import {
  useCreateEmployeeMutation,
  useUpdateEmployeeMutation,
  useUploadEmployeeAvatarMutation,
  useGetDepartmentsQuery,
  useGetCompanyZonesQuery,
  useGetEmployeeByIdQuery,
} from '../services/company-api';
import { useGetEmployeeProfileQuery } from '@/features/profile/services/profile-api';

const ALL_ROLES = ['admin', 'hr_admin', 'hr', 'manager', 'employee', 'intern'];

const GENDER_OPTIONS = [
  { label: 'Unspecified / Clear', value: '' },
  { label: 'Male', value: 'Male' },
  { label: 'Female', value: 'Female' },
  { label: 'Other', value: 'Other' },
];

const QUALIFICATION_SUGGESTIONS = [
  'B.Tech / B.E.',
  'MCA / BCA',
  'MBA',
  'B.Sc / M.Sc',
  'B.Com',
  'Diploma',
];

const EXPERIENCE_SUGGESTIONS = ['Fresher', '1-2 Years', '3-5 Years', '5+ Years'];

const RELATIONSHIP_OPTIONS = [
  { label: 'Unspecified / Clear', value: '' },
  { label: 'Spouse', value: 'Spouse' },
  { label: 'Parent', value: 'Parent' },
  { label: 'Sibling', value: 'Sibling' },
  { label: 'Child', value: 'Child' },
  { label: 'Relative', value: 'Relative' },
  { label: 'Friend', value: 'Friend' },
  { label: 'Other', value: 'Other' },
];

const BANK_OPTIONS = [
  { label: 'Unspecified / Clear', value: '' },
  { label: 'HDFC Bank', value: 'HDFC Bank' },
  { label: 'State Bank of India', value: 'State Bank of India' },
  { label: 'ICICI Bank', value: 'ICICI Bank' },
  { label: 'Axis Bank', value: 'Axis Bank' },
  { label: 'Kotak Mahindra Bank', value: 'Kotak Mahindra Bank' },
  { label: 'Punjab National Bank', value: 'Punjab National Bank' },
  { label: 'Bank of Baroda', value: 'Bank of Baroda' },
  { label: 'Other', value: 'Other' },
];

interface SelectOption {
  label: string;
  value: string | number;
  badge?: string;
  subtitle?: string;
}

interface SelectModalProps {
  visible: boolean;
  title: string;
  options: SelectOption[];
  selectedValue?: string | number;
  onSelect: (value: any, customValue?: string) => void;
  onClose: () => void;
  searchable?: boolean;
  allowCustomOther?: boolean;
  customOtherValue?: string;
  otherPlaceholder?: string;
}

function SelectModal({
  visible,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
  searchable = false,
  allowCustomOther = false,
  customOtherValue = '',
  otherPlaceholder,
}: SelectModalProps) {
  const { tokens } = useTheme();
  const [query, setQuery] = useState('');
  const [otherText, setOtherText] = useState(customOtherValue);
  const [isEnteringOther, setIsEnteringOther] = useState(false);

  useEffect(() => {
    if (visible) {
      setOtherText(customOtherValue || '');
      setIsEnteringOther(selectedValue === 'Other');
      setQuery('');
    }
  }, [visible, customOtherValue, selectedValue]);

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.toLowerCase().trim();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.badge && o.badge.toLowerCase().includes(q)) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q))
    );
  }, [options, query, searchable]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={modalStyles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={modalStyles.backdrop} onPress={onClose} />
        <View style={[modalStyles.sheet, { backgroundColor: tokens.colors.card }]}>
          <View style={modalStyles.handleBar}>
            <View style={[modalStyles.handle, { backgroundColor: tokens.colors.border }]} />
          </View>

          <Row justify="space-between" align="center" style={modalStyles.headerRow}>
            <ThemedText variant="header" style={{ fontSize: 17, fontWeight: '700' }}>
              {title}
            </ThemedText>
            <Pressable onPress={onClose} hitSlop={12} style={modalStyles.closeBtn}>
              <Icon name="close" size={20} color={tokens.colors.textMuted} />
            </Pressable>
          </Row>

          {searchable ? (
            <View style={modalStyles.searchBox}>
              <TextInput
                placeholder="Search..."
                value={query}
                onChangeText={setQuery}
                leftIcon="search"
                style={{ fontSize: 14 }}
              />
            </View>
          ) : null}

          <ScrollView
            style={modalStyles.optionsList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {filtered.length === 0 ? (
              <View style={modalStyles.emptyContainer}>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  No options matching your search.
                </ThemedText>
              </View>
            ) : (
              filtered.map((item) => {
                const isSelected = item.value === selectedValue;
                const isOtherItem = allowCustomOther && item.value === 'Other';
                const showOtherInput = isOtherItem && (isSelected || isEnteringOther);

                return (
                  <View
                    key={String(item.value)}
                    style={[
                      modalStyles.optionItem,
                      {
                        backgroundColor: isSelected
                          ? tokens.colors.primaryLight
                          : 'transparent',
                        borderColor: isSelected
                          ? tokens.colors.primaryBorder
                          : tokens.colors.borderLight,
                      },
                    ]}
                  >
                    <Pressable
                      style={({ pressed }) => [
                        {
                          opacity: pressed ? 0.7 : 1,
                        },
                      ]}
                      onPress={() => {
                        if (isOtherItem) {
                          setIsEnteringOther(true);
                          onSelect('Other', otherText.trim());
                        } else {
                          onSelect(item.value);
                          onClose();
                        }
                      }}
                    >
                      <Row justify="space-between" align="center" style={{ width: '100%' }}>
                        <Stack gap="none" style={{ flex: 1, paddingRight: 8 }}>
                          <Row align="center" gap="xs">
                            <ThemedText
                              variant="body"
                              style={[
                                modalStyles.optionLabel,
                                {
                                  color: isSelected
                                    ? tokens.colors.primaryDark
                                    : tokens.colors.text,
                                  fontWeight: isSelected ? '700' : '500',
                                },
                              ]}
                            >
                              {item.label}
                            </ThemedText>
                            {item.badge ? (
                              <Badge
                                label={item.badge}
                                variant={isSelected ? 'info' : 'default'}
                              />
                            ) : null}
                          </Row>
                          {item.subtitle ? (
                            <ThemedText
                              variant="caption"
                              style={{ color: tokens.colors.textMuted, fontSize: 11, marginTop: 2 }}
                            >
                              {item.subtitle}
                            </ThemedText>
                          ) : null}
                        </Stack>

                        {isSelected ? (
                          <Icon name="check_circle" size={20} color={tokens.colors.primary} />
                        ) : null}
                      </Row>
                    </Pressable>

                    {showOtherInput ? (
                      <View style={modalStyles.otherInputWrap}>
                        <ThemedText
                          variant="caption"
                          style={{
                            color: tokens.colors.primaryDark,
                            fontSize: 12,
                            fontWeight: '600',
                            marginBottom: 6,
                          }}
                        >
                          {otherPlaceholder ? `Specify: ${otherPlaceholder}` : 'Specify other:'}
                        </ThemedText>
                        <Row gap="xs" align="center">
                          <View style={{ flex: 1 }}>
                            <TextInput
                              placeholder={otherPlaceholder || 'Type custom name...'}
                              value={otherText}
                              onChangeText={(val) => {
                                setOtherText(val);
                                onSelect('Other', val);
                              }}
                              autoFocus
                              returnKeyType="done"
                              onSubmitEditing={() => {
                                onSelect('Other', otherText.trim());
                                onClose();
                              }}
                            />
                          </View>
                          <Pressable
                            onPress={() => {
                              onSelect('Other', otherText.trim());
                              onClose();
                            }}
                            style={({ pressed }) => [
                              modalStyles.otherConfirmBtn,
                              {
                                backgroundColor: tokens.colors.primary,
                                opacity: pressed ? 0.8 : 1,
                              },
                            ]}
                          >
                            <ThemedText style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                              Done
                            </ThemedText>
                          </Pressable>
                        </Row>
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface FormSelectFieldProps {
  label: string;
  valueLabel?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  leftIcon?: IconName;
  onPress: () => void;
}

function FormSelectField({
  label,
  valueLabel,
  placeholder = 'Select option...',
  required = false,
  disabled = false,
  leftIcon,
  onPress,
}: FormSelectFieldProps) {
  const { tokens } = useTheme();

  return (
    <View style={formFieldStyles.container}>
      <Row justify="space-between" align="center" style={formFieldStyles.labelRow}>
        <ThemedText
          variant="caption"
          style={[
            formFieldStyles.label,
            { color: tokens.colors.text, fontFamily: tokens.typography.fonts.heading },
          ]}
        >
          {label} {required ? <Text style={{ color: tokens.colors.error }}>*</Text> : null}
        </ThemedText>
      </Row>

      <Pressable
        onPress={disabled ? undefined : onPress}
        style={({ pressed }) => [
          formFieldStyles.trigger,
          {
            backgroundColor: disabled ? tokens.colors.surface : tokens.colors.surfaceSubtle,
            borderColor: tokens.colors.border,
            opacity: disabled ? 0.6 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <Row align="center" justify="space-between" style={{ width: '100%' }}>
          <Row align="center" gap="sm" style={{ flex: 1, paddingRight: 8 }}>
            {leftIcon ? (
              <Icon name={leftIcon} size={18} color={tokens.colors.primary} />
            ) : null}
            <ThemedText
              variant="body"
              numberOfLines={1}
              style={{
                color: valueLabel ? tokens.colors.text : tokens.colors.textMuted,
                fontWeight: valueLabel ? '600' : '400',
                fontSize: 14,
              }}
            >
              {valueLabel || placeholder}
            </ThemedText>
          </Row>
          {!disabled ? (
            <Icon name="chevron_right" size={18} color={tokens.colors.textMuted} />
          ) : null}
        </Row>
      </Pressable>
    </View>
  );
}

interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  icon: IconName;
  iconColor?: string;
  isExpanded: boolean;
  onToggle: () => void;
  badge?: string;
  children: React.ReactNode;
}

function CollapsibleSection({
  title,
  subtitle,
  icon,
  iconColor,
  isExpanded,
  onToggle,
  badge,
  children,
}: CollapsibleSectionProps) {
  const { tokens } = useTheme();

  return (
    <Card
      variant="elevated"
      padding="none"
      style={[
        styles.sectionCard,
        {
          backgroundColor: tokens.colors.card,
          borderColor: isExpanded ? tokens.colors.border : tokens.colors.borderLight,
        },
      ]}
    >
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [
          styles.sectionHeaderPressable,
          {
            backgroundColor: pressed ? tokens.colors.surfaceSubtle : 'transparent',
            borderBottomWidth: isExpanded ? 1 : 0,
            borderBottomColor: tokens.colors.borderLight,
          },
        ]}
      >
        <Row justify="space-between" align="center" style={{ width: '100%' }}>
          <Row align="center" gap="sm" style={{ flex: 1, paddingRight: 8 }}>
            <View
              style={[
                styles.sectionIconBadge,
                { backgroundColor: tokens.colors.primaryLight },
              ]}
            >
              <Icon name={icon} size={18} color={iconColor || tokens.colors.primary} />
            </View>
            <Stack gap="none" style={{ flex: 1 }}>
              <Row align="center" gap="xs">
                <ThemedText variant="header" style={styles.sectionHeading}>
                  {title}
                </ThemedText>
                {badge ? <Badge label={badge} variant="info" /> : null}
              </Row>
              {subtitle ? (
                <ThemedText
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: tokens.colors.textMuted, fontSize: 11, marginTop: 1 }}
                >
                  {subtitle}
                </ThemedText>
              ) : null}
            </Stack>
          </Row>

          <View
            style={[
              styles.chevronCircle,
              {
                backgroundColor: tokens.colors.surfaceSubtle,
                borderColor: tokens.colors.borderLight,
              },
            ]}
          >
            <Icon
              name="chevron_right"
              size={18}
              color={tokens.colors.textMuted}
              style={{
                transform: [{ rotate: isExpanded ? '-90deg' : '90deg' }],
              }}
            />
          </View>
        </Row>
      </Pressable>

      {isExpanded ? (
        <View style={styles.sectionBody}>
          <Stack gap="md">{children}</Stack>
        </View>
      ) : null}
    </Card>
  );
}

export function AddEmployeeScreen() {
  const router = useRouter();
  const { tokens } = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const authUser = useSelector(selectAuthUser);
  const myRank = useSelector(selectRoleRank);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const isHrOrAdmin = useSelector(selectIsHrOrAdmin);

  const targetId = params.id ? Number(params.id) : undefined;
  const isEditMode = Boolean(targetId);
  const isEditingSelf = Boolean(authUser?.id && targetId === authUser.id);

  // Queries & Mutations
  const { data: employeeData, isLoading: isEmpLoading, refetch: refetchEmployee } =
    useGetEmployeeByIdQuery(targetId as number, { skip: !isEditMode || !targetId });
  const { data: myProfile, refetch: refetchProfile } = useGetEmployeeProfileQuery(undefined, {
    skip: Boolean(!isEditMode || (targetId && targetId !== authUser?.id)),
  });

  const empRecord = employeeData || (isEditingSelf ? myProfile : null);

  const canManageOrg = Boolean(
    !isEditMode ||
    (!isEditingSelf && (isSuperAdmin || (isHrOrAdmin && myRank > getRoleRank(empRecord?.role || 'employee')))) ||
    isSuperAdmin
  );

  // Collapsible Sections
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    org: true,
    address: isEditMode,
    kyc: false,
    emergency: isEditMode,
    bank: isEditMode,
    salary: false,
  });

  const toggleSection = (key: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  // Field refs
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const emailRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const companyEmailRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const phoneRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const customRelationRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const customBankRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);

  // Queries & Mutations
  const { data: departments = [] } = useGetDepartmentsQuery();
  const { data: companyZones = [] } = useGetCompanyZonesQuery();
  const [createEmployee, { isLoading: isCreating }] = useCreateEmployeeMutation();
  const [updateEmployee, { isLoading: isUpdating }] = useUpdateEmployeeMutation();
  const [uploadAvatar, { isLoading: isUploadingAvatar }] = useUploadEmployeeAvatarMutation();
  const [selectedPhoto, setSelectedPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);

  const handlePickPhoto = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showAppAlert(
          'Permission Required',
          'Please allow access to your photo library to select a profile picture.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setSelectedPhoto(result.assets[0]);
      }
    } catch (e) {
      console.warn('Failed to pick photo:', e);
    }
  };

  const handleTakePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        showAppAlert(
          'Permission Required',
          'Please allow camera access to take a profile picture.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setSelectedPhoto(result.assets[0]);
      }
    } catch (e) {
      console.warn('Failed to take photo:', e);
    }
  };

  const handlePhotoMenu = () => {
    if (Platform.OS === 'web') {
      handlePickPhoto();
      return;
    }

    showAppAlert('Profile Picture', 'Choose an option to set the staff photo', [
      { text: 'Choose from Gallery', onPress: handlePickPhoto },
      { text: 'Take Photo', onPress: handleTakePhoto },
      ...(selectedPhoto
        ? [
            {
              text: 'Remove Photo',
              style: 'destructive' as const,
              onPress: () => setSelectedPhoto(null),
            },
          ]
        : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const createPhotoFormData = async (asset: ImagePicker.ImagePickerAsset): Promise<FormData> => {
    const formData = new FormData();
    const filename = asset.fileName || asset.uri.split('/').pop() || 'avatar.jpg';
    const type = asset.mimeType || 'image/jpeg';

    if (Platform.OS === 'web') {
      const res = await fetch(asset.uri);
      const blob = await res.blob();
      formData.append('photo', blob, filename);
    } else {
      formData.append('photo', {
        uri: asset.uri,
        name: filename,
        type,
      } as any);
    }
    return formData;
  };

  const assignableRoles = useMemo(
    () => ALL_ROLES.filter((r) => isSuperAdmin || getRoleRank(r) < myRank),
    [myRank, isSuperAdmin]
  );

  // 1. Identity & Contact
  const [name, setName] = useState('');
  const [gender, setGender] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // 2. Address
  const [homeAddress, setHomeAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');

  // 3. Organization & Policy
  const [deptId, setDeptId] = useState<number | undefined>(undefined);
  const [designationId, setDesignationId] = useState<number | undefined>(undefined);
  const [role, setRole] = useState('employee');
  const [zoneId, setZoneId] = useState<number | undefined>(undefined);
  const [joiningDate, setJoiningDate] = useState(getLocalIsoDate());
  const [qualification, setQualification] = useState('');
  const [experience, setExperience] = useState('');
  const [hrZoneScope, setHrZoneScope] = useState<'all' | 'zone_only'>('all');
  const [isGeofenceExempt, setIsGeofenceExempt] = useState(false);

  // 4. KYC
  const [aadharNumber, setAadharNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [uanNumber, setUanNumber] = useState('');

  // 5. Emergency Contact
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');
  const [customRelation, setCustomRelation] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');

  // 6. Bank Details
  const [bankName, setBankName] = useState('');
  const [customBankName, setCustomBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  // 7. Salary
  const [baseSalary, setBaseSalary] = useState('');
  const [hra, setHra] = useState('');
  const [customAllowances, setCustomAllowances] = useState('');
  const [pfDeduction, setPfDeduction] = useState('');
  const [taxDeduction, setTaxDeduction] = useState('');

  // Active Picker Modal State
  const [activePicker, setActivePicker] = useState<
    'gender' | 'dept' | 'designation' | 'role' | 'zone' | 'relation' | 'bank' | null
  >(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  // Populate from record when in Edit Mode
  useEffect(() => {
    if (isEditMode && empRecord) {
      setName(empRecord.name || '');
      setGender(empRecord.gender || '');
      setPersonalEmail(empRecord.personal_email || empRecord.email || '');
      setCompanyEmail(empRecord.company_email || '');
      const rawPhone = (empRecord.phone_number || '').replace(/^\+91/, '').trim();
      setPhone(rawPhone);

      setHomeAddress(empRecord.home_address || '');
      setCity(empRecord.city || '');
      setState(empRecord.state || '');

      setDeptId(empRecord.department_id || undefined);
      setDesignationId(empRecord.designation_id || undefined);
      setRole(empRecord.role || 'employee');
      setZoneId(empRecord.zone_id || undefined);
      setJoiningDate(empRecord.joining_date ? String(empRecord.joining_date) : getLocalIsoDate());
      setQualification(empRecord.qualification || '');
      setExperience(empRecord.experience || '');
      setHrZoneScope(empRecord.hr_zone_scope === 'zone_only' ? 'zone_only' : 'all');
      setIsGeofenceExempt(Boolean(empRecord.is_geofence_exempt));

      setAadharNumber(empRecord.aadhar_number || '');
      setPanNumber(empRecord.pan_number || '');
      setUanNumber(empRecord.uan_number || '');

      setEmergencyName(empRecord.emergency_contact_name || '');
      const rel = empRecord.emergency_contact_relation || '';
      if (RELATIONSHIP_OPTIONS.some((o) => o.value === rel && rel !== 'Other')) {
        setEmergencyRelation(rel);
        setCustomRelation('');
      } else if (rel) {
        setEmergencyRelation('Other');
        setCustomRelation(rel);
      } else {
        setEmergencyRelation('');
        setCustomRelation('');
      }

      const rawEmerPhone = (empRecord.emergency_contact || '').replace(/^\+91/, '').trim();
      setEmergencyPhone(rawEmerPhone);

      const bName = empRecord.bank_name || '';
      if (BANK_OPTIONS.some((o) => o.value === bName && bName !== 'Other')) {
        setBankName(bName);
        setCustomBankName('');
      } else if (bName) {
        setBankName('Other');
        setCustomBankName(bName);
      } else {
        setBankName('');
        setCustomBankName('');
      }

      setAccountNumber(empRecord.account_number || '');
      setIfscCode(empRecord.ifsc_code || '');

      if (empRecord.base_salary !== undefined) setBaseSalary(String(empRecord.base_salary));
      if (empRecord.hra !== undefined) setHra(String(empRecord.hra));
      if (empRecord.custom_allowances !== undefined) setCustomAllowances(String(empRecord.custom_allowances));
      if (empRecord.pf_deduction !== undefined) setPfDeduction(String(empRecord.pf_deduction));
      if (empRecord.tax_deduction !== undefined) setTaxDeduction(String(empRecord.tax_deduction));
    }
  }, [isEditMode, empRecord]);

  const existingAvatarUri = useMemo(() => {
    if (selectedPhoto) return selectedPhoto.uri;
    const url = empRecord?.avatar_url;
    if (!url) return null;
    if (url.startsWith('http')) return url;
    const baseUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    return `${baseUrl}${url.startsWith('/') ? '' : '/'}${url}`;
  }, [selectedPhoto, empRecord?.avatar_url]);

  // Department designations mapping
  const selectedDept = useMemo(
    () => departments.find((d) => d.id === deptId),
    [departments, deptId]
  );
  const availableDesignations = selectedDept?.designations ?? [];

  // Options formatting
  const departmentOptions: SelectOption[] = useMemo(() => {
    const list: SelectOption[] = [
      { label: 'Unassigned', value: 0, subtitle: 'Not bound to a specific department' },
    ];
    departments.forEach((d) => {
      list.push({
        label: d.name,
        value: d.id,
        badge: d.code,
      });
    });
    return list;
  }, [departments]);

  const designationOptions: SelectOption[] = useMemo(() => {
    const list: SelectOption[] = [
      { label: 'Unassigned', value: 0, subtitle: 'No specific designation' },
    ];
    if (selectedDept) {
      availableDesignations.forEach((des) => {
        list.push({
          label: des.title,
          value: des.id,
          badge: selectedDept?.name,
        });
      });
    } else {
      departments.forEach((d) => {
        d.designations?.forEach((des) => {
          list.push({
            label: des.title,
            value: des.id,
            badge: d.name,
            subtitle: `Department: ${d.name}`,
          });
        });
      });
    }
    return list;
  }, [availableDesignations, selectedDept, departments]);

  const roleOptions: SelectOption[] = useMemo(() => {
    return assignableRoles.map((r) => ({
      label: formatRoleLabel(r),
      value: r,
    }));
  }, [assignableRoles]);

  const zoneOptions: SelectOption[] = useMemo(() => {
    const list: SelectOption[] = [
      { label: 'Universal (All Zones)', value: 0 },
    ];
    companyZones.forEach((z) => {
      list.push({
        label: z.name,
        value: z.id,
        badge: z.code,
      });
    });
    return list;
  }, [companyZones]);

  // Salary Calculation
  const salaryCalc = useMemo(() => {
    const base = Number(baseSalary) || 0;
    const h = Number(hra) || 0;
    const allow = Number(customAllowances) || 0;
    const pf = Number(pfDeduction) || 0;
    const tax = Number(taxDeduction) || 0;
    const gross = base + h + allow;
    const totalDeductions = pf + tax;
    const net = Math.max(0, gross - totalDeductions);
    return { gross, totalDeductions, net };
  }, [baseSalary, hra, customAllowances, pfDeduction, taxDeduction]);

  const validateForm = (): boolean => {
    setFormError(null);
    const cleanName = name.trim();
    const cleanPersonalEmail = personalEmail.trim().toLowerCase();
    const cleanCompanyEmail = companyEmail.trim().toLowerCase();

    if (!cleanName) {
      setFormError("Please enter the employee's full name.");
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return false;
    }
    if (!cleanPersonalEmail || !cleanPersonalEmail.includes('@')) {
      setFormError('Please enter a valid personal email address.');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return false;
    }
    if (cleanCompanyEmail && !cleanCompanyEmail.includes('@')) {
      setFormError('Company work email format is invalid.');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return false;
    }
    if (!isEditMode) {
      if (!password) {
        setFormError('Please configure an initial sign-in password.');
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        return false;
      }
      const passwordErr = validatePasswordStrength(password);
      if (passwordErr) {
        setFormError(passwordErr);
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        return false;
      }
    } else if (password) {
      const passwordErr = validatePasswordStrength(password);
      if (passwordErr) {
        setFormError(passwordErr);
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        return false;
      }
    }
    if (phone.trim() && phone.trim().length !== 10) {
      setFormError('Phone number must be exactly 10 digits.');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return false;
    }
    if (emergencyPhone.trim() && emergencyPhone.trim().length !== 10) {
      setFormError('Emergency phone number must be exactly 10 digits.');
      setExpandedSections((prev) => ({ ...prev, emergency: true }));
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!validateForm()) {
      return;
    }

    const cleanName = name.trim();
    const cleanPersonalEmail = personalEmail.trim().toLowerCase();
    const cleanCompanyEmail = companyEmail.trim().toLowerCase();

    const effectiveBank =
      bankName === 'Other'
        ? customBankName.trim() || 'Other'
        : bankName.trim() || undefined;

    const effectiveRelation =
      emergencyRelation === 'Other'
        ? customRelation.trim() || 'Other'
        : emergencyRelation.trim() || undefined;

    try {
      if (isEditMode && targetId) {
        const updatePayload: any = {
          name: cleanName,
          personal_email: cleanPersonalEmail,
          company_email: cleanCompanyEmail || undefined,
          phone_number: phone.trim()
            ? (phone.trim().startsWith('+91') ? phone.trim() : `+91 ${phone.trim()}`)
            : undefined,
          gender: gender || undefined,
          home_address: homeAddress.trim() || undefined,
          city: city.trim() || undefined,
          state: state.trim() || undefined,
          country: 'India',
          qualification: qualification.trim() || undefined,
          experience: experience.trim() || undefined,
          aadhar_number: aadharNumber.trim() || undefined,
          pan_number: panNumber.trim().toUpperCase() || undefined,
          uan_number: uanNumber.trim() || undefined,
          emergency_contact_name: emergencyName.trim() || undefined,
          emergency_contact_relation: effectiveRelation,
          emergency_contact_phone: emergencyPhone.trim()
            ? (emergencyPhone.trim().startsWith('+91') ? emergencyPhone.trim() : `+91 ${emergencyPhone.trim()}`)
            : undefined,
          bank_name: effectiveBank,
          account_number: accountNumber.trim() || undefined,
          ifsc_code: ifscCode.trim().toUpperCase() || undefined,
        };

        if (password && !validatePasswordStrength(password)) {
          updatePayload.password = password;
        }

        if (canManageOrg) {
          updatePayload.department_id = deptId && deptId > 0 ? deptId : undefined;
          updatePayload.designation_id = designationId && designationId > 0 ? designationId : undefined;
          updatePayload.role = role;
          updatePayload.zone_id = zoneId && zoneId > 0 ? zoneId : undefined;
          updatePayload.joining_date = joiningDate || undefined;
          updatePayload.hr_zone_scope = role === 'hr' || role === 'hr_admin' ? hrZoneScope : undefined;
          updatePayload.is_geofence_exempt = isGeofenceExempt;
          updatePayload.base_salary = baseSalary ? Number(baseSalary) || 0 : 0;
          updatePayload.hra = hra ? Number(hra) || 0 : 0;
          updatePayload.custom_allowances = customAllowances ? Number(customAllowances) || 0 : 0;
          updatePayload.pf_deduction = pfDeduction ? Number(pfDeduction) || 0 : 0;
          updatePayload.tax_deduction = taxDeduction ? Number(taxDeduction) || 0 : 0;
        }

        await updateEmployee({ empId: targetId, data: updatePayload }).unwrap();

        if (selectedPhoto) {
          try {
            const photoFormData = await createPhotoFormData(selectedPhoto);
            await uploadAvatar({ empId: targetId, formData: photoFormData }).unwrap();
          } catch (avatarErr) {
            console.warn('Avatar upload failed:', avatarErr);
          }
        }

        showAppAlert(
          'Profile Updated',
          `${cleanName}'s profile has been successfully updated.`,
          [
            {
              text: 'Done',
              onPress: () => {
                try {
                  if (employeeData) refetchEmployee?.();
                } catch {
                  // Ignore if query was not started
                }
                try {
                  if (myProfile) refetchProfile?.();
                } catch {
                  // Ignore if query was not started
                }
                router.back();
              },
            },
          ]
        );
      } else {
        const created = await createEmployee({
          name: cleanName,
          email: cleanPersonalEmail,
          personal_email: cleanPersonalEmail,
          company_email: cleanCompanyEmail || undefined,
          password,
          role,
          department_id: deptId && deptId > 0 ? deptId : undefined,
          designation_id: designationId && designationId > 0 ? designationId : undefined,
          zone_id: zoneId && zoneId > 0 ? zoneId : undefined,
          hr_zone_scope: role === 'hr' || role === 'hr_admin' ? hrZoneScope : undefined,
          joining_date: joiningDate || undefined,
          is_geofence_exempt: isGeofenceExempt,

          // Personal
          phone_number: phone.trim()
            ? (phone.trim().startsWith('+91') ? phone.trim() : `+91 ${phone.trim()}`)
            : undefined,
          gender: gender || undefined,
          qualification: qualification.trim() || undefined,
          experience: experience.trim() || undefined,

          // Address
          home_address: homeAddress.trim() || undefined,
          city: city.trim() || undefined,
          state: state.trim() || undefined,
          country: 'India',

          // KYC
          aadhar_number: aadharNumber.trim() || undefined,
          pan_number: panNumber.trim().toUpperCase() || undefined,
          uan_number: uanNumber.trim() || undefined,

          // Emergency
          emergency_contact_name: emergencyName.trim() || undefined,
          emergency_contact_relation: effectiveRelation,
          emergency_contact_phone: emergencyPhone.trim()
            ? (emergencyPhone.trim().startsWith('+91') ? emergencyPhone.trim() : `+91 ${emergencyPhone.trim()}`)
            : undefined,

          // Bank
          bank_name: effectiveBank,
          account_number: accountNumber.trim() || undefined,
          ifsc_code: ifscCode.trim().toUpperCase() || undefined,

          // Salary Breakdown
          base_salary: baseSalary ? Number(baseSalary) || 0 : 0,
          hra: hra ? Number(hra) || 0 : 0,
          custom_allowances: customAllowances ? Number(customAllowances) || 0 : 0,
          pf_deduction: pfDeduction ? Number(pfDeduction) || 0 : 0,
          tax_deduction: taxDeduction ? Number(taxDeduction) || 0 : 0,
        }).unwrap();

        if (selectedPhoto) {
          try {
            const photoFormData = await createPhotoFormData(selectedPhoto);
            await uploadAvatar({ empId: created.id, formData: photoFormData }).unwrap();
          } catch (avatarErr) {
            console.warn('Avatar upload failed, but employee was created:', avatarErr);
          }
        }

        showAppAlert(
          'Staff Onboarded',
          `${cleanName} has been successfully added to the staff directory.`,
          [
            {
              text: 'Go to Directory',
              onPress: () => router.back(),
            },
          ]
        );
      }
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      const msg =
        error.data?.detail || (isEditMode ? 'Failed to update profile.' : 'Unable to complete onboarding. Please verify your inputs.');
      setFormError(msg);
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const isFormBusy = isCreating || isUpdating || isUploadingAvatar;

  if (isEditMode && isEmpLoading && !empRecord) {
    return (
      <Screen scrollable hasHeader>
        <Stack gap="lg" style={{ paddingVertical: 20 }}>
          <Skeleton height={140} borderRadius={16} />
          <Skeleton height={200} borderRadius={16} />
          <Skeleton height={200} borderRadius={16} />
        </Stack>
      </Screen>
    );
  }

  return (
    <Screen
      scrollable
      hasHeader
      scrollViewRef={scrollViewRef}
      style={{ backgroundColor: tokens.colors.background }}
      overlay={
        <FloatingAlert
          message={formError}
          variant="error"
          duration={3500}
          onDismiss={() => setFormError(null)}
        />
      }
    >
      <Stack gap="md" style={styles.container}>

        {/* ============================================================= */}
        {/* SECTION 1: IDENTITY & CONTACT (Always Open, No Chevron)       */}
        {/* ============================================================= */}
        <Card
          variant="elevated"
          padding="md"
          style={[
            styles.sectionCard,
            { backgroundColor: tokens.colors.card, borderColor: tokens.colors.borderLight },
          ]}
        >
          <Stack gap="md">
            <Row align="center" gap="sm">
              <View
                style={[
                  styles.sectionIconBadge,
                  { backgroundColor: tokens.colors.primaryLight },
                ]}
              >
                <Icon name="person" size={18} color={tokens.colors.primary} />
              </View>
              <ThemedText variant="header" style={styles.sectionHeading}>
                Identity & Contact
              </ThemedText>
            </Row>

            {/* Profile Photo Uploader */}
            <View style={styles.avatarSection}>
              <Pressable
                onPress={handlePhotoMenu}
                style={({ pressed }) => [
                  styles.avatarWrapper,
                  {
                    borderColor:
                      selectedPhoto || existingAvatarUri
                        ? tokens.colors.primary
                        : tokens.colors.border,
                    backgroundColor: tokens.colors.surfaceSubtle,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                {selectedPhoto ? (
                  <Image source={{ uri: selectedPhoto.uri }} style={styles.avatarImage} />
                ) : existingAvatarUri ? (
                  <Image source={{ uri: existingAvatarUri }} style={styles.avatarImage} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    {name.trim() ? (
                      <Text
                        style={[
                          styles.avatarInitials,
                          { color: tokens.colors.primaryDark },
                        ]}
                      >
                        {name
                          .trim()
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((n) => n[0])
                          .join('')
                          .toUpperCase()}
                      </Text>
                    ) : (
                      <Icon name="person" size={38} color={tokens.colors.textMuted} />
                    )}
                  </View>
                )}

                {/* Camera Badge Overlay */}
                <View
                  style={[
                    styles.avatarBadge,
                    {
                      backgroundColor:
                        selectedPhoto || existingAvatarUri
                          ? tokens.colors.primary
                          : tokens.colors.card,
                      borderColor: tokens.colors.card,
                    },
                  ]}
                >
                  <Icon
                    name={selectedPhoto || existingAvatarUri ? 'edit' : 'photo_camera'}
                    size={14}
                    color={selectedPhoto || existingAvatarUri ? '#FFFFFF' : tokens.colors.primary}
                  />
                </View>
              </Pressable>

              <Row gap="xs" align="center" style={{ marginTop: 8 }}>
                <Button
                  title={selectedPhoto || existingAvatarUri ? 'Change Photo' : 'Add Photo'}
                  size="sm"
                  variant="outline"
                  icon="photo_camera"
                  onPress={handlePhotoMenu}
                />
                {selectedPhoto ? (
                  <Button
                    title="Remove"
                    size="sm"
                    variant="ghost"
                    icon="delete"
                    onPress={() => setSelectedPhoto(null)}
                  />
                ) : null}
              </Row>
            </View>

            <TextInput
              label="Full Name *"
              placeholder="e.g. John Doe"
              value={name}
              onChangeText={setName}
              leftIcon="person"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => emailRef.current?.focus()}
            />

            <FormSelectField
              label="Gender"
              valueLabel={gender || undefined}
              placeholder="Select Gender"
              leftIcon="person"
              onPress={() => setActivePicker('gender')}
            />

            <TextInput
              ref={emailRef}
              label="Personal Email Address *"
              placeholder="name@personal.com"
              value={personalEmail}
              onChangeText={setPersonalEmail}
              leftIcon="mail"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => companyEmailRef.current?.focus()}
            />

            <TextInput
              ref={companyEmailRef}
              label="Company Work Email (Optional)"
              placeholder="name@company.com"
              value={companyEmail}
              onChangeText={setCompanyEmail}
              leftIcon="domain"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => phoneRef.current?.focus()}
            />

            <TextInput
              ref={phoneRef}
              label="Phone Number"
              prefix="+91"
              placeholder="9876543210"
              value={phone}
              onChangeText={(val) => setPhone(val.replace(/\D/g, '').slice(0, 10))}
              leftIcon="call"
              keyboardType="numeric"
              maxLength={10}
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passwordRef.current?.focus()}
            />

            <TextInput
              ref={passwordRef}
              label={isEditMode ? 'New Password (Optional)' : 'Initial Password *'}
              placeholder={isEditMode ? 'Leave blank to keep unchanged' : 'Min 8 chars (A-Z, a-z, 0-9, special)'}
              value={password}
              onChangeText={setPassword}
              leftIcon="lock"
              secureTextEntry
              returnKeyType="done"
              error={password.length > 0 ? (validatePasswordStrength(password) ?? undefined) : undefined}
              helperText="Min 8 characters with uppercase, lowercase, a number, and a special character."
            />
          </Stack>
        </Card>

        {/* ============================================================= */}
        {/* SECTION 2: ROLE & DEPARTMENT (Collapsible with Chevron)       */}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Role & Department"
          subtitle={`${formatRoleLabel(role)}${selectedDept ? ` • ${selectedDept.name}` : ''}`}
          icon="corporate_fare"
          isExpanded={Boolean(expandedSections.org)}
          onToggle={() => toggleSection('org')}
        >
          {!canManageOrg ? (
            <View
              style={[
                styles.policyBox,
                {
                  backgroundColor: tokens.colors.surfaceSubtle,
                  borderColor: tokens.colors.border,
                  marginBottom: 8,
                },
              ]}
            >
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                Organizational assignments (Department, Designation, and Role) are managed by HR and Administrators.
              </ThemedText>
            </View>
          ) : null}

          <FormSelectField
            label="System Access Role *"
            required
            disabled={!canManageOrg}
            valueLabel={formatRoleLabel(role)}
            leftIcon="shield"
            onPress={() => setActivePicker('role')}
          />

          <FormSelectField
            label="Department"
            disabled={!canManageOrg}
            valueLabel={selectedDept?.name}
            placeholder="Select Department"
            leftIcon="corporate_fare"
            onPress={() => setActivePicker('dept')}
          />

          <FormSelectField
            label="Job Designation"
            disabled={!canManageOrg}
            valueLabel={
              (selectedDept
                ? availableDesignations.find((d) => d.id === designationId)?.title
                : departments
                    .flatMap((d) => d.designations || [])
                    .find((d) => d.id === designationId)?.title) || undefined
            }
            placeholder="Select Designation"
            leftIcon="corporate_fare"
            onPress={() => setActivePicker('designation')}
          />

          <FormSelectField
            label="Operating Zone"
            disabled={!canManageOrg}
            valueLabel={
              companyZones.find((z) => z.id === zoneId)?.name || 'Universal (All Zones)'
            }
            leftIcon="domain"
            onPress={() => setActivePicker('zone')}
          />

          <FormSelectField
            label="Joining Date"
            disabled={!canManageOrg}
            valueLabel={`${formatDate(joiningDate)} (${joiningDate})`}
            leftIcon="calendar_today"
            onPress={() => setIsDatePickerOpen(true)}
          />

          {/* HR Zone Scope (if HR / HR Admin) */}
          {(role === 'hr' || role === 'hr_admin') && canManageOrg ? (
            <Stack gap="xs" style={styles.policyBox}>
              <ThemedText variant="caption" style={{ fontWeight: '700' }}>
                HR ZONE ACCESS SCOPE
              </ThemedText>
              <SegmentedControl
                options={[
                  { label: 'All Zones (Global)', value: 'all' },
                  { label: 'Assigned Zone Only', value: 'zone_only' },
                ]}
                value={hrZoneScope}
                onChange={(val) => setHrZoneScope(val as 'all' | 'zone_only')}
              />
            </Stack>
          ) : null}

          {/* Geofence Exemption Switch */}
          {canManageOrg ? (
            <Row justify="space-between" align="center" style={styles.switchRow}>
              <Stack gap="none" style={{ flex: 1, paddingRight: 10 }}>
                <ThemedText variant="body" style={{ fontWeight: '600', fontSize: 13 }}>
                  Geofence Exemption
                </ThemedText>
                <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                  Allow punch in/out from any location (Remote / Field Staff)
                </ThemedText>
              </Stack>
              <Switch
                value={isGeofenceExempt}
                onValueChange={setIsGeofenceExempt}
                trackColor={{ false: tokens.colors.border, true: tokens.colors.primary }}
              />
            </Row>
          ) : null}
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* SECTION 3: ADDRESS & BACKGROUND (Collapsible with Chevron)    */}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Address & Background"
          subtitle={
            city || state
              ? `${city ? `${city}, ` : ''}${state}`
              : 'Residential address & qualifications'
          }
          icon="pin_drop"
          isExpanded={Boolean(expandedSections.address)}
          onToggle={() => toggleSection('address')}
        >
          <TextInput
            label="Street Address"
            placeholder="House / Flat No, Street, Area"
            value={homeAddress}
            onChangeText={setHomeAddress}
            leftIcon="pin_drop"
          />

          <Row gap="sm">
            <View style={{ flex: 1 }}>
              <TextInput
                label="City"
                placeholder="e.g. Mumbai"
                value={city}
                onChangeText={setCity}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextInput
                label="State"
                placeholder="e.g. Maharashtra"
                value={state}
                onChangeText={setState}
              />
            </View>
          </Row>

          {/* Qualification & Experience */}
          <Stack gap="xs">
            <TextInput
              label="Qualification"
              placeholder="e.g. B.Tech Computer Science"
              value={qualification}
              onChangeText={setQualification}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillsRow}
            >
              {QUALIFICATION_SUGGESTIONS.map((q) => (
                <Chip
                  key={q}
                  label={q}
                  selected={qualification === q}
                  onPress={() => setQualification(qualification === q ? '' : q)}
                />
              ))}
            </ScrollView>
          </Stack>

          <Stack gap="xs">
            <TextInput
              label="Prior Experience"
              placeholder="e.g. 3 Years"
              value={experience}
              onChangeText={setExperience}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillsRow}
            >
              {EXPERIENCE_SUGGESTIONS.map((exp) => (
                <Chip
                  key={exp}
                  label={exp}
                  selected={experience === exp}
                  onPress={() => setExperience(experience === exp ? '' : exp)}
                />
              ))}
            </ScrollView>
          </Stack>
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* SECTION 4: STATUTORY IDENTIFICATION (Collapsible with Chevron)*/}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Statutory Identification (KYC)"
          subtitle={
            aadharNumber || panNumber
              ? 'Government ID numbers entered'
              : 'Aadhaar, PAN & PF/UAN numbers'
          }
          icon="description"
          isExpanded={Boolean(expandedSections.kyc)}
          onToggle={() => toggleSection('kyc')}
        >
          <TextInput
            label="Aadhaar Card Number"
            placeholder="12-digit Aadhaar UID"
            value={aadharNumber}
            onChangeText={setAadharNumber}
            keyboardType="numeric"
            maxLength={12}
            leftIcon="description"
          />

          <TextInput
            label="PAN Card Number"
            placeholder="10-digit PAN (e.g. ABCDE1234F)"
            value={panNumber}
            onChangeText={(val) => setPanNumber(val.toUpperCase())}
            autoCapitalize="characters"
            maxLength={10}
            leftIcon="description"
          />

          <TextInput
            label="PF / UAN Number"
            placeholder="12-digit PF / UAN"
            value={uanNumber}
            onChangeText={setUanNumber}
            keyboardType="numeric"
            maxLength={12}
            leftIcon="description"
          />
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* SECTION 5: EMERGENCY CONTACT (Collapsible with Chevron)       */}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Emergency Contact"
          subtitle={
            emergencyName
              ? `${emergencyName} (${emergencyRelation || 'Contact'})`
              : 'Designated emergency contact person'
          }
          icon="call"
          isExpanded={Boolean(expandedSections.emergency)}
          onToggle={() => toggleSection('emergency')}
        >
          <TextInput
            label="Contact Person Name"
            placeholder="e.g. Jane Doe"
            value={emergencyName}
            onChangeText={setEmergencyName}
            leftIcon="person"
          />

          <FormSelectField
            label="Relationship"
            valueLabel={
              emergencyRelation
                ? emergencyRelation === 'Other'
                  ? customRelation
                    ? `Other (${customRelation})`
                    : 'Other'
                  : emergencyRelation
                : undefined
            }
            placeholder="Select Relationship"
            leftIcon="person"
            onPress={() => setActivePicker('relation')}
          />

          {emergencyRelation === 'Other' ? (
            <TextInput
              ref={customRelationRef}
              label="Specify Relationship"
              placeholder="e.g. Guardian, Uncle"
              value={customRelation}
              onChangeText={setCustomRelation}
              leftIcon="person"
            />
          ) : null}

          <TextInput
            label="Emergency Phone Number"
            prefix="+91"
            placeholder="9876543210"
            value={emergencyPhone}
            onChangeText={(val) => setEmergencyPhone(val.replace(/\D/g, '').slice(0, 10))}
            keyboardType="numeric"
            maxLength={10}
            leftIcon="call"
          />
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* SECTION 6: BANK DETAILS (Collapsible with Chevron)            */}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Bank Details"
          subtitle={
            bankName
              ? bankName === 'Other'
                ? customBankName || 'Other'
                : bankName
              : 'Salary disbursement account'
          }
          icon="payments"
          isExpanded={Boolean(expandedSections.bank)}
          onToggle={() => toggleSection('bank')}
        >
          <FormSelectField
            label="Bank Name"
            valueLabel={
              bankName
                ? bankName === 'Other'
                  ? customBankName
                    ? `Other (${customBankName})`
                    : 'Other'
                  : bankName
                : undefined
            }
            placeholder="Select Bank"
            leftIcon="domain"
            onPress={() => setActivePicker('bank')}
          />

          {bankName === 'Other' ? (
            <TextInput
              ref={customBankRef}
              label="Specify Bank Name"
              placeholder="e.g. Canara Bank, Federal Bank"
              value={customBankName}
              onChangeText={setCustomBankName}
              leftIcon="domain"
            />
          ) : null}

          <TextInput
            label="Bank Account Number"
            placeholder="e.g. 50100012345678"
            value={accountNumber}
            onChangeText={setAccountNumber}
            keyboardType="numeric"
            leftIcon="receipt_long"
          />

          <TextInput
            label="IFSC Code"
            placeholder="e.g. HDFC0001234"
            value={ifscCode}
            onChangeText={(val) => setIfscCode(val.toUpperCase())}
            autoCapitalize="characters"
            maxLength={11}
            leftIcon="payments"
          />
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* SECTION 7: MONTHLY SALARY STRUCTURE (Collapsible with Chevron)*/}
        {/* ============================================================= */}
        <CollapsibleSection
          title="Monthly Salary Structure"
          subtitle={
            salaryCalc.gross > 0
              ? `Gross: ₹${salaryCalc.gross.toLocaleString('en-IN')} / mo`
              : 'Fixed earnings breakdown & deductions'
          }
          icon="payments"
          isExpanded={Boolean(expandedSections.salary)}
          onToggle={() => toggleSection('salary')}
        >
          {canManageOrg ? (
            <>
              <TextInput
                label="Basic Pay (₹)"
                placeholder="e.g. 50000"
                value={baseSalary}
                onChangeText={setBaseSalary}
                keyboardType="numeric"
                leftIcon="payments"
              />

              <Row gap="sm">
                <View style={{ flex: 1 }}>
                  <TextInput
                    label="HRA (₹)"
                    placeholder="e.g. 20000"
                    value={hra}
                    onChangeText={setHra}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TextInput
                    label="Allowances (₹)"
                    placeholder="e.g. 5000"
                    value={customAllowances}
                    onChangeText={setCustomAllowances}
                    keyboardType="numeric"
                  />
                </View>
              </Row>

              <Row gap="sm">
                <View style={{ flex: 1 }}>
                  <TextInput
                    label="PF Deduction (₹)"
                    placeholder="e.g. 1800"
                    value={pfDeduction}
                    onChangeText={setPfDeduction}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TextInput
                    label="Tax / TDS (₹)"
                    placeholder="e.g. 2500"
                    value={taxDeduction}
                    onChangeText={setTaxDeduction}
                    keyboardType="numeric"
                  />
                </View>
              </Row>
            </>
          ) : null}

          {/* Net Take-Home Calculation */}
          <View
            style={[
              styles.takeHomeCard,
              {
                backgroundColor: tokens.colors.primaryLight,
                borderColor: tokens.colors.primaryBorder,
              },
            ]}
          >
            <Row justify="space-between" align="center">
              <ThemedText
                variant="caption"
                style={{ fontWeight: '700', color: tokens.colors.primaryDark }}
              >
                ESTIMATED NET PAY
              </ThemedText>
              <ThemedText
                variant="header"
                style={{ color: tokens.colors.primaryDark, fontSize: 18 }}
              >
                ₹{salaryCalc.net.toLocaleString('en-IN')} / mo
              </ThemedText>
            </Row>

            <View
              style={[styles.calcDivider, { backgroundColor: tokens.colors.primaryBorder }]}
            />

            <Row justify="space-between" align="center">
              <ThemedText variant="caption" style={{ color: tokens.colors.textMuted }}>
                Gross Earnings:
              </ThemedText>
              <ThemedText variant="caption" style={{ fontWeight: '600' }}>
                ₹{salaryCalc.gross.toLocaleString('en-IN')}
              </ThemedText>
            </Row>

            <Row justify="space-between" align="center" style={{ marginTop: 2 }}>
              <ThemedText variant="caption" style={{ color: tokens.colors.error }}>
                Deductions (PF + Tax):
              </ThemedText>
              <ThemedText
                variant="caption"
                style={{ fontWeight: '600', color: tokens.colors.error }}
              >
                -₹{salaryCalc.totalDeductions.toLocaleString('en-IN')}
              </ThemedText>
            </Row>
          </View>
        </CollapsibleSection>

        {/* ============================================================= */}
        {/* BOTTOM SUBMIT ACTION ROW                                      */}
        {/* ============================================================= */}
        <Row gap="md" style={styles.bottomBar}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            disabled={isFormBusy}
            style={({ pressed }) => [
              styles.cancelBtn,
              {
                backgroundColor: tokens.colors.surfaceSubtle,
                borderColor: tokens.colors.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <ThemedText style={[styles.cancelBtnText, { color: tokens.colors.text }]}>
              Cancel
            </ThemedText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: isFormBusy, busy: isFormBusy }}
            onPress={isFormBusy ? undefined : handleSubmit}
            style={({ pressed }) => [
              styles.onboardBtn,
              {
                backgroundColor: tokens.colors.primary,
                borderColor: tokens.colors.primaryMid,
                opacity: isFormBusy ? 0.75 : pressed ? 0.88 : 1,
                transform: [{ scale: pressed && !isFormBusy ? 0.985 : 1 }],
              },
              tokens.shadows.sm,
            ]}
          >
            {isFormBusy ? (
              <Row align="center" justify="center" gap="sm">
                <ActivityIndicator size="small" color="#FFFFFF" />
                <ThemedText style={styles.onboardBtnText}>
                  {isEditMode ? 'Saving Changes...' : 'Onboarding...'}
                </ThemedText>
              </Row>
            ) : (
              <Row align="center" justify="center" gap="sm">
                <Icon name={isEditMode ? 'check' : 'person_add'} size={20} color="#FFFFFF" />
                <ThemedText style={styles.onboardBtnText}>
                  {isEditMode ? 'Save Changes' : 'Onboard Staff'}
                </ThemedText>
              </Row>
            )}
          </Pressable>
        </Row>
      </Stack>

      {/* ------------------------------------------------------------- */}
      {/* SELECTION MODALS                                              */}
      {/* ------------------------------------------------------------- */}
      <SelectModal
        visible={activePicker === 'gender'}
        title="Select Gender"
        options={GENDER_OPTIONS}
        selectedValue={gender}
        onSelect={(val) => setGender(val)}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'dept'}
        title="Select Department"
        searchable
        options={departmentOptions}
        selectedValue={deptId ?? 0}
        onSelect={(val) => {
          setDeptId(val === 0 ? undefined : val);
          setDesignationId(undefined);
        }}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'designation'}
        title={selectedDept ? `Designations in ${selectedDept.name}` : 'Select Designation'}
        searchable
        options={designationOptions}
        selectedValue={designationId ?? 0}
        onSelect={(val) => {
          if (val === 0) {
            setDesignationId(undefined);
          } else {
            setDesignationId(val);
            if (!deptId) {
              for (const d of departments) {
                if (d.designations?.some((des) => des.id === val)) {
                  setDeptId(d.id);
                  break;
                }
              }
            }
          }
        }}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'role'}
        title="Select Access Role"
        options={roleOptions}
        selectedValue={role}
        onSelect={(val) => setRole(val)}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'zone'}
        title="Select Operating Zone"
        searchable
        options={zoneOptions}
        selectedValue={zoneId ?? 0}
        onSelect={(val) => setZoneId(val === 0 ? undefined : val)}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'relation'}
        title="Select Relationship"
        options={RELATIONSHIP_OPTIONS}
        selectedValue={emergencyRelation}
        allowCustomOther
        customOtherValue={customRelation}
        otherPlaceholder="e.g. Guardian, Uncle, Cousin"
        onSelect={(val, customVal) => {
          setEmergencyRelation(val);
          if (customVal !== undefined) setCustomRelation(customVal);
          if (val === 'Other') {
            setTimeout(() => customRelationRef.current?.focus(), 250);
          }
        }}
        onClose={() => setActivePicker(null)}
      />

      <SelectModal
        visible={activePicker === 'bank'}
        title="Select Bank"
        searchable
        options={BANK_OPTIONS}
        selectedValue={bankName}
        allowCustomOther
        customOtherValue={customBankName}
        otherPlaceholder="e.g. Canara Bank, Federal Bank"
        onSelect={(val, customVal) => {
          setBankName(val);
          if (customVal !== undefined) setCustomBankName(customVal);
          if (val === 'Other') {
            setTimeout(() => customBankRef.current?.focus(), 250);
          }
        }}
        onClose={() => setActivePicker(null)}
      />

      <DatePickerModal
        visible={isDatePickerOpen}
        value={joiningDate}
        title="Select Joining Date"
        onSelect={(newDate) => setJoiningDate(newDate)}
        onClose={() => setIsDatePickerOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  sectionCard: {
    borderRadius: 14,
    borderWidth: 1,
  },
  sectionHeaderPressable: {
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  sectionIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionBody: {
    padding: 16,
  },
  bottomBar: {
    marginTop: 10,
    marginBottom: 24,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  onboardBtn: {
    flex: 1.8,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  onboardBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  pillsRow: {
    gap: 8,
    paddingVertical: 4,
  },
  policyBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.02)',
  },
  switchRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.06)',
  },
  takeHomeCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  calcDivider: {
    height: 1,
    marginVertical: 10,
  },
  avatarSection: {
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: 4,
  },
  avatarWrapper: {
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarImage: {
    width: 82,
    height: 82,
    borderRadius: 41,
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 26,
    fontWeight: '700',
  },
  avatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const formFieldStyles = StyleSheet.create({
  container: {
    width: '100%',
  },
  labelRow: {
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  trigger: {
    width: '100%',
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
});

const modalStyles = StyleSheet.create({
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
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 40 : 20,
    maxHeight: '75%',
  },
  handleBar: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    paddingBottom: 12,
  },
  closeBtn: {
    padding: 4,
  },
  searchBox: {
    marginBottom: 8,
  },
  optionsList: {
    marginVertical: 4,
  },
  optionItem: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  optionLabel: {
    fontSize: 14,
  },
  emptyContainer: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  otherInputWrap: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  otherConfirmBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
