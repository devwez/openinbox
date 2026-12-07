import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { get, post } from './api';
import type { Session } from './types';

export function useSession() {
  return useQuery({ queryKey: ['session'], queryFn: () => get<Session>('/auth/session'), staleTime: 5 * 60_000 });
}

export function useUser() {
  const { data } = useSession();
  return data?.user ?? null;
}

export function useIsAdmin(): boolean {
  const user = useUser();
  return user?.role === 'owner' || user?.role === 'admin';
}

export function useRefreshSession() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['session'] });
}

export function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await post('/auth/logout');
    navigate('/login', { replace: true });
    // Keep the active session query mounted while clearing all private account data.
    qc.setQueryData<Session>(['session'], (s) => s ? { ...s, user: null } : s);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
  };
}
