const rawApiUrl = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');

if (!rawApiUrl && !__DEV__) {
  throw new Error(
    'EXPO_PUBLIC_API_URL must be configured for release builds (e.g., https://hrms.yourdomain.com/api/v1).'
  );
}

export const API_BASE_URL = rawApiUrl || 'http://127.0.0.1:8000/api/v1';

export const API_TIMEOUT_MS = 15000;
