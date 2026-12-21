import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { ToastProvider } from '../components/ui/Toaster';
import { I18nProvider } from '../i18n/I18nProvider';
import { appConfigQueryOptions } from '../lib/app-config';
import { createQueryClient } from './query-client';
import { ThemeProvider } from './ThemeProvider';

/**
 * App-wide providers (spec 6.4): Query, Theme, I18n, Toast. AuthProvider and SocketProvider need the
 * router, so they are mounted by the root route (`AppRoot`). `GET /config` is prefetched here.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  useEffect(() => {
    void queryClient.prefetchQuery(appConfigQueryOptions);
  }, [queryClient]);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <ToastProvider>{children}</ToastProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
