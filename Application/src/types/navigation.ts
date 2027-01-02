export type AppRoute =
  | '/(auth)/login'
  | '/(app)/(tabs)'
  | '/(app)/(tabs)/attendance'
  | '/(app)/(tabs)/leaves'
  | '/(app)/(tabs)/payroll'
  | '/(app)/(tabs)/profile'
  | '/(app)/documents';

export interface RouteConfig {
  title: string;
  headerShown?: boolean;
}
