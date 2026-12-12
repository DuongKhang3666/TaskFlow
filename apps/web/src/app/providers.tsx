import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { I18nProvider } from '../i18n/I18nProvider';
import { createQueryClient } from './query-client';

/**
 * App-wide providers (spec 6.4). frontend-shell adds AuthProvider, SocketProvider, Toaster and the
 * `GET /config` bootstrap in WP 0.4 / 1.2.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>{children}</I18nProvider>
    </QueryClientProvider>
  );
}
