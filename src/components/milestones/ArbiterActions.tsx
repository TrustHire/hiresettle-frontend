'use client';

import { useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { resolveDispute } from '@/lib/stellar/contract';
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

/** Arbiter actions on a disputed milestone: approve or reject, with a written rationale. */
export function ArbiterActions({ engagement, milestone, isActive, action }: Props) {
  const t = useTranslations();
  const { address, loading, onStatus, run } = action;
  const [showResolveModal, setShowResolveModal] = useState(false);
  const [resolveApprove, setResolveApprove] = useState(true);
  const [rationale, setRationale] = useState('');

  const canResolve = isActive && milestone.status === 'Disputed';

  const openModal = (approve: boolean) => {
    setResolveApprove(approve);
    setShowResolveModal(true);
  };

  const handleResolve = () => {
    const text = rationale.trim();
    const approve = resolveApprove;
    setShowResolveModal(false);
    run(async () => {
      await resolveDispute({
        callerAddress: address!,
        engagementId: engagement.id,
        milestoneIndex: milestone.milestoneIndex,
        approve,
      }, onStatus);
      await milestonesApi.submitResolutionRationale(engagement.id, milestone.milestoneIndex, text);
      setRationale('');
    });
  };

  return (
    <>
      {canResolve && !loading && (
        <>
          <button onClick={() => openModal(true)} className="btn-primary text-xs">
            <ThumbsUp className="w-3.5 h-3.5" />
            {t('milestone.actions.approve')}
          </button>
          <button onClick={() => openModal(false)} className="btn-danger text-xs">
            <ThumbsDown className="w-3.5 h-3.5" />
            {t('milestone.actions.reject')}
          </button>
        </>
      )}

      {showResolveModal && (
        <ReasonModal
          title={t(resolveApprove ? 'milestone.resolveModal.approveTitle' : 'milestone.resolveModal.rejectTitle')}
          description={t('milestone.resolveModal.body', { name: milestone.name })}
          value={rationale}
          onChange={setRationale}
          placeholder={t('milestone.resolveModal.placeholder')}
          submitClassName={resolveApprove ? 'btn-primary' : 'btn-danger'}
          submitLabel={
            resolveApprove
              ? <><ThumbsUp className="w-3.5 h-3.5" /> {t('milestone.resolveModal.approveSubmit')}</>
              : <><ThumbsDown className="w-3.5 h-3.5" /> {t('milestone.resolveModal.rejectSubmit')}</>
          }
          onSubmit={handleResolve}
          onCancel={() => { setShowResolveModal(false); setRationale(''); }}
        />
      )}
    </>
  );
}
