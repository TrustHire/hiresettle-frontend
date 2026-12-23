'use client';

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTxProgress } from '@/lib/hooks/use-tx-progress';
import { useAuthStore } from '@/lib/hooks/use-auth-store';
import { engagementKeys, timerKeys } from '@/lib/query-keys';
import type { OnStatusFn } from '@/lib/stellar/contract';
import type { TxProgressModalProps } from '@/components/ui/TxProgressModal';

/** What a milestone's action components need to run a contract transaction. */
export interface MilestoneAction {
  /** Connected wallet address, or null when signed out. */
  address: string | null;
  /** True while a transaction for this milestone is in flight. */
  loading: boolean;
  /** Pass to any contract write function to drive the progress modal. */
  onStatus: OnStatusFn;
  /**
   * Run a contract call:
   *  1. Opens the progress modal
   *  2. Stores the action so Retry can replay it
   *  3. Awaits the call (which should report progress through `onStatus`)
   *  4. On success refreshes the engagement and timer queries; the modal stays
   *     open until the user dismisses it
   *  5. On error the modal shows the failed step — no alert()
   */
  run: (fn: () => Promise<unknown>) => Promise<void>;
  /** Spread onto `<TxProgressModal />`. */
  modalProps: TxProgressModalProps;
}

interface Options {
  engagementId: string;
  milestoneIndex: number;
  onUpdate: () => void;
}

/**
 * Shared transaction plumbing for a single milestone row: wraps the contract
 * call, tracks progress for `TxProgressModal`, supports Retry / Resume and
 * invalidates the affected queries once the transaction lands.
 */
export function useMilestoneAction({ engagementId, milestoneIndex, onUpdate }: Options): MilestoneAction {
  const { address } = useAuthStore();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const { state, open, reset, onStatus, resumeCheck } = useTxProgress();

  // Store the last action so Retry can replay it
  const retryFnRef = useRef<(() => Promise<unknown>) | null>(null);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: engagementKeys.detail(engagementId) });
    void queryClient.invalidateQueries({ queryKey: timerKeys.detail(engagementId, milestoneIndex) });
    onUpdate();
  }, [queryClient, engagementId, milestoneIndex, onUpdate]);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (!address || loading) return;
    retryFnRef.current = fn;
    open();
    setLoading(true);
    try {
      await fn();
      refresh();
    } catch {
      // Error state is already reflected in the modal via onStatus events.
    } finally {
      setLoading(false);
    }
  }, [address, loading, open, refresh]);

  const handleRetry = useCallback(() => {
    if (retryFnRef.current) run(retryFnRef.current);
  }, [run]);

  const handleResume = useCallback(
    async (hash: string) => {
      const res = await resumeCheck(hash);
      if (res) refresh();
    },
    [resumeCheck, refresh],
  );

  return {
    address,
    loading,
    onStatus,
    run,
    modalProps: {
      ...state,
      onClose: reset,
      onRetry: handleRetry,
      onResumeCheck: handleResume,
    },
  };
}
