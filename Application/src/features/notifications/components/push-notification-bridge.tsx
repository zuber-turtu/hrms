import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useAppDispatch, useAppSelector } from '@/store';
import { selectIsAuthenticated } from '@/features/auth/store/selectors';
import { baseApi } from '@/services';
import { useRegisterPushTokenMutation } from '@/features/notifications/services/notifications-api';
import { registerForExpoPushTokenAsync } from '@/features/notifications/utils/push-notifications';
import { ROUTES } from '@/constants/routes';

export function PushNotificationBridge() {
  const dispatch = useAppDispatch();
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const [registerPushToken] = useRegisterPushTokenMutation();
  const registeredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      registeredRef.current = null;
      return;
    }

    let cancelled = false;
    (async () => {
      const token = await registerForExpoPushTokenAsync();
      if (cancelled || !token || registeredRef.current === token) {
        return;
      }
      try {
        await registerPushToken({
          expo_push_token: token,
          platform: Platform.OS,
        }).unwrap();
        registeredRef.current = token;
      } catch {
        // Non-blocking: will retry on next login/launch
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, registerPushToken]);

  useEffect(() => {
    const receivedSub = Notifications.addNotificationReceivedListener(() => {
      dispatch(baseApi.util.invalidateTags(['Notification']));
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | { mobile_route?: string }
        | undefined;
      const targetRoute =
        typeof data?.mobile_route === 'string' && data.mobile_route.startsWith('/')
          ? data.mobile_route
          : ROUTES.APP.NOTIFICATIONS;
      router.push(targetRoute as any);
    });

    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [dispatch]);

  return null;
}
