'use client';

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { formatLiveCountdown, formatRetentionCountdown } from '@/lib/utils';

/**
 * Drives a ticking countdown toward `estimatedUnlockAt`.
 * - Ticks every 60 s while >= 1 h remains
 * - Switches to every 1 s in the last hour
 * - Calls `onExpired` once when the local clock passes zero so the parent
 *   can refetch the timer and surface the Unlock button without a reload
 */
export function useRetentionCountdown(
  estimatedUnlockAt: string | null,
  onExpired: () => void,
): { msRemaining: number; label: string } {
  const { locale } = useI18n();
  const getMs = useCallback(
    () =>
      estimatedUnlockAt
        ? Math.max(0, new Date(estimatedUnlockAt).getTime() - Date.now())
        : -1,
    [estimatedUnlockAt],
  );

  const [msRemaining, setMsRemaining] = useState<number>(getMs);

  useEffect(() => {
    if (!estimatedUnlockAt) return;

    let expired = false;

    const tick = () => {
      const ms = getMs();
      setMsRemaining(ms);
      if (ms <= 0 && !expired) {
        expired = true;
        onExpired();
      }
    };

    // Pick interval: <1 h → every second, otherwise every minute
    const intervalMs =
      msRemaining > 0 && msRemaining < 3600_000 ? 1_000 : 60_000;
    const id = setInterval(tick, intervalMs);

    return () => clearInterval(id);
    // Re-run when we cross the 1-hour threshold (msRemaining bucket changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimatedUnlockAt, msRemaining < 3600_000]);

  const label =
    msRemaining < 0
      ? formatRetentionCountdown(0, locale) // no date — fall back to static
      : msRemaining >= 48 * 3600_000
        ? formatRetentionCountdown(Math.ceil(msRemaining / 86400_000), locale) // coarse days
        : formatLiveCountdown(msRemaining, locale);

  return { msRemaining, label };
}
