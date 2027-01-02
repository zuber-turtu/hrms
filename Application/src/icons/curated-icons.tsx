import React from 'react';
import { Icon, type IconProps } from './icon';

export function HomeIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="dashboard" {...props} />;
}

export function AttendanceIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="schedule" {...props} />;
}

export function LeavesIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="event_note" {...props} />;
}

export function PayrollIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="payments" {...props} />;
}

export function ProfileIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="person" {...props} />;
}

export function DocumentIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="description" {...props} />;
}

export function CompanyIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="apartment" {...props} />;
}

export function AuditIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="shield" {...props} />;
}

export function CheckIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="check_circle" {...props} />;
}

export function BackIcon(props: Omit<IconProps, 'name'>) {
  return <Icon name="arrow_back" {...props} />;
}
