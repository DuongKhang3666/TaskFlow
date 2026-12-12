import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

const NowContext = createContext<number>(0);

const TICK_MS = 60_000;

/** One clock for the whole board (due badges), ticking once a minute instead of one timer per card. */
export function NowProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return <NowContext.Provider value={now}>{children}</NowContext.Provider>;
}

export function useNow(): number {
  return useContext(NowContext);
}
