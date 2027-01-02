import type { ProfileState } from '../types';

interface StateWithProfile {
  profile: ProfileState;
}

export const selectProfileIsEditing = (state: StateWithProfile): boolean =>
  state.profile.isEditing;

