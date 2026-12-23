'use client';

import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2, Clock, Lock, AlertTriangle, Upload, Loader2,
} from 'lucide-react';
import { TxProgressModal } from '@/components/ui/TxProgressModal';
import { milestonesApi } from '@/lib/api/services';
import { timerKeys } from '@/lib/query-keys';
import { useI18n } from '@/lib/i18n';
import {
  milestoneStatusBadge, stroopsToUsdc, cn, formatRetentionCountdown, timerPillClass,
} from '@/lib/utils';
import type { Engagement, Milestone, MilestoneStatus } from '@/types';
import { useMilestoneAction } from './useMilestoneAction';
import { MilestoneProof } from './MilestoneProof';
import { UnlockAction } from './UnlockAction';
import { CompanyActions } from './CompanyActions';
import { RecruiterActions } from './RecruiterActions';
import { ArbiterActions } from './ArbiterActions';

const STATUS_ICON: Record<MilestoneStatus, JSX.Element> = {
  Locked: <Lock className="w-4 h-4 text-gray-400" />,
  Pending: <Clock className="w-4 h-4 text-sky-500" />,
  ProofSubmitted: <Upload className="w-4 h-4 text-amber-500" />,
  Confirmed: <CheckCircle2 className="w-4 h-4 text-green-500" />,
  Disputed: <AlertTriangle className="w-4 h-4 text-red-500" />,
  Resolved: <CheckCircle2 className="w-4 h-4 text-purple-500" />,
};

const ICON_BG: Record<MilestoneStatus, string> = {
  Locked: "bg-gray-50",
  Pending: "bg-sky-50",
  ProofSubmitted: "bg-amber-50",
  Confirmed: "bg-green-50",
  Disputed: "bg-red-50",
  Resolved: "bg-purple-50",
};

interface Props {
  milestone: Milestone;
  engagement: Engagement;
  userRole: string;
  onUpdate: () => void;
}

/** One milestone: status, amount, retention timer, proof, dispute info and role actions. */
export function MilestoneRow({ milestone, engagement, userRole, onUpdate }: Props) {
  const { t, locale } = useI18n();
  const action = useMilestoneAction({
    engagementId: engagement.id,
    milestoneIndex: milestone.milestoneIndex,
    onUpdate,
  });

  const isRetentionLocked = milestone.kind === 'Retention' && milestone.status === 'Locked';
  const timerQuery = useQuery({
    queryKey: timerKeys.detail(engagement.id, milestone.milestoneIndex),
    queryFn: () => milestonesApi.getTimer(engagement.id, milestone.milestoneIndex),
    enabled: isRetentionLocked,
  });
  const timer = isRetentionLocked ? timerQuery.data : undefined;

  const isActive =
    engagement.status === "Active" ||
    engagement.status === "ReplacementRequested";

  const totalUsdc = parseFloat(stroopsToUsdc(engagement.totalAmount));
  const milestoneUsdc = ((totalUsdc * milestone.paymentPercent) / 100).toFixed(2);

  const canUnlock = isActive && isRetentionLocked && timer?.unlockable;
  const actionProps = { engagement, milestone, isActive, action };

  return (
    <>
      {/* Transaction progress modal — rendered outside the row layout flow */}
      <TxProgressModal {...action.modalProps} />

      <div className="p-5">
        <div className="flex items-start gap-4">
          {/* Icon */}
          <div
            className={cn(
              "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5",
              ICON_BG[milestone.status],
            )}
          >
            {STATUS_ICON[milestone.status]}
          </div>

          <div className="flex-1 min-w-0">
            {/* Header */}
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="text-sm font-medium text-gray-900">
                {milestone.name}
              </span>
              <span className={milestoneStatusBadge(milestone.status)}>
                {t(`milestone.status.${milestone.status}`)}
              </span>
              {milestone.kind === "Retention" && (
                <span className="badge bg-amber-50 text-amber-700 text-[10px]">
                  {t('milestone.kind.Retention')}
                </span>
              )}
            </div>

            <p className="text-xs text-gray-400 mb-2">
              {milestone.paymentPercent}% —{" "}
              <span className="font-medium text-gray-600">
                ${milestoneUsdc} USDC
              </span>
            </p>

            {/* Retention timer */}
            {timer && (
              <div className={cn(timerPillClass(timer.daysRemaining, timer.unlockable), "mb-2")}>
                <Clock className="w-3 h-3" />
                {timer.unlockable
                  ? t('milestone.countdown.ready')
                  : formatRetentionCountdown(timer.daysRemaining, locale)}
              </div>
            )}
            {isRetentionLocked && timerQuery.isError && (
              <button
                onClick={() => timerQuery.refetch()}
                className="text-xs text-red-600 hover:underline mb-2"
              >
                {t('milestone.timerFailed')}
              </button>
            )}

            {/* Proof hash + file metadata */}
            <MilestoneProof milestone={milestone} />

            {/* Dispute reason (visible to arbiter and recruiter) */}
            {milestone.status === "Disputed" &&
              milestone.disputeReason &&
              (userRole === "arbiter" || userRole === "recruiter") && (
                <div className="mb-2 rounded-md border border-red-100 bg-red-50 p-2">
                  <p className="text-xs font-medium text-red-700 mb-0.5">
                    {t('milestone.disputeReason')}
                  </p>
                  <p className="text-xs text-red-800 whitespace-pre-wrap">
                    {milestone.disputeReason}
                  </p>
                </div>
              )}

            {/* Resolution rationale (visible to all parties after resolution) */}
            {milestone.status === 'Resolved' && milestone.resolutionRationale && (
              <div className="mb-2 rounded-md border border-purple-100 bg-purple-50 p-2">
                <p className="text-xs font-medium text-purple-700 mb-0.5">
                  {t('milestone.arbiterRationale')}
                </p>
                <p className="text-xs text-purple-900 whitespace-pre-wrap">{milestone.resolutionRationale}</p>
              </div>
            )}

            {/* Payment released */}
            {milestone.paymentReleased && (
              <p className="text-xs text-green-600 font-medium mb-2">
                {t('milestone.released', { amount: stroopsToUsdc(milestone.paymentReleased) })}
              </p>
            )}

            {/* Actions */}
            <div className="flex flex-wrap gap-2 mt-3">
              {action.loading && (
                <div className="flex items-center gap-1.5 text-xs text-gray-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('milestone.processing')}
                </div>
              )}

              {canUnlock && !action.loading && (
                <UnlockAction engagement={engagement} milestone={milestone} action={action} />
              )}
              {userRole === "recruiter" && <RecruiterActions {...actionProps} />}
              {userRole === "company" && <CompanyActions {...actionProps} />}
              {userRole === "arbiter" && <ArbiterActions {...actionProps} />}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
