import type { LeavesState } from '../types';

interface StateWithLeaves {
  leaves: LeavesState;
}

export const selectSelectedLeaveTypeId = (state: StateWithLeaves): number | null =>
  state.leaves.selectedLeaveTypeId;

export const selectLeaveReason = (state: StateWithLeaves): string =>
  state.leaves.reason;

