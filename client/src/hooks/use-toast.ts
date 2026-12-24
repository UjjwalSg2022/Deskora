import { useMemo } from 'react';
import { toastShown } from '../components/ui/toast-slice';
import { messageOf } from '../services/api-error';
import { useAppDispatch } from './store';

export function useToast() {
  const dispatch = useAppDispatch();
  return useMemo(
    () => ({
      success: (message: string) => void dispatch(toastShown('success', message)),
      error: (error: unknown) => void dispatch(toastShown('error', messageOf(error))),
    }),
    [dispatch],
  );
}
