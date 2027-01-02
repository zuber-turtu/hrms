export const ROUTES = {
  AUTH: {
    LOGIN: '/(auth)/login' as const,
  },
  APP: {
    ROOT: '/(app)/(tabs)' as const,
    ATTENDANCE: '/(app)/(tabs)/attendance' as const,
    LEAVES: '/(app)/(tabs)/leaves' as const,
    PAYROLL: '/(app)/(tabs)/payroll' as const,
    PROFILE: '/(app)/(tabs)/profile' as const,
    DOCUMENTS: '/(app)/documents' as const,
    NOTIFICATIONS: '/(app)/notifications' as const,
    COMPANY: '/(app)/company' as const,
    AUDIT: '/(app)/audit' as const,
    ADD_EMPLOYEE: '/(app)/add-employee' as const,
    EDIT_EMPLOYEE: '/(app)/edit-employee' as const,
  },
} as const;
