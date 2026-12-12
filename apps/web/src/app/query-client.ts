import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '../lib/api-error';

/** retry once, never on 4xx; data is fresh for 30 s (spec 6.4). */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) =>
          !(isApiError(error) && error.isClientError) && failureCount < 1,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });
}
