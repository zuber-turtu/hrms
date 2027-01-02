import { useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { useRouter } from 'expo-router';
import { secureStorage } from '@/lib';
import { STORAGE_KEYS, ROUTES } from '@/constants';
import { baseApi } from '@/services';
import { logout } from '@/features/auth/store/auth-slice';
import { useGetEmployeeProfileQuery } from '../services/profile-api';

export function useProfile() {
  const dispatch = useDispatch();
  const router = useRouter();
  const { data: profile, isLoading, refetch } = useGetEmployeeProfileQuery();

  const handleLogout = useCallback(async () => {
    await secureStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    await secureStorage.removeItem(STORAGE_KEYS.USER_SESSION);
    dispatch(logout());
    dispatch(baseApi.util.resetApiState());
    router.replace(ROUTES.AUTH.LOGIN);
  }, [dispatch, router]);

  const handleOpenDocuments = useCallback(() => {
    router.push(ROUTES.APP.DOCUMENTS);
  }, [router]);

  return {
    profile,
    isLoading,
    refetch,
    handleLogout,
    handleOpenDocuments,
  };
}
