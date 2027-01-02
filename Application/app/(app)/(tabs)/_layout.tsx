import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Tabs } from 'expo-router';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import {
  HomeIcon,
  AttendanceIcon,
  LeavesIcon,
  PayrollIcon,
  ProfileIcon,
} from '@/icons';
import {
  selectAuthUser,
  selectIsManagerOrAdmin,
} from '@/features/auth/store/selectors';
import { useGetTeamPendingLeavesQuery } from '@/features/leaves/services/leaves-api';

function TabIconBadge({
  focused,
  children,
}: {
  focused: boolean;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.iconPill,
        focused
          ? { backgroundColor: tokens.colors.primaryLight }
          : undefined,
      ]}
    >
      {children}
    </View>
  );
}

export default function TabLayout() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const authUser = useSelector(selectAuthUser);
  const isManager = useSelector(selectIsManagerOrAdmin);
  const { data: rawPendingLeaves = [] } = useGetTeamPendingLeavesQuery(undefined, {
    skip: !isManager,
  });
  const pendingLeaves = rawPendingLeaves.filter(
    (app) => !authUser?.id || (app.employee_id ?? app.employeeId) !== authUser.id
  );

  const bottomPad = Math.max(insets.bottom, 8);
  const tabBarHeight = 56 + bottomPad;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: tokens.colors.primary,
        tabBarInactiveTintColor: tokens.colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginTop: 2,
        },
        tabBarStyle: {
          backgroundColor: tokens.colors.card,
          borderTopColor: tokens.colors.border,
          borderTopWidth: 1,
          height: tabBarHeight,
          paddingTop: 6,
          paddingBottom: bottomPad,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ focused, color }) => (
            <TabIconBadge focused={focused}>
              <HomeIcon size={21} color={color} />
            </TabIconBadge>
          ),
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: 'Attendance',
          tabBarIcon: ({ focused, color }) => (
            <TabIconBadge focused={focused}>
              <AttendanceIcon size={21} color={color} />
            </TabIconBadge>
          ),
        }}
      />
      <Tabs.Screen
        name="leaves"
        options={{
          title: 'Leaves',
          tabBarBadge:
            isManager && pendingLeaves.length > 0
              ? pendingLeaves.length > 99
                ? '99+'
                : pendingLeaves.length
              : undefined,
          tabBarBadgeStyle: {
            backgroundColor: tokens.colors.warning,
            color: tokens.colors.onPrimary,
            fontSize: 10,
            fontWeight: '800',
          },
          tabBarIcon: ({ focused, color }) => (
            <TabIconBadge focused={focused}>
              <LeavesIcon size={21} color={color} />
            </TabIconBadge>
          ),
        }}
      />
      <Tabs.Screen
        name="payroll"
        options={{
          title: 'Payroll',
          tabBarIcon: ({ focused, color }) => (
            <TabIconBadge focused={focused}>
              <PayrollIcon size={21} color={color} />
            </TabIconBadge>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused, color }) => (
            <TabIconBadge focused={focused}>
              <ProfileIcon size={21} color={color} />
            </TabIconBadge>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
