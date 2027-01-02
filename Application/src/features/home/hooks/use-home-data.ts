import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useGetSystemHealthQuery } from '../services/home-api';
import { selectHomeIsRefreshing } from '../store/selectors';
import { setIsRefreshing } from '../store/home-slice';

export function useHomeData() {
  const dispatch = useDispatch();
  const isRefreshing = useSelector(selectHomeIsRefreshing);
  const { data: health, isLoading, refetch } = useGetSystemHealthQuery();

  const handleRefresh = useCallback(async () => {
    dispatch(setIsRefreshing(true));
    await refetch();
    dispatch(setIsRefreshing(false));
  }, [dispatch, refetch]);

  return {
    health,
    isLoading,
    isRefreshing,
    handleRefresh,
  };
}

