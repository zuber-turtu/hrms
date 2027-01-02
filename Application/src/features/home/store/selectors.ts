import type { HomeState } from '../types';

interface StateWithHome {
  home: HomeState;
}

export const selectHomeIsRefreshing = (state: StateWithHome): boolean =>
  state.home.isRefreshing;

