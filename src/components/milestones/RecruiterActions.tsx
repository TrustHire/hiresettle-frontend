'use client';

import { useState } from 'react';
import { Upload } from 'lucide-react';
import { submitProof } from '@/lib/stellar/contract';
import { milestonesApi } from '@/lib/api/services';
import { useTranslations } from '@/lib/i18n';
import type { Engagement, Milestone, ProofMetadata } from '@/types';
import type { MilestoneAction } from './useMilestoneAction';
import { ProofSubmitForm } from './ProofSubmitForm';

interface Props {
  engagement: Engagement;
  milestone: Milestone;
  isActive: boolean;
  action: MilestoneAction;
}

/** Recruiter actions on a pending milestone: upload or link proof and submit it on-chain. */
export function RecruiterActions({ engagement, milestone, isActive, action }: Props) {
  const t = useTranslations();
  const { address, loading, onStatus, run } = action;
  const [showProofInput, setShowProofInput] = useState(false);

  const canSubmitProof = isActive && milestone.status === 'Pending';
  if (!canSubmitProof || loading) return null;

  const handleSubmit = (hash: string, metadata?: ProofMetadata) =>
    run(async () => {
      await submitProof({
        callerAddress: address!,
        engagementId: engagement.id,
        milestoneIndex: milestone.milestoneIndex,
        proofHash: hash,
      }, onStatus);
      if (metadata) {
        await milestonesApi.submitProofMetadata(engagement.id, milestone.milestoneIndex, metadata);
      }
      setShowProofInput(false);
    });

  return showProofInput ? (
    <ProofSubmitForm onHashReady={handleSubmit} onCancel={() => setShowProofInput(false)} />
  ) : (
    <button onClick={() => setShowProofInput(true)} className="btn-secondary text-xs">
      <Upload className="w-3.5 h-3.5" />
      {t('milestone.actions.submitProof')}
    </button>
  );
}
