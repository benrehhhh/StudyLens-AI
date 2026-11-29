import { useEffect, useState } from "react";

/**
 * Returns a timestamp that ticks every `intervalMs` so resume-banner countdowns
 * stay live (recomputed against the wall clock each tick, accurate even after
 * the app is backgrounded).
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs <= 0) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
