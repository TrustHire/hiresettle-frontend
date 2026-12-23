'use client';

import { useState } from 'react';
import { ThumbsUp, XCircle } from 'lucide-react';
import { confirmMilestone, raiseDispute } from '@/lib/stellar/contract';
import { milestonesApi } from '@/lib/api/services';
import { useTranslations } from '@/lib/i18n';
import type { Engagement, Milestone } from '@/types';
import type { MilestoneAction } from './useMilestoneAction';
import { ReasonModal } from './ReasonModal';

interface Props {
  engagement: Engagement;
  milestone: Milestone;
  isActive: boolean;
  action: MilestoneAction;
}

/** Company actions on a submitted proof: confirm & release, or dispute. */
export function CompanyActions({ engagement, milestone, isActive, action }: Props) {
  const t = useTranslations();
  const { address, loading, onStatus, run } = action;
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  const canAct = isActive && milestone.status === 'ProofSubmitted';
  const params = () => ({
    callerAddress: address!,
    engagementId: engagement.id,
    milestoneIndex: milestone.milestoneIndex,
  });

  const handleConfirm = () => run(() => confirmMilestone(params(), onStatus));

  const handleRaiseDispute = () => {
    const reason = disputeReason.trim();
    setShowDisputeModal(false);
    run(async () => {
      await raiseDispute(params(), onStatus);
      await milestonesApi.submitDisputeReason(engagement.id, milestone.milestoneIndex, reason);
      setDisputeReason('');
    });
  };

  return (
    <>
      {canAct && !loading && (
        <>
          <button onClick={handleConfirm} className="btn-primary text-xs">
            <ThumbsUp className="w-3.5 h-3.5" />
            {t('milestone.actions.confirm')}
          </button>
          <button onClick={() => setShowDisputeModal(true)} className="btn-danger text-xs">
            <XCircle className="w-3.5 h-3.5" />
            {t('milestone.actions.dispute')}
          </button>
        </>
      )}

      {showDisputeModal && (
        <ReasonModal
          title={t('milestone.disputeModal.title')}
          description={t('milestone.disputeModal.body', { name: milestone.name })}
          value={disputeReason}
          onChange={setDisputeReason}
          placeholder={t('milestone.disputeModal.placeholder')}
          submitClassName="btn-danger"
          submitLabel={
            <>
              <XCircle className="w-3.5 h-3.5" />
              {t('milestone.disputeModal.submit')}
            </>
          }
          onSubmit={handleRaiseDispute}
          onCancel={() => setShowDisputeModal(false)}
        />
      )}
    </>
  );
}
