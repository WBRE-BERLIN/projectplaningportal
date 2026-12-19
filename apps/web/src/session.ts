import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, offline, type Session } from './api';

/** The signed-in session, or null when nobody is signed in. */
export function useSession() {
  return useQuery<Session | null>({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        const session = await api<Session>('GET', '/me');
        // What the device keeps belongs to this account only.
        await offline.owner({ id: session.user.id, name: session.user.name });
        return session;
      } catch (error) {
        // Signed out by the server. What waits on the device stays for the next sign-in of the same account.
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** Replace the cached session and drop all data that belongs to the previous one. */
export function useSetSession() {
  const client = useQueryClient();
  return (session: Session | null) => {
    // Another account empties the device; another organization only what was loaded for reading.
    if (session) void offline.owner({ id: session.user.id, name: session.user.name }).then(() => offline.forgetReads()).then(() => offline.remember('/me', session));
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
    client.setQueryData(['session'], session);
  };
}
