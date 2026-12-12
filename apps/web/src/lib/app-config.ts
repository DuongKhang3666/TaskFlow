import type { AppConfigDto } from '@taskflow/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from './api-client';
import { queryKeys } from './query-keys';

/** `GET /config` is fetched once per page load (ADR-22): feature flags are runtime, not `VITE_*`. */
export const appConfigQueryOptions = queryOptions({
  queryKey: queryKeys.appConfig(),
  queryFn: ({ signal }) => api.get<AppConfigDto>('/config', { signal, auth: false }),
  staleTime: Infinity,
  gcTime: Infinity,
});

/**
 * Feature flags and upload limits. `config` is `undefined` while loading or when the request
 * failed: treat optional features (Google, demo, attachments) as OFF in that case.
 */
export function useAppConfig(): {
  config: AppConfigDto | undefined;
  isLoading: boolean;
  isError: boolean;
} {
  const query = useQuery(appConfigQueryOptions);
  return { config: query.data, isLoading: query.isPending, isError: query.isError };
}
