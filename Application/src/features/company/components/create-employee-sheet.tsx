import React, { useState, useMemo, useRef } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  type TextInput as RNTextInput,
} from 'react-native';
import { useSelector } from 'react-redux';
import { Stack, Row } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Sheet, TextInput, Button, Chip } from '@/components/ui';
import {
  selectRoleRank,
  selectIsSuperAdmin,
  getRoleRank,
  formatRoleLabel,
} from '@/features/auth/store/selectors';
import { useCreateEmployeeMutation, useGetDepartmentsQuery } from '../services/company-api';
import { validatePasswordStrength } from '@/utils/password-policy';

const ALL_ROLES = ['admin', 'hr_admin', 'hr', 'manager', 'employee', 'intern'];

export interface CreateEmployeeSheetProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function CreateEmployeeSheet({
  visible,
  onClose,
  onSuccess,
}: CreateEmployeeSheetProps) {
  const emailRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const phoneRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);
  const salaryRef = useRef<React.ComponentRef<typeof RNTextInput>>(null);

  const myRank = useSelector(selectRoleRank);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const { data: departments = [] } = useGetDepartmentsQuery(undefined, { skip: !visible });
  const [createEmployee, { isLoading }] = useCreateEmployeeMutation();

  const assignableRoles = useMemo(
    () => ALL_ROLES.filter((r) => isSuperAdmin || getRoleRank(r) < myRank),
    [myRank, isSuperAdmin]
  );

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [baseSalary, setBaseSalary] = useState('');
  const [role, setRole] = useState('employee');
  const [deptId, setDeptId] = useState<number | undefined>(undefined);

  const resetForm = () => {
    setName('');
    setEmail('');
    setPassword('');
    setPhone('');
    setBaseSalary('');
    setRole('employee');
    setDeptId(undefined);
  };

  const handleSubmit = async () => {
    if (!name.trim() || !email.trim() || !password) {
      Alert.alert('Missing Fields', 'Full name, email address, and initial password are required.');
      return;
    }
    const passwordErr = validatePasswordStrength(password);
    if (passwordErr) {
      Alert.alert('Weak Password', passwordErr);
      return;
    }

    try {
      await createEmployee({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        company_email: email.trim().toLowerCase(),
        password,
        role,
        department_id: deptId,
        phone_number: phone.trim() || undefined,
        base_salary: baseSalary ? Number(baseSalary) || 0 : 0,
      }).unwrap();

      Alert.alert(
        'Staff Added',
        `${name.trim()} has been onboarded and welcome credentials have been emailed.`
      );
      resetForm();
      onClose();
      onSuccess?.();
    } catch (err: unknown) {
      const error = err as { data?: { detail?: string } };
      Alert.alert('Onboarding Failed', error.data?.detail || 'Unable to create employee account.');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add New Staff Member"
      footer={
        <Row gap="sm">
          <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Create Staff"
            icon="person_add"
            variant="primary"
            onPress={handleSubmit}
            isLoading={isLoading}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Stack gap="md">
        <TextInput
          label="Full Name"
          placeholder="e.g., Priya Sharma"
          value={name}
          onChangeText={setName}
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => emailRef.current?.focus()}
        />
        <TextInput
          ref={emailRef}
          label="Work Email"
          placeholder="priya@company.com"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <TextInput
          ref={passwordRef}
          label="Initial Password"
          placeholder="Min 8 chars (A-Z, a-z, 0-9, special)"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => phoneRef.current?.focus()}
        />

        <Stack gap="xs">
          <ThemedText variant="caption" style={{ fontWeight: '700' }}>
            ASSIGN ROLE
          </ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {assignableRoles.map((r) => (
              <Chip
                key={r}
                label={formatRoleLabel(r)}
                selected={role === r}
                onPress={() => setRole(r)}
              />
            ))}
          </ScrollView>
        </Stack>

        {departments.length > 0 ? (
          <Stack gap="xs">
            <ThemedText variant="caption" style={{ fontWeight: '700' }}>
              DEPARTMENT
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {departments.map((d) => {
                const active = deptId === d.id;
                return (
                  <Chip
                    key={d.id}
                    label={d.name}
                    selected={active}
                    onPress={() => setDeptId(active ? undefined : d.id)}
                  />
                );
              })}
            </ScrollView>
          </Stack>
        ) : null}

        <Row gap="sm">
          <Stack style={{ flex: 1 }}>
            <TextInput
              ref={phoneRef}
              label="Phone (Optional)"
              placeholder="+91 98765..."
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => salaryRef.current?.focus()}
            />
          </Stack>
          <Stack style={{ flex: 1 }}>
            <TextInput
              ref={salaryRef}
              label="Base Salary"
              placeholder="e.g., 45000"
              value={baseSalary}
              onChangeText={setBaseSalary}
              keyboardType="numeric"
              returnKeyType="done"
            />
          </Stack>
        </Row>
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
});
