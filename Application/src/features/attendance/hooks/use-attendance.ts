import { useState, useEffect, useCallback } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import {
  useGetAttendanceStatusQuery,
  useGetAttendanceLogsQuery,
  useCheckInMutation,
  useCheckOutMutation,
} from '../services/attendance-api';

function formatSecondsToHms(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function parseIstTimestampMs(iso?: string | null): number | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  // Backend stores naive IST datetimes; attach +05:30 if no TZ offset is present
  const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  const normalized = hasTz ? trimmed : `${trimmed.replace(' ', 'T')}+05:30`;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

export interface UseAttendanceOptions {
  skipLogs?: boolean;
  skipStatus?: boolean;
  month?: number;
  year?: number;
  date?: string;
  q?: string;
  departmentId?: number;
  employeeId?: number;
  page?: number;
  limit?: number;
}

export function useAttendance(statusFilter?: string, options?: UseAttendanceOptions) {
  const [punchError, setPunchError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);

  const {
    data: status,
    isLoading: isStatusLoading,
    refetch: refetchStatus,
  } = useGetAttendanceStatusQuery(undefined, {
    skip: Boolean(options?.skipStatus),
  });

  const {
    data: logsData,
    isLoading: isLogsLoading,
    isFetching: isLogsFetching,
    isError: isLogsError,
    refetch: refetchLogs,
  } = useGetAttendanceLogsQuery(
    options?.skipLogs
      ? undefined
      : {
          status: statusFilter && statusFilter !== 'all' ? statusFilter : undefined,
          month: options?.month,
          year: options?.year,
          date: options?.date,
          q: options?.q,
          employee_id: options?.employeeId,
          department_id: options?.departmentId,
          page: options?.page || 1,
          limit: options?.limit || 20,
        },
    { skip: Boolean(options?.skipLogs) }
  );

  const logs = logsData?.items ?? [];
  const totalCount = logsData?.totalCount ?? logs.length;
  const hasNext = logsData?.hasNext ?? false;

  const [checkInMutation, { isLoading: isCheckingIn }] = useCheckInMutation();
  const [checkOutMutation, { isLoading: isCheckingOut }] = useCheckOutMutation();

  const isCheckedIn = Boolean(status?.isCheckedIn ?? status?.is_checked_in);
  const isWfhAssigned = Boolean(status?.is_wfh_assigned ?? status?.isWfhAssigned);
  const isGeofenceExempt = Boolean(status?.is_geofence_exempt ?? status?.isGeofenceExempt);
  const isExemptFromGps = isWfhAssigned || isGeofenceExempt;
  const weekOffDays = status?.week_off_days ?? [5, 6];
  const isTodayWeekOff = Boolean(status?.is_today_week_off);
  const baseSeconds = status?.accumulated_seconds ?? status?.accumulatedSeconds ?? 0;
  const activeCheckInIso = status?.active_check_in ?? status?.activeCheckIn ?? null;

  const computeCurrentSeconds = useCallback(() => {
    if (!isCheckedIn) return baseSeconds;
    const activeMs = parseIstTimestampMs(activeCheckInIso);
    if (!activeMs) return baseSeconds;
    const liveDelta = Math.max(0, Math.floor((Date.now() - activeMs) / 1000));
    return baseSeconds + liveDelta;
  }, [isCheckedIn, baseSeconds, activeCheckInIso]);

  const [seconds, setSeconds] = useState<number>(() => computeCurrentSeconds());

  // Re-sync whenever server status changes
  useEffect(() => {
    setSeconds(computeCurrentSeconds());
  }, [computeCurrentSeconds]);

  // Live ticking timer while checked in (recomputed from activeCheckIn so backgrounding doesn't drift!)
  useEffect(() => {
    if (!isCheckedIn) return;

    const timer = setInterval(() => {
      setSeconds(computeCurrentSeconds());
    }, 1000);

    return () => clearInterval(timer);
  }, [isCheckedIn, computeCurrentSeconds]);

  const liveTimeStr = formatSecondsToHms(seconds);

  const executePunch = useCallback(
    async (manualCoords?: { latitude: number; longitude: number } | any) => {
      setPunchError(null);

      // Verify if manualCoords is genuinely a coordinate object with numeric lat/lon
      const hasValidCoords =
        manualCoords &&
        typeof manualCoords === 'object' &&
        typeof manualCoords.latitude === 'number' &&
        typeof manualCoords.longitude === 'number';

      let finalCoords: { latitude: number; longitude: number } | undefined = hasValidCoords
        ? { latitude: manualCoords.latitude, longitude: manualCoords.longitude }
        : undefined;

      // Geolocation is only required if NOT working from home and NOT exempt
      if (!isExemptFromGps && !finalCoords) {
        setIsLocating(true);
        try {
          // 1. Check if device location services (GPS toggle) are active on the phone
          const servicesEnabled = await Location.hasServicesEnabledAsync();
          if (!servicesEnabled) {
            try {
              // Prompts system dialog on Android to turn on Location Services
              await Location.enableNetworkProviderAsync();
            } catch {
              setPunchError(
                'Device location (GPS) is turned OFF. Please turn ON Location in your phone settings or notification quick toggles to punch in at the office.'
              );
              setIsLocating(false);
              return;
            }
          }

          // 2. Check and request app foreground location permissions
          let { status: permStatus } = await Location.getForegroundPermissionsAsync();
          if (permStatus !== 'granted') {
            const req = await Location.requestForegroundPermissionsAsync();
            permStatus = req.status;
          }

          if (permStatus !== 'granted') {
            setPunchError(
              'Location permission is required for Office Check-In to verify office presence. Please grant permission in your phone app settings or switch to Work From Home if assigned.'
            );
            setIsLocating(false);
            return;
          }

          // 3. Acquire GPS location with bounded timeout (10s) and fallback to last known location
          let position: Location.LocationObject | null = null;
          try {
            position = await Promise.race([
              Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
              }),
              new Promise<null>((_, reject) =>
                setTimeout(() => reject(new Error('GPS timeout')), 10000)
              ),
            ]);
          } catch {
            try {
              position = await Location.getLastKnownPositionAsync();
            } catch {
              position = null;
            }
          }

          if (position?.coords && typeof position.coords.latitude === 'number' && typeof position.coords.longitude === 'number') {
            finalCoords = {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            };
          } else {
            setPunchError(
              'Unable to acquire GPS coordinates. Please ensure your device GPS is turned ON and you have clear network/satellite reception.'
            );
            setIsLocating(false);
            return;
          }
        } catch (locErr: any) {
          const msg =
            locErr?.message?.toLowerCase().includes('disabled') ||
            locErr?.message?.toLowerCase().includes('services')
              ? 'Location services are disabled on your device. Please turn on GPS/Location in device settings to check in at the office.'
              : 'Could not acquire GPS coordinates. Please ensure GPS is active and try again.';
          setPunchError(msg);
          setIsLocating(false);
          return;
        } finally {
          setIsLocating(false);
        }
      }

      try {
        if (isCheckedIn) {
          await checkOutMutation({
            latitude: finalCoords?.latitude,
            longitude: finalCoords?.longitude,
          }).unwrap();
        } else {
          await checkInMutation({
            work_mode: isWfhAssigned ? 'wfh' : isGeofenceExempt ? 'remote' : 'office',
            latitude: finalCoords?.latitude,
            longitude: finalCoords?.longitude,
          }).unwrap();
        }
      } catch (err: unknown) {
        const error = err as { data?: { detail?: string }; message?: string };
        setPunchError(
          error.data?.detail ||
            error.message ||
            'Unable to process attendance punch. Check your network or geofence status.'
        );
      }
    },
    [isCheckedIn, isExemptFromGps, isWfhAssigned, isGeofenceExempt, checkInMutation, checkOutMutation]
  );

  const handlePunch = useCallback(
    async (manualCoords?: { latitude: number; longitude: number } | any) => {
      if (!isCheckedIn && isTodayWeekOff) {
        Alert.alert(
          'Week Off Today',
          'Today is a configured Week Off. Do you still want to check in?',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Check In', onPress: () => void executePunch(manualCoords) },
          ]
        );
        return;
      }
      await executePunch(manualCoords);
    },
    [isCheckedIn, isTodayWeekOff, executePunch]
  );

  const handleRefresh = useCallback(async () => {
    const tasks: Promise<unknown>[] = [];
    if (!options?.skipStatus) tasks.push(refetchStatus());
    if (!options?.skipLogs) tasks.push(refetchLogs());
    await Promise.all(tasks);
  }, [refetchStatus, refetchLogs, options?.skipStatus, options?.skipLogs]);

  return {
    status,
    logs,
    totalCount,
    hasNext,
    isCheckedIn,
    isWfhAssigned,
    isGeofenceExempt,
    isExemptFromGps,
    weekOffDays,
    isTodayWeekOff,
    liveTimeStr: seconds > 0 ? liveTimeStr : status?.accumulated_time_str || '00:00:00',
    isStatusLoading,
    isLogsLoading,
    isLogsFetching,
    isLogsError,
    isLocating,
    isPunching: isCheckingIn || isCheckingOut || isLocating,
    punchError,
    clearPunchError: () => setPunchError(null),
    handlePunch,
    handleRefresh,
  };
}
