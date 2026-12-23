'use client';

import { Lock } from 'lucide-react';
import { unlockMilestone } from '@/lib/stellar/contract';
import { useTranslations } from '@/lib/i18n';
import type { Engagement, Milestone } from '@/types';
import type { MilestoneAction } from './useMilestoneAction';

interface Props {
  engagement: Engagement;
  milestone: Milestone;
  action: MilestoneAction;
}

/** Unlock an expired retention milestone. Available to any participant. */
export function UnlockAction({ engagement, milestone, action }: Props) {
  const t = useTranslations();
  const { address, onStatus, run } = action;

  return (
    <button
      onClick={() =>
        run(() =>
          unlockMilestone(
            {
              callerAddress: address!,
              engagementId: engagement.id,
              milestoneIndex: milestone.milestoneIndex,
            },
            onStatus,
          ),
        )
      }
      className="btn-primary text-xs"
    >
      <Lock className="w-3.5 h-3.5" />
      {t('milestone.actions.unlock')}
    </button>
  );
}
