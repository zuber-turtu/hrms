import { useState, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { useRouter } from 'expo-router';
import { secureStorage } from '@/lib';
import { STORAGE_KEYS, ROUTES } from '@/constants';
import { useLoginMutation } from '../services/auth-api';
import { setCredentials } from '../store/auth-slice';

export function useLogin() {
  const dispatch = useDispatch();
  const router = useRouter();
  const [loginMutation, { isLoading }] = useLoginMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLogin = useCallback(
    async (credentials: { email: string; password: string }): Promise<boolean> => {
      setErrorMessage(null);
      try {
        const response = await loginMutation(credentials).unwrap();
        await secureStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, response.access_token);
        dispatch(
          setCredentials({
            user: response.user,
            token: response.access_token,
          })
        );
        router.replace(ROUTES.APP.ROOT);
        return true;
      } catch (err: unknown) {
        const error = err as { data?: { detail?: string }; message?: string };
        const msg =
          error.data?.detail || error.message || 'Login failed. Please check credentials or backend connection.';
        setErrorMessage(msg);
        return false;
      }
    },
    [loginMutation, dispatch, router]
  );

  return {
    handleLogin,
    isLoading,
    errorMessage,
  };
}
