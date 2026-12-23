'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, RefreshCw, Loader2, AlertTriangle, Copy, Share2, Printer,
  Archive, ArchiveRestore,
} from 'lucide-react';
import Link from 'next/link';
import axios from 'axios';
import { engagementsApi } from '@/lib/api/services';
import { useAuthStore } from '@/lib/hooks/use-auth-store';
import { useEngagementArchive } from '@/lib/hooks/use-engagement-archive';
import { useI18n } from '@/lib/i18n';
import { engagementKeys, timerKeys } from '@/lib/query-keys';
import { MilestoneTimeline } from '@/components/milestones/MilestoneTimeline';
import { EngagementMeta } from '@/components/engagements/EngagementMeta';
import { EngagementProgress } from '@/components/engagements/EngagementProgress';
import { ReplacementBanner } from '@/components/engagements/ReplacementBanner';
import { ChainEventFeed } from '@/components/engagements/ChainEventFeed';
import { EngagementNotes } from '@/components/engagements/EngagementNotes';
import { ShareEngagementModal } from '@/components/engagements/ShareEngagementModal';
import { EngagementDetailSkeleton } from '@/components/ui/Skeleton';
import {
  engagementStatusBadge,
  stroopsToExactUsdc,
  explorerTxUrl,
} from "@/lib/utils";
import { toReadableError } from "@/lib/utils/toast-error";
import type { ChainEvent, Engagement, Milestone } from '@/types';

const PAYOUT_EVENTS = new Set(["MilestoneConfirmed", "DisputeResolved", "PaymentReleased"]);

function findMilestonePayoutTx(events: ChainEvent[] | undefined, milestone: Milestone): string | null {
  if (!events) return null;
  const matches = events
    .filter((event) => {
      const rawIndex = event.payload?.milestoneIndex
        ?? event.payload?.milestone_index
        ?? event.payload?.index;
      const eventIndex = typeof rawIndex === 'string' ? Number(rawIndex) : rawIndex;
      return PAYOUT_EVENTS.has(event.eventName)
        && typeof eventIndex === 'number'
        && eventIndex === milestone.milestoneIndex;
    })
    .sort((a, b) => b.ledger - a.ledger);
  return matches[0]?.txHash ?? null;
}

function milestonePayout(engagement: Engagement, milestone: Milestone): bigint {
  const released = milestone.paymentReleased ? BigInt(milestone.paymentReleased) : 0n;
  if (released > 0n) return released;
  return (
    BigInt(engagement.totalAmount) * BigInt(Math.round(milestone.paymentPercent))
  ) / 100n;
}

function EngagementStatement({ engagement }: { engagement: Engagement }) {
  const { t, formatDate } = useI18n();
  const [generatedAt, setGeneratedAt] = useState('');
  const released = BigInt(engagement.releasedAmount || '0');
  const total = BigInt(engagement.totalAmount || '0');

  useEffect(() => {
    setGeneratedAt(formatDate(new Date().toISOString()));
  }, [formatDate]);

  return (
    <article className="print-only engagement-statement">
      <header className="statement-header">
        <div>
          <p className="statement-eyebrow">{t('engagement.statement.eyebrow')}</p>
          <h1>{t('engagement.statement.title')}</h1>
          <p className="statement-id">{engagement.id}</p>
        </div>
        <div className="statement-generated">
          <span>{t('engagement.statement.generated')}</span>
          <strong>{generatedAt}</strong>
        </div>
      </header>

      <section className="statement-section">
        <h2>{t('engagement.statement.parties')}</h2>
        <dl className="statement-grid">
          <div><dt>{t('engagement.roles.company')}</dt><dd>{engagement.companyAddress}</dd></div>
          <div><dt>{t('engagement.roles.recruiter')}</dt><dd>{engagement.recruiterAddress}</dd></div>
          <div><dt>{t('engagement.roles.arbiter')}</dt><dd>{engagement.arbiterAddress}</dd></div>
        </dl>
      </section>

      <section className="statement-section">
        <h2>{t('engagement.statement.jobDetails')}</h2>
        <dl className="statement-grid">
          <div><dt>{t('engagement.statement.role')}</dt><dd>{engagement.jobTitle}</dd></div>
          {engagement.location && <div><dt>{t('engagement.statement.location')}</dt><dd>{engagement.location}</dd></div>}
          {engagement.salaryRange && <div><dt>{t('engagement.statement.salaryRange')}</dt><dd>{engagement.salaryRange}</dd></div>}
          <div><dt>{t('engagement.statement.engagementStatus')}</dt><dd>{t(`engagement.status.${engagement.status}`)}</dd></div>
          <div><dt>{t('engagement.statement.created')}</dt><dd>{formatDate(engagement.createdAt)}</dd></div>
        </dl>
        {engagement.jobDescription && (
          <p className="statement-description">{engagement.jobDescription}</p>
        )}
      </section>

      <section className="statement-totals">
        <div>
          <span>{t('engagement.statement.totalEscrowed')}</span>
          <strong>${stroopsToExactUsdc(total)} USDC</strong>
        </div>
        <div>
          <span>{t('engagement.statement.released')}</span>
          <strong>${stroopsToExactUsdc(released)} USDC</strong>
        </div>
        <div>
          <span>{t('engagement.statement.remaining')}</span>
          <strong>${stroopsToExactUsdc(total - released)} USDC</strong>
        </div>
      </section>

      <section className="statement-section">
        <h2>{t('engagement.statement.milestonePayouts')}</h2>
        <table className="statement-table">
          <thead>
            <tr>
              <th>{t('engagement.statement.milestone')}</th>
              <th>{t('engagement.statement.payout')}</th>
              <th>{t('engagement.statement.releaseDate')}</th>
              <th>{t('engagement.statement.transaction')}</th>
            </tr>
          </thead>
          <tbody>
            {engagement.milestones.map((milestone) => {
              const isReleased = milestone.paymentReleased
                ? BigInt(milestone.paymentReleased) > 0n
                : false;
              const releaseDate = isReleased
                ? milestone.confirmedAt ?? milestone.updatedAt
                : null;
              const txHash = findMilestonePayoutTx(engagement.events, milestone);
              return (
                <tr key={milestone.id} className="statement-row">
                  <td>
                    <strong>{milestone.name}</strong>
                    <span className="statement-subtext">
                      {t(`milestone.kind.${milestone.kind}`)} · {milestone.paymentPercent}%
                    </span>
                  </td>
                  <td>
                    ${stroopsToExactUsdc(milestonePayout(engagement, milestone))}
                    {!isReleased && <span className="statement-subtext">{t('engagement.statement.planned')}</span>}
                  </td>
                  <td>{releaseDate ? formatDate(releaseDate) : t('engagement.statement.notReleased')}</td>
                  <td>
                    {txHash ? (
                      <a href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer">
                        {txHash}
                      </a>
                    ) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </article>
  );
}

export default function EngagementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { address } = useAuthStore();
  const { t, timeAgo } = useI18n();
  const {
    archivedIds,
    archive,
    unarchive,
    ready: archiveReady,
  } = useEngagementArchive(address);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const engagementQuery = useQuery({
    queryKey: engagementKeys.detail(id),
    queryFn: () => engagementsApi.get(id),
    enabled: !!id,
    retry: false,
  });
  const engagement = engagementQuery.data;
  const loading = engagementQuery.isLoading;
  const error = engagementQuery.isError
    ? toReadableError(engagementQuery.error)
    : null;
  const notFound =
    engagementQuery.isError &&
    ((axios.isAxiosError(engagementQuery.error) &&
      engagementQuery.error.response?.status === 404) ||
      (engagementQuery.error as { response?: { status?: number } })?.response
        ?.status === 404 ||
      (engagementQuery.error as { status?: number })?.status === 404);
  const load = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: engagementKeys.all }),
      queryClient.invalidateQueries({ queryKey: timerKeys.all }),
    ]);
  }, [queryClient]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await engagementsApi.sync(id);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  if (loading) return <EngagementDetailSkeleton />;

  if (notFound)
    return (
      <div className="text-center py-16">
        <p className="text-gray-500">{t('engagement.detail.notFound')}</p>
        <Link
          href="/dashboard/engagements"
          className="btn-secondary mt-4 inline-flex"
        >
          {t('engagement.detail.backToList')}
        </Link>
      </div>
    );

  if (error || !engagement)
    return (
      <div>
        <Link
          href="/dashboard/engagements"
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-5 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('engagement.detail.allEngagements')}
        </Link>
        <div className="card p-12 text-center max-w-lg mx-auto">
          <AlertTriangle className="w-8 h-8 text-red-500 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-gray-900 mb-1">
            {t('engagement.detail.loadFailed')}
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            {error || t('engagement.detail.loadFailedBody')}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => engagementQuery.refetch()}
              className="btn-primary inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              {t('engagement.detail.retry')}
            </button>
            <Link
              href="/dashboard/engagements"
              className="btn-secondary inline-flex"
            >
              {t('engagement.detail.backToList')}
            </Link>
          </div>
        </div>
      </div>
    );

  // Detect user role
  const isCompany = address === engagement.companyAddress;
  const isRecruiter = address === engagement.recruiterAddress;
  const isArbiter = address === engagement.arbiterAddress;
  const userRole = isCompany
    ? "company"
    : isRecruiter
      ? "recruiter"
      : isArbiter
        ? "arbiter"
        : "observer";
  const isParticipant = isCompany || isRecruiter || isArbiter;
  const canArchive =
    isParticipant &&
    (engagement.status === 'Completed' || engagement.status === 'Cancelled');
  const isArchived = archivedIds.has(engagement.id);

  return (
    <div className="engagement-detail-page">
      <Link
        href="/dashboard/engagements"
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-5 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        {t('engagement.detail.allEngagements')}
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h1 className="text-xl font-semibold text-gray-900 font-mono">
              {engagement.id}
            </h1>
            <span className={engagementStatusBadge(engagement.status)}>
              {t(`engagement.status.${engagement.status}`)}
            </span>
            <span
              className={`badge ${
                userRole === "company"
                  ? "badge-company"
                  : userRole === "recruiter"
                    ? "badge-recruiter"
                    : userRole === "arbiter"
                      ? "badge-arbiter"
                      : "badge-pending"
              } capitalize`}
            >
              {t(`engagement.roles.${userRole}`)}
            </span>
          </div>
          <p className="text-sm font-medium text-gray-700">
            {engagement.jobTitle}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            {t('engagement.detail.created', { time: timeAgo(engagement.createdAt) })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canArchive && archiveReady && (
            <button
              onClick={() =>
                isArchived
                  ? unarchive(engagement.id)
                  : archive(engagement.id)
              }
              className="btn-secondary text-xs"
              title={isArchived ? t('engagement.detail.unarchiveTitle') : t('engagement.detail.archiveTitle')}
            >
              {isArchived ? (
                <ArchiveRestore className="w-3.5 h-3.5" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              {isArchived ? t('engagement.detail.unarchive') : t('engagement.detail.archive')}
            </button>
          )}
          {isCompany && (
            <button
              onClick={() =>
                router.push(
                  `/dashboard/engagements/create?cloneFrom=${engagement.id}`,
                )
              }
              className="btn-secondary text-xs"
              title={t('engagement.detail.cloneTitle')}
            >
              <Copy className="w-3.5 h-3.5" />
              {t('engagement.detail.clone')}
            </button>
          )}
          <button
            onClick={() => setShareOpen(true)}
            className="btn-secondary text-xs"
            title={t('engagement.detail.shareTitle')}
          >
            <Share2 className="w-3.5 h-3.5" />
            {t('engagement.detail.share')}
          </button>
          <button
            onClick={() => window.print()}
            className="btn-secondary text-xs"
            title={t('engagement.detail.printTitle')}
          >
            <Printer className="w-3.5 h-3.5" />
            {t('engagement.detail.print')}
          </button>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="btn-secondary text-xs"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {t('engagement.detail.sync')}
          </button>
        </div>
      </div>

      <ShareEngagementModal
        engagementId={engagement.id}
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
      />

      {/* Replacement banner */}
      {engagement.status === "ReplacementRequested" && (
        <ReplacementBanner
          engagement={engagement}
          userRole={userRole}
          onUpdate={load}
        />
      )}

      {/* Progress */}
      <EngagementProgress engagement={engagement} onSync={handleSync} />

      {/* Milestones */}
      <div className="mt-5">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">
          {t('engagement.detail.milestones')}
        </h2>
        <MilestoneTimeline
          engagement={engagement}
          userRole={userRole}
          onUpdate={load}
        />
      </div>

      {/* Meta */}
      <div className="mt-5">
        <EngagementMeta engagement={engagement} />
      </div>

      <EngagementNotes
        engagement={engagement}
        userRole={userRole}
        address={address}
      />

      {/* On-chain activity feed */}
      {engagement.events && engagement.events.length > 0 && (
        <div className="mt-5">
          <ChainEventFeed events={engagement.events} />
        </div>
      )}
      <EngagementStatement engagement={engagement} />
    </div>
  );
}
