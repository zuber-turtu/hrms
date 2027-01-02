import { useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useGetPayslipsQuery } from '../services/payroll-api';
import { selectSelectedMonth, selectSelectedYear } from '../store/selectors';
import { setSelectedMonth, setSelectedYear } from '../store/payroll-slice';
import type { Payslip } from '../types';

export function usePayroll() {
  const dispatch = useDispatch();
  const selectedMonth = useSelector(selectSelectedMonth);
  const selectedYear = useSelector(selectSelectedYear);
  const [selectedPayslip, setSelectedPayslip] = useState<Payslip | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const { data: payslips = [], isLoading, refetch } = useGetPayslipsQuery();

  const handleSelectPayslip = useCallback((payslip: Payslip) => {
    setSelectedPayslip(payslip);
    setIsDetailOpen(true);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setIsDetailOpen(false);
    setSelectedPayslip(null);
  }, []);

  const handleMonthChange = useCallback(
    (month: number) => {
      dispatch(setSelectedMonth(month));
    },
    [dispatch]
  );

  const handleYearChange = useCallback(
    (year: number) => {
      dispatch(setSelectedYear(year));
    },
    [dispatch]
  );

  const handleRefresh = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return {
    payslips,
    selectedMonth,
    selectedYear,
    selectedPayslip,
    isDetailOpen,
    isLoading,
    refetch,
    handleSelectPayslip,
    handleCloseDetail,
    handleMonthChange,
    handleYearChange,
    handleRefresh,
  };
}

