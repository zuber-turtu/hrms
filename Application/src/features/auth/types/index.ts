export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: string;
  departmentId?: number;
  designationId?: number;
}

export interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
}

