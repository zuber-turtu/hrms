import type { AuthState, AuthUser } from '../types';

interface StateWithAuth {
  auth: AuthState;
}

export const ROLE_HIERARCHY: Record<string, number> = {
  super_admin: 100,
  admin: 80,
  hr_admin: 60,
  hr: 50,
  manager: 40,
  employee: 20,
  intern: 10,
};

export function getRoleRank(role?: string | null): number {
  if (!role) return 0;
  return ROLE_HIERARCHY[role.trim().toLowerCase()] ?? 0;
}

export function formatRoleLabel(role?: string | null): string {
  if (!role) return 'Employee';
  const normalized = role.trim().toLowerCase();
  const labels: Record<string, string> = {
    super_admin: 'Super Admin',
    admin: 'Admin',
    hr_admin: 'HR Admin',
    hr: 'HR Specialist',
    manager: 'Manager',
    employee: 'Employee',
    intern: 'Intern',
  };
  return labels[normalized] ?? role.replace(/_/g, ' ');
}

export const selectAuthUser = (state: StateWithAuth): AuthUser | null =>
  state.auth.user;

export const selectIsAuthenticated = (state: StateWithAuth): boolean =>
  state.auth.isAuthenticated;

export const selectUserRole = (state: StateWithAuth): string =>
  state.auth.user?.role?.toLowerCase() || 'employee';

export const selectRoleRank = (state: StateWithAuth): number =>
  getRoleRank(state.auth.user?.role);

export const selectIsSuperAdmin = (state: StateWithAuth): boolean =>
  selectUserRole(state) === 'super_admin';

export const selectIsAdmin = (state: StateWithAuth): boolean =>
  ['super_admin', 'admin'].includes(selectUserRole(state));

export const selectIsHrOrAdmin = (state: StateWithAuth): boolean =>
  ['super_admin', 'admin', 'hr', 'hr_admin'].includes(selectUserRole(state));

export const selectIsManagerOrAdmin = (state: StateWithAuth): boolean =>
  ['super_admin', 'admin', 'hr', 'hr_admin', 'manager'].includes(selectUserRole(state));
