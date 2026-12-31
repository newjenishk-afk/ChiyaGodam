import { useQuery } from '@tanstack/react-query';
import { dataService } from '../services/dataService';
import { useApp } from '../context/AppContext';

export function useStaffSnapshot() {
  const { session, markSynced } = useApp();

  return useQuery({
    queryKey: ['staff-snapshot', session?.user.id, session?.user.role],
    enabled: Boolean(session),
    queryFn: async () => {
      const snap = await dataService.getStaffSnapshot();
      markSynced(snap.syncedAt);
      return snap;
    },
    refetchInterval: 3000,
    staleTime: 1000,
  });
}
