import type { LeaveApplication, WfhRequest } from '../types';

export interface DateConflictResult {
  title: string;
  message: string;
}

function isOppositeHalfDay(
  existingIsHalf: boolean | undefined,
  existingSession: string | null | undefined,
  existingStart: string,
  existingEnd: string,
  newIsHalf: boolean,
  newSession: 'first_half' | 'second_half',
  newStart: string,
  newEnd: string
): boolean {
  return (
    Boolean(existingIsHalf) &&
    newIsHalf &&
    existingStart === existingEnd &&
    newStart === newEnd &&
    existingStart === newStart &&
    Boolean(existingSession) &&
    existingSession !== newSession
  );
}

/**
 * Checks whether a proposed Leave or WFH request overlaps any existing
 * pending/approved LeaveApplication or WfhRequest (allowing opposite half-day sessions).
 */
export function findLeaveWfhConflict(params: {
  requestKind: 'leave' | 'wfh';
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  halfDaySession: 'first_half' | 'second_half';
  existingLeaves?: LeaveApplication[];
  existingWfh?: WfhRequest[];
}): DateConflictResult | null {
  const {
    requestKind,
    startDate,
    endDate,
    isHalfDay,
    halfDaySession,
    existingLeaves = [],
    existingWfh = [],
  } = params;

  const sNew = startDate.trim();
  const eNew = isHalfDay ? sNew : endDate.trim();
  if (!sNew || !eNew || eNew < sNew) return null;

  for (const app of existingLeaves) {
    const status = (app.status || '').toLowerCase();
    if (status !== 'pending' && status !== 'approved') continue;

    const sEx = app.start_date ?? app.startDate ?? '';
    const eEx = app.end_date ?? app.endDate ?? sEx;
    if (!sEx || sEx > eNew || eEx < sNew) continue;

    if (
      isOppositeHalfDay(
        app.is_half_day,
        app.half_day_session,
        sEx,
        eEx,
        isHalfDay,
        halfDaySession,
        sNew,
        eNew
      )
    ) {
      continue;
    }

    const typeName = app.leave_type_name ?? app.leaveTypeName ?? 'Leave';
    const dateRange = sEx === eEx ? sEx : `${sEx} to ${eEx}`;
    if (requestKind === 'wfh') {
      return {
        title: 'Leave Already Applied',
        message: `You already have a ${status} ${typeName} application (${dateRange}). Cannot request WFH on the same date.`,
      };
    }
    return {
      title: 'Overlapping Leave Request',
      message: `You already have a ${status} ${typeName} application (${dateRange}) covering these dates.`,
    };
  }

  for (const wfh of existingWfh) {
    const status = (wfh.status || '').toLowerCase();
    if (status !== 'pending' && status !== 'approved') continue;

    const sEx = wfh.start_date ?? wfh.startDate ?? '';
    const eEx = wfh.end_date ?? wfh.endDate ?? sEx;
    if (!sEx || sEx > eNew || eEx < sNew) continue;

    if (
      isOppositeHalfDay(
        wfh.is_half_day,
        wfh.half_day_session,
        sEx,
        eEx,
        isHalfDay,
        halfDaySession,
        sNew,
        eNew
      )
    ) {
      continue;
    }

    const dateRange = sEx === eEx ? sEx : `${sEx} to ${eEx}`;
    if (requestKind === 'leave') {
      return {
        title: 'WFH Already Requested',
        message: `You already have a ${status} WFH request (${dateRange}). Cannot apply for Leave on the same date.`,
      };
    }
    return {
      title: 'Overlapping WFH Request',
      message: `You already have a ${status} WFH request (${dateRange}) covering these dates.`,
    };
  }

  return null;
}
