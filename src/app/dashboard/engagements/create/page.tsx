'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Plus, Trash2, Loader2, AlertCircle, Info, RotateCcw, X, ShieldCheck, ChevronRight, User, Briefcase, Layers, Copy } from 'lucide-react';
import Link from 'next/link';
import { StrKey } from '@stellar/stellar-sdk';
import { useQueryClient } from '@tanstack/react-query';
import { createEngagement } from '@/lib/stellar/contract';
import { engagementsApi } from '@/lib/api/services';
import { useAuthStore } from '@/lib/hooks/use-auth-store';
import { useParticipantEngagements } from '@/lib/hooks/use-participant-engagements';
import { engagementKeys } from '@/lib/query-keys';
import { generateEngagementId, LEDGERS_PER_DAY, usdcToStroops } from '@/lib/utils';
import { useI18n, useTranslations } from '@/lib/i18n';
import { isFederationAddress } from '@/lib/stellar/federation';
import { useEngagementDraft } from '@/lib/hooks/use-engagement-draft';
import { useOnline } from '@/lib/hooks/use-online';
import { useFederatedAddress, type FederatedAddressState } from '@/lib/hooks/use-federated-address';
import type { Engagement, MilestoneInput } from '@/types';

const USDC_ADDRESS = process.env.NEXT_PUBLIC_USDC_ADDRESS!;

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Default milestones, named in the active locale. */
function defaultMilestones(t: Translate): MilestoneInput[] {
  return [
    { name: t('create.milestones.defaults.placed'),      paymentPercent: 30, kind: 'PLACEMENT' },
    { name: t('create.milestones.defaults.retention30'), paymentPercent: 40, kind: 'RETENTION', retentionDays: 30 },
    { name: t('create.milestones.defaults.retention90'), paymentPercent: 30, kind: 'RETENTION', retentionDays: 90 },
  ];
}

// ── Helpers ────────────────────────────────────────────────────────────────────

/** True when s is a non-empty valid Ed25519 public key (G…). */
function isValidStellarAddress(s: string): boolean {
  return s.trim().length > 0 && StrKey.isValidEd25519PublicKey(s.trim());
}

/**
 * Returns an error message key when the amount string is invalid, otherwise null.
 * Rules: must be a positive number with at most 7 decimal places.
 */
function amountError(value: string): string | null {
  if (value.trim() === '') return 'create.errors.amountRequired';
  const num = Number(value);
  if (isNaN(num) || num <= 0) return 'create.errors.amountPositive';
  // Check decimal places ≤ 7
  const parts = value.split('.');
  if (parts.length === 2 && parts[1].length > 7) {
    return 'create.errors.amountDecimals';
  }
  return null;
}

/**
 * Returns an error message key when retentionDays is invalid, otherwise null.
 * Must be a positive integer.
 */
function retentionDaysError(value: number | undefined): string | null {
  if (value === undefined || value === null) return 'create.errors.retentionRequired';
  if (!Number.isInteger(value) || value <= 0) return 'create.errors.retentionWhole';
  return null;
}

/** Format a USDC amount with exactly two decimals in the active locale. */
function formatUsdc(value: number, locale: string): string {
  return value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Translated validation error for a (possibly federated) address input. */
function addressError(
  value: string,
  federation: Pick<FederatedAddressState, 'isFederated' | 'error'>,
  t: Translate,
): string | null {
  if (value.trim() === '') return null; // empty = pristine, no error yet
  if (federation.isFederated) {
    if (!isFederationAddress(value.trim())) return t('create.errors.federationFormat');
    return federation.error ? t('create.errors.federationLookup') : null;
  }
  if (!isValidStellarAddress(value)) return t('create.errors.invalidAddress');
  return null;
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function CreateEngagementPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cloneFromId = searchParams.get('cloneFrom');
  const { address } = useAuthStore();
  const participantEngagements = useParticipantEngagements();
  const online = useOnline();
  const queryClient = useQueryClient();
  const { t, locale } = useI18n();

  const [engagementId]   = useState(generateEngagementId);
  const [recruiterAddress, setRecruiterAddress] = useState('');
  const [arbiterAddress, setArbiterAddress]     = useState('');
  const [totalUsdc, setTotalUsdc]               = useState('');
  const [jobTitle, setJobTitle]                 = useState('');
  const [jobDescription, setJobDescription]     = useState('');
  const [salaryRange, setSalaryRange]           = useState('');
  const [location, setLocation]                 = useState('');
  const [milestones, setMilestones]             = useState<MilestoneInput[]>(() => defaultMilestones(t));
  const [loading, setLoading]                   = useState(false);
  const [txStep, setTxStep]                     = useState('');
  const [submitError, setSubmitError]           = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<Engagement[] | null>(null);

  /** Controls which screen is shown: the form or the pre-sign review. */
  const [step, setStep] = useState<'form' | 'review'>('form');

  // ── Draft autosave ───────────────────────────────────────────────────────────

  const draft = useEngagementDraft(address);

  /**
   * pendingDraft holds a loaded draft that the user hasn't yet acted on.
   * null = no draft exists, undefined = not yet checked (SSR / hydration guard).
   */
  const [pendingDraft, setPendingDraft] = useState<
    import('@/lib/hooks/use-engagement-draft').EngagementDraft | null | undefined
  >(undefined);

  // ── Clone prefill ────────────────────────────────────────────────────────────

  /**
   * clonedFrom is set once the source engagement has been fetched and its
   * fields applied. We store the source ID so the banner can show it.
   * null  = no clone in progress or clone already applied.
   */
  const [clonedFrom, setClonedFrom] = useState<string | null>(null);
  const [cloneLoading, setCloneLoading] = useState(false);
  const cloneFetched = useRef(false);

  useEffect(() => {
    if (!cloneFromId || cloneFetched.current) return;
    cloneFetched.current = true;
    setCloneLoading(true);
    engagementsApi.get(cloneFromId)
      .then((src) => {
        setJobTitle(src.jobTitle);
        setJobDescription(src.jobDescription ?? '');
        setSalaryRange(src.salaryRange ?? '');
        setLocation(src.location ?? '');
        setRecruiterAddress(src.recruiterAddress);
        setArbiterAddress(src.arbiterAddress);
        // Convert on-chain milestones back to MilestoneInput shape.
        // Amount (totalUsdc) is intentionally left blank.
        const clonedMilestones: MilestoneInput[] = src.milestones.map((m) => ({
          name: m.name,
          paymentPercent: m.paymentPercent,
          kind: m.kind === 'Retention' ? 'RETENTION' : 'PLACEMENT',
          retentionDays: m.retentionDays ?? undefined,
        }));
        setMilestones(clonedMilestones);
        setClonedFrom(src.id);
        // Suppress draft banner — clone data takes priority
        setPendingDraft(null);
      })
      .catch(() => {
        // Non-fatal: form just stays at defaults
      })
      .finally(() => setCloneLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloneFromId]);

  // On mount, check localStorage for a saved draft once the address is known.
  // We use a ref-guard so this fires at most once per page load even in
  // React Strict Mode's double-invoke.
  // Skip entirely when a cloneFrom param is present — the clone takes priority.
  const draftChecked = useRef(false);
  useEffect(() => {
    if (draftChecked.current || !address || cloneFromId) return;
    draftChecked.current = true;
    const saved = draft.load();
    setPendingDraft(saved); // null ⟹ no banner, non-null ⟹ show banner
  }, [address, draft, cloneFromId]);

  /** Collect current field values into the shape the hook expects. */
  const currentDraftValues = () => ({
    recruiterAddress,
    arbiterAddress,
    totalUsdc,
    jobTitle,
    jobDescription,
    salaryRange,
    location,
    milestones,
  });

  /** Called by every field setter so autosave fires on each keystroke. */
  const autosave = (patch: Partial<ReturnType<typeof currentDraftValues>>) => {
    // Only autosave once the user has dismissed (or there was never) a pending
    // draft — otherwise we'd overwrite a draft the user hasn't seen yet.
    if (pendingDraft !== undefined && pendingDraft !== null) return;
    draft.save({ ...currentDraftValues(), ...patch });
  };

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setRecruiterAddress(pendingDraft.recruiterAddress);
    setArbiterAddress(pendingDraft.arbiterAddress);
    setTotalUsdc(pendingDraft.totalUsdc);
    setJobTitle(pendingDraft.jobTitle);
    setJobDescription(pendingDraft.jobDescription);
    setSalaryRange(pendingDraft.salaryRange);
    setLocation(pendingDraft.location);
    setMilestones(pendingDraft.milestones);
    setPendingDraft(null); // banner gone, autosave now active
  };

  const discardDraft = () => {
    draft.discard();
    setPendingDraft(null); // banner gone, autosave now active
  };

  // ── Derived validation ───────────────────────────────────────────────────────

  // Federation addresses (name*domain.com) are resolved to G… keys; raw keys pass through.
  const recruiterFederation = useFederatedAddress(recruiterAddress);
  const arbiterFederation   = useFederatedAddress(arbiterAddress);

  /** The G… address used for validation and submission. */
  const resolvedRecruiter = recruiterFederation.isFederated
    ? recruiterFederation.resolved ?? ''
    : recruiterAddress.trim();
  const resolvedArbiter = arbiterFederation.isFederated
    ? arbiterFederation.resolved ?? ''
    : arbiterAddress.trim();

  const recruiterError = useMemo<string | null>(
    () => addressError(recruiterAddress, recruiterFederation, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recruiterAddress, recruiterFederation.isFederated, recruiterFederation.error, t],
  );

  const arbiterError = useMemo<string | null>(
    () => addressError(arbiterAddress, arbiterFederation, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arbiterAddress, arbiterFederation.isFederated, arbiterFederation.error, t],
  );

  /** Uniqueness errors — only shown when the individual field is otherwise valid. */
  const uniquenessErrors = useMemo<{ recruiter?: string; arbiter?: string }>(() => {
    const errors: { recruiter?: string; arbiter?: string } = {};
    const r = resolvedRecruiter;
    const ar = resolvedArbiter;
    const co = address?.trim() ?? '';

    if (r && isValidStellarAddress(r)) {
      if (co && r === co) errors.recruiter = t('create.errors.recruiterIsCompany');
      else if (ar && isValidStellarAddress(ar) && r === ar) errors.recruiter = t('create.errors.recruiterIsArbiter');
    }
    if (ar && isValidStellarAddress(ar)) {
      if (co && ar === co) errors.arbiter = t('create.errors.arbiterIsCompany');
    }
    return errors;
  }, [resolvedRecruiter, resolvedArbiter, address, t]);

  const amountErr = useMemo<string | null>(() => {
    if (totalUsdc.trim() === '') return null; // pristine
    const key = amountError(totalUsdc);
    return key ? t(key) : null;
  }, [totalUsdc, t]);

  const totalPercent = milestones.reduce((s, m) => s + (Number(m.paymentPercent) || 0), 0);
  const percentValid = totalPercent === 100;

  const totalStroops = useMemo<bigint | null>(() => {
    if (amountError(totalUsdc) !== null) return null;
    try { return usdcToStroops(totalUsdc); } catch { return null; }
  }, [totalUsdc]);

  /** Per-milestone retentionDays errors, keyed by index. */
  const milestoneRetentionErrors = useMemo<Record<number, string>>(() => {
    const errs: Record<number, string> = {};
    milestones.forEach((m, i) => {
      if (m.kind === 'RETENTION') {
        const err = retentionDaysError(m.retentionDays);
        if (err) errs[i] = t(err);
      }
    });
    return errs;
  }, [milestones, t]);

  /** True only when every required field passes all rules. */
  const formIsValid = useMemo<boolean>(() => {
    if (!jobTitle.trim()) return false;
    if (!resolvedRecruiter || !isValidStellarAddress(resolvedRecruiter)) return false;
    if (!resolvedArbiter || !isValidStellarAddress(resolvedArbiter)) return false;
    if (Object.keys(uniquenessErrors).length > 0) return false;
    if (amountError(totalUsdc) !== null) return false;
    if (!percentValid) return false;
    if (Object.keys(milestoneRetentionErrors).length > 0) return false;
    return true;
  }, [
    jobTitle, resolvedRecruiter, resolvedArbiter, uniquenessErrors,
    totalUsdc, percentValid, milestoneRetentionErrors,
  ]);

  // ── Milestone helpers ────────────────────────────────────────────────────────

  const retentionDays = milestones
    .filter((m) => m.kind === 'RETENTION')
    .map((m) => m.retentionDays ?? 30);

  const addMilestone = () => {
    const next = [...milestones, { name: '', paymentPercent: 0, kind: 'PLACEMENT' as const }];
    setMilestones(next);
    autosave({ milestones: next });
  };

  const removeMilestone = (i: number) => {
    const next = milestones.filter((_, idx) => idx !== i);
    setMilestones(next);
    autosave({ milestones: next });
  };

  const update = (i: number, field: keyof MilestoneInput, value: any) => {
    const next = milestones.map((m, idx) => idx === i ? { ...m, [field]: value } : m);
    setMilestones(next);
    autosave({ milestones: next });
  };

  // ── Submit / confirm ────────────────────────────────────────────────────────

  /** Called when the form's submit button is clicked — advances to the review step. */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address || !formIsValid || participantEngagements.isFetching) return;
    setSubmitError(null);
    setDuplicateWarning(null);

    const result = await participantEngagements.refetch();
    if (result.isError) {
      setSubmitError(t('create.errors.duplicateCheckFailed'));
      return;
    }

    const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
    const matches = (result.data ?? []).filter((engagement) =>
      (engagement.status === 'Active' || engagement.status === 'ReplacementRequested') &&
      normalize(engagement.companyAddress) === normalize(address) &&
      normalize(engagement.recruiterAddress) === normalize(resolvedRecruiter) &&
      normalize(engagement.jobTitle) === normalize(jobTitle),
    );
    if (matches.length > 0) {
      setDuplicateWarning(matches);
      return;
    }
    setStep('review');
  };

  const continueAfterDuplicateWarning = () => {
    setDuplicateWarning(null);
    setSubmitError(null);
    setStep('review');
  };

  /** Called from the review step — actually invokes Freighter and the backend. */
  const handleConfirm = async () => {
    if (!address || !formIsValid) return;
    setSubmitError(null);
    setLoading(true);
    let transactionSucceeded = false;

    try {
      setTxStep(t('create.submit.buildingTx'));
      const txHash = await createEngagement({
        callerAddress: address,
        engagementId,
        recruiter: resolvedRecruiter,
        arbiter: resolvedArbiter,
        tokenAddress: USDC_ADDRESS,
        totalAmount: usdcToStroops(totalUsdc),
        jobTitle,
        milestones,
        retentionDays,
      });
      transactionSucceeded = true;

      setTxStep(t('create.submit.savingBackend'));
      await engagementsApi.create({
        engagementId,
        companyAddress: address,
        recruiterAddress: resolvedRecruiter,
        arbiterAddress: resolvedArbiter,
        tokenAddress: USDC_ADDRESS,
        totalAmount: usdcToStroops(totalUsdc).toString(),
        jobTitle,
        jobDescription: jobDescription || undefined,
        salaryRange: salaryRange || undefined,
        location: location || undefined,
        milestones,
        retentionDays,
        txHash,
      });

      await queryClient.invalidateQueries({ queryKey: engagementKeys.all });
      router.push(`/dashboard/engagements/${engagementId}`);
      draft.discard();
    } catch (err: any) {
      if (transactionSucceeded) {
        await queryClient.invalidateQueries({ queryKey: engagementKeys.all });
      }
      setSubmitError(err?.message ?? t('create.errors.transactionFailed'));
      // Drop back to the review step so the user sees the error and can retry.
      setStep('review');
    } finally {
      setLoading(false);
      setTxStep('');
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────────

  // Per-milestone USDC amounts, computed for the review screen.
  const totalUsdcNum = parseFloat(totalUsdc) || 0;
  const milestoneUsdcAmounts = milestones.map((m) =>
    formatUsdc((totalUsdcNum * (Number(m.paymentPercent) || 0)) / 100, locale),
  );

  if (step === 'review') {
    return (
      <div className="max-w-2xl">
        {/* Back link */}
        <button
          type="button"
          onClick={() => { setStep('form'); setSubmitError(null); }}
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-5 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('create.review.backToForm')}
        </button>

        {/* Heading */}
        <div className="flex items-center gap-3 mb-1">
          <ShieldCheck className="w-5 h-5 text-brand-600" />
          <h1 className="text-xl font-semibold text-gray-900">{t('create.review.title')}</h1>
        </div>
        <p className="text-sm text-gray-500 mb-6">
          {t('create.review.intro')}
        </p>

        {/* Error (from a failed confirm attempt) */}
        {submitError && (
          <div className="mb-5 p-4 rounded-xl bg-red-50 border border-red-100 flex gap-3">
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-red-700">{submitError}</p>
          </div>
        )}

        {duplicateWarning && (
          <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4" role="alert">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-900">
                  {t('create.review.duplicate.title')}
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  {t('create.review.duplicate.body')}
                </p>
                <ul className="mt-2 space-y-1">
                  {duplicateWarning.map((engagement) => (
                    <li key={engagement.id}>
                      <Link
                        href={`/dashboard/engagements/${engagement.id}`}
                        className="text-sm font-medium text-amber-900 underline underline-offset-2 hover:text-amber-700"
                      >
                        {t('create.review.duplicate.viewExisting', { title: engagement.jobTitle, id: engagement.id })}
                      </Link>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={continueAfterDuplicateWarning}
                  className="btn-primary mt-4"
                >
                  {t('create.review.duplicate.continue')}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-5">

          {/* ── Amount highlight ── */}
          <div className="card p-5 border border-brand-200 bg-brand-50/40">
            <p className="text-xs text-brand-700 font-medium uppercase tracking-wide mb-1">
              {t('create.review.totalLeaving')}
            </p>
            <p className="text-3xl font-bold text-brand-800">
              {formatUsdc(parseFloat(totalUsdc), locale)}
              <span className="text-base font-semibold text-brand-600 ml-1.5">USDC</span>
            </p>
            <p className="text-xs text-brand-600 mt-1">
              {t('create.review.lockedNote')}
            </p>
          </div>

          {/* ── Job details ── */}
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <Briefcase className="w-4 h-4 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900">{t('create.review.jobDetails')}</h2>
            </div>
            <dl className="space-y-2.5">
              <ReviewRow label={t('create.review.engagementId')} value={<span className="font-mono text-xs">{engagementId}</span>} />
              <ReviewRow label={t('create.review.jobTitle')}     value={jobTitle} />
              {salaryRange    && <ReviewRow label={t('create.review.salaryRange')} value={salaryRange} />}
              {location       && <ReviewRow label={t('create.review.location')}    value={location} />}
              {jobDescription && <ReviewRow label={t('create.review.description')} value={<span className="whitespace-pre-wrap">{jobDescription}</span>} />}
            </dl>
          </div>

          {/* ── Parties ── */}
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <User className="w-4 h-4 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900">{t('create.review.parties')}</h2>
            </div>
            <dl className="space-y-2.5">
              <ReviewRow label={t('create.review.company')}   value={<span className="font-mono text-xs break-all">{address}</span>} />
              <ReviewRow label={t('create.review.recruiter')} value={<ReviewAddress input={recruiterAddress} resolved={resolvedRecruiter} />} />
              <ReviewRow label={t('create.review.arbiter')}   value={<ReviewAddress input={arbiterAddress} resolved={resolvedArbiter} />} />
            </dl>
          </div>

          {/* ── Milestones ── */}
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <Layers className="w-4 h-4 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900">{t('create.review.milestones')}</h2>
            </div>
            <div className="space-y-2">
              {milestones.map((m, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center flex-shrink-0 ${
                      m.kind === 'PLACEMENT' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'
                    }`}>
                      {i + 1}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{m.name || <span className="italic text-gray-400">{t('create.review.unnamed')}</span>}</p>
                      <p className="text-xs text-gray-400">
                        {m.kind === 'PLACEMENT'
                          ? t('create.milestones.placement')
                          : t('create.review.retentionDays', { days: m.retentionDays ?? 30 })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-semibold text-gray-900">{milestoneUsdcAmounts[i]} USDC</p>
                    <p className="text-xs text-gray-400">{m.paymentPercent}%</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals row */}
            <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100 px-1">
              <span className="text-xs font-medium text-gray-500">{t('create.review.total')}</span>
              <span className="text-sm font-bold text-gray-900">
                {formatUsdc(parseFloat(totalUsdc), locale)} USDC
              </span>
            </div>
          </div>

          {/* ── Actions ── */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { setStep('form'); setSubmitError(null); }}
              className="btn-secondary min-h-[44px] flex items-center justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('create.back')}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleConfirm}
              className="btn-primary flex-1"
            >
              {loading ? (
                <><Loader2 className="w-4 h-4 animate-spin" />{txStep || t('create.submit.processing')}</>
              ) : (
                <><ShieldCheck className="w-4 h-4" />{t('create.review.confirm')}</>
              )}
            </button>
          </div>

          <p className="text-xs text-gray-400 text-center">
            {t('create.review.footer')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <Link href="/dashboard/engagements"
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-5 transition-colors">
        <ArrowLeft className="w-4 h-4" />
        {t('create.back')}
      </Link>

      <h1 className="text-xl font-semibold text-gray-900 mb-1">{t('create.title')}</h1>
      <p className="text-sm text-gray-500 mb-6">
        {t('create.intro')}
      </p>

      {submitError && (
        <div className="mb-5 p-4 rounded-xl bg-red-50 border border-red-100 flex gap-3">
          <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-700">{submitError}</p>
        </div>
      )}

      {/* ── Clone banner ── */}
      {cloneLoading && (
        <div className="mb-5 p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-center gap-3">
          <Loader2 className="w-4 h-4 text-sky-500 animate-spin flex-shrink-0" />
          <p className="text-sm text-sky-800">{t('create.clone.loading')}</p>
        </div>
      )}
      {clonedFrom && !cloneLoading && (
        <div className="mb-5 p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-start gap-3">
          <Copy className="w-4 h-4 text-sky-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-sky-900">{t('create.clone.clonedFrom', { id: clonedFrom })}</p>
            <p className="text-xs text-sky-700 mt-0.5">
              {t('create.clone.body')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setClonedFrom(null)}
            className="text-sky-400 hover:text-sky-600 transition-colors flex-shrink-0"
            aria-label={t('create.clone.dismiss')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── Draft restore banner ── */}
      {pendingDraft && (
        <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
          <RotateCcw className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-amber-900">{t('create.draft.title')}</p>
            <p className="text-xs text-amber-700 mt-0.5">
              {t('create.draft.savedAt', { date: new Date(pendingDraft.savedAt).toLocaleString(locale) })}{' '}
              {t('create.draft.body')}
            </p>
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={restoreDraft}
                className="btn-primary text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('create.draft.restore')}
              </button>
              <button
                type="button"
                onClick={discardDraft}
                className="btn-ghost text-xs"
              >
                <X className="w-3.5 h-3.5" />
                {t('create.draft.discard')}
              </button>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>

        {/* ── Job details ── */}
        <div className="card p-5">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">{t('create.job.heading')}</h2>
          <div className="space-y-4">
            <div>
              <label className="label">{t('create.job.engagementId')}</label>
              <input value={engagementId} readOnly
                className="input bg-gray-50 text-gray-500 font-mono text-xs" />
              <p className="text-xs text-gray-400 mt-1">{t('create.job.engagementIdHelp')}</p>
            </div>

            <div>
              <label className="label">{t('create.job.title')} <span className="text-red-500">*</span></label>
              <input placeholder={t('create.job.titlePlaceholder')} value={jobTitle}
                onChange={(e) => {
                  setJobTitle(e.target.value);
                  setDuplicateWarning(null);
                  autosave({ jobTitle: e.target.value });
                }}
                required className="input" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{t('create.job.salaryRange')}</label>
                <input placeholder={t('create.job.salaryRangePlaceholder')} value={salaryRange}
                  onChange={(e) => { setSalaryRange(e.target.value); autosave({ salaryRange: e.target.value }); }}
                  className="input" />
              </div>
              <div>
                <label className="label">{t('create.job.location')}</label>
                <input placeholder={t('create.job.locationPlaceholder')} value={location}
                  onChange={(e) => { setLocation(e.target.value); autosave({ location: e.target.value }); }}
                  className="input" />
              </div>
            </div>

            <div>
              <label className="label">{t('create.job.description')}</label>
              <textarea placeholder={t('create.job.descriptionPlaceholder')} value={jobDescription}
                onChange={(e) => { setJobDescription(e.target.value); autosave({ jobDescription: e.target.value }); }}
                rows={3} className="input resize-none" />
            </div>

            <div>
              <label className="label">{t('create.job.totalFee')} <span className="text-red-500">*</span></label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder={t('create.job.totalFeePlaceholder')}
                value={totalUsdc}
                onChange={(e) => { setTotalUsdc(e.target.value); autosave({ totalUsdc: e.target.value }); }}
                aria-invalid={amountErr !== null}
                className={`input ${amountErr ? 'border-red-400 focus:ring-red-300' : ''}`}
              />
              {amountErr && <FieldError message={amountErr} />}
            </div>
          </div>
        </div>

        {/* ── Parties ── */}
        <div className="card p-5">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">{t('create.parties.heading')}</h2>
          <div className="space-y-4">
            <div>
              <label className="label">{t('create.parties.company')}</label>
              <input value={address ?? ''} readOnly
                className="input bg-gray-50 text-gray-500 font-mono text-xs" />
            </div>

            <div>
              <label className="label">{t('create.parties.recruiter')} <span className="text-red-500">*</span></label>
              <input
                placeholder={t('create.parties.addressPlaceholder')}
                value={recruiterAddress}
                onChange={(e) => {
                  setRecruiterAddress(e.target.value);
                  setDuplicateWarning(null);
                  autosave({ recruiterAddress: e.target.value });
                }}
                aria-invalid={!!(recruiterError || uniquenessErrors.recruiter)}
                className={`input font-mono text-xs ${
                  (recruiterError || uniquenessErrors.recruiter) ? 'border-red-400 focus:ring-red-300' : ''
                }`}
              />
              <FederationStatus state={recruiterFederation} />
              {recruiterError    && <FieldError message={recruiterError} />}
              {!recruiterError && uniquenessErrors.recruiter && <FieldError message={uniquenessErrors.recruiter} />}
            </div>

            <div>
              <label className="label">{t('create.parties.arbiter')} <span className="text-red-500">*</span></label>
              <input
                placeholder={t('create.parties.addressPlaceholder')}
                value={arbiterAddress}
                onChange={(e) => { setArbiterAddress(e.target.value); autosave({ arbiterAddress: e.target.value }); }}
                aria-invalid={!!(arbiterError || uniquenessErrors.arbiter)}
                className={`input font-mono text-xs ${
                  (arbiterError || uniquenessErrors.arbiter) ? 'border-red-400 focus:ring-red-300' : ''
                }`}
              />
              <FederationStatus state={arbiterFederation} />
              {arbiterError    && <FieldError message={arbiterError} />}
              {!arbiterError && uniquenessErrors.arbiter && <FieldError message={uniquenessErrors.arbiter} />}
              <p className="text-xs text-gray-400 mt-1">{t('create.parties.arbiterHelp')}</p>
            </div>
          </div>
        </div>

        {/* ── Milestones ── */}
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-gray-900">{t('create.milestones.heading')}</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {t('create.milestones.help')}
              </p>
            </div>
            {/* Running total badge */}
            <span className={`text-xs font-medium px-2 py-1 rounded-lg ${
              percentValid ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
            }`}>
              {totalPercent}% / 100%
            </span>
          </div>

          {!percentValid && (
            <FieldError
              message={
                totalPercent < 100
                  ? t('create.errors.percentUnder', { remaining: 100 - totalPercent })
                  : t('create.errors.percentOver', { over: totalPercent - 100 })
              }
            />
          )}

          <div className="space-y-3 mb-4 mt-3">
            {milestones.map((m, i) => (
              <div key={i} className={`p-3 rounded-xl border bg-gray-50 ${
                milestoneRetentionErrors[i] ? 'border-red-300' : 'border-gray-100'
              }`}>
                <div className="flex items-center gap-2 mb-2.5">
                  <div className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center flex-shrink-0 ${
                    m.kind === 'PLACEMENT' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    {i + 1}
                  </div>
                  <select
                    value={m.kind}
                    onChange={(e) => update(i, 'kind', e.target.value as 'PLACEMENT' | 'RETENTION')}
                    className="input py-1.5 w-auto text-xs min-h-[44px]"
                  >
                    <option value="PLACEMENT">{t('create.milestones.placement')}</option>
                    <option value="RETENTION">{t('create.milestones.retention')}</option>
                  </select>
                  {milestones.length > 1 && (
                    <button type="button" onClick={() => removeMilestone(i)}
                      aria-label={t('create.milestones.remove')}
                      className="ml-auto p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input placeholder={t('create.milestones.namePlaceholder')} value={m.name}
                    onChange={(e) => update(i, 'name', e.target.value)}
                    required className="input flex-1 text-xs" />
                  <div className="relative w-20">
                    <input
                      type="number" min="1" max="100"
                      value={m.paymentPercent}
                      onChange={(e) => update(i, 'paymentPercent', Number(e.target.value))}
                      required className="input pr-6 text-xs"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">%</span>
                  </div>
                  {totalStroops !== null && (
                    <span className="text-xs text-gray-500 whitespace-nowrap">
                      = {formatUsdc(Number((totalStroops * BigInt(Math.max(0, Number(m.paymentPercent) || 0))) / 100n) / 10_000_000, locale)} USDC
                    </span>
                  )}
                  {m.kind === 'RETENTION' && (
                    <div className="relative flex-1 sm:w-24 sm:flex-none">
                      <input type="number" min="1" max="365" value={m.retentionDays ?? 30}
                        onChange={(e) => update(i, 'retentionDays', Number(e.target.value))}
                        required className="input pr-6 text-xs w-full min-h-[44px]" />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">{t('create.milestones.daysSuffix')}</span>
                    </div>
                  )}
                </div>

                {m.kind === 'RETENTION' && milestoneRetentionErrors[i] && (
                  <FieldError message={milestoneRetentionErrors[i]} />
                )}

                {m.kind === 'RETENTION' && !milestoneRetentionErrors[i] && (
                  <p className="text-[10px] text-amber-600 mt-1.5 flex items-center gap-1">
                    <Info className="w-3 h-3" />
                    {t('create.milestones.unlocksAfter', {
                      days: m.retentionDays ?? 30,
                      ledger: ((m.retentionDays ?? 30) * LEDGERS_PER_DAY).toLocaleString(locale),
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>

          <button type="button" onClick={addMilestone} className="btn-ghost text-xs">
            <Plus className="w-3.5 h-3.5" />
            {t('create.milestones.add')}
          </button>
        </div>

        {/* ── Submit ── */}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={loading || !formIsValid || !online || participantEngagements.isLoading || participantEngagements.isFetching}
            className="btn-primary flex-1"
          >
            {participantEngagements.isLoading || participantEngagements.isFetching ? (
              <><Loader2 className="w-4 h-4 animate-spin" />{t('create.submit.checking')}</>
            ) : loading ? (
              <><Loader2 className="w-4 h-4 animate-spin" />{txStep || t('create.submit.processing')}</>
            ) : (
              <><ChevronRight className="w-4 h-4" />{t('create.submit.review')}</>
            )}
          </button>
          <Link href="/dashboard/engagements" className="btn-secondary text-center min-h-[44px] flex items-center justify-center">{t('create.submit.cancel')}</Link>
        </div>

        <p className="text-xs text-gray-400 text-center">
          {t('create.submit.reviewHint')}
        </p>
      </form>
    </div>
  );
}

// ── Small helper components ────────────────────────────────────────────────────

/** Shows the federation lookup progress / resolved G… address under an address input. */
function FederationStatus({ state }: { state: FederatedAddressState }) {
  const t = useTranslations();
  if (!state.isFederated) return null;
  if (state.resolving) {
    return (
      <p className="mt-1 flex items-center gap-1 text-xs text-gray-400">
        <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" />
        {t('create.parties.resolving')}
      </p>
    );
  }
  if (!state.resolved) return null;
  return (
    <p className="mt-1 flex items-start gap-1 text-xs text-green-700">
      <ShieldCheck className="w-3 h-3 mt-0.5 flex-shrink-0" />
      <span>
        {t('create.parties.resolvesTo')} <span className="font-mono break-all">{state.resolved}</span>
      </span>
    </p>
  );
}

/** Review-step address: shows the federation name alongside the resolved key. */
function ReviewAddress({ input, resolved }: { input: string; resolved: string }) {
  const typed = input.trim();
  return (
    <span className="font-mono text-xs break-all">
      {resolved}
      {typed !== resolved && (
        <span className="block font-sans text-gray-400">{typed}</span>
      )}
    </span>
  );
}

function FieldError({ message }: { message: string }) {
  return (
    <p role="alert" className="mt-1 flex items-center gap-1 text-xs text-red-600">
      <AlertCircle className="w-3 h-3 flex-shrink-0" />
      {message}
    </p>
  );
}

function ReviewRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-xs text-gray-400 flex-shrink-0 w-32">{label}</dt>
      <dd className="text-xs text-gray-900 text-right min-w-0">{value}</dd>
    </div>
  );
}
