'use client';

/**
 * useCreateEngagementForm
 *
 * State, validation, draft autosave, clone prefill and the transaction call
 * for the create-engagement page.
 */

import { useState, useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { createEngagement } from '@/lib/stellar/contract';
import { engagementsApi } from '@/lib/api/services';
import { useAuthStore } from '@/lib/hooks/use-auth-store';
import { useParticipantEngagements } from '@/lib/hooks/use-participant-engagements';
import { engagementKeys } from '@/lib/query-keys';
import { generateEngagementId, usdcToStroops } from '@/lib/utils';
import { useEngagementDraft, type EngagementDraft } from '@/lib/hooks/use-engagement-draft';
import { useOnline } from '@/lib/hooks/use-online';
import { useFederatedAddress } from '@/lib/hooks/use-federated-address';
import {
  addressFieldError,
  amountError,
  getMilestoneRetentionErrors,
  getTotalPercent,
  getUniquenessErrors,
  isEngagementFormValid,
} from '@/lib/utils/engagement-validation';
import type { Engagement, MilestoneInput } from '@/types';

const USDC_ADDRESS = process.env.NEXT_PUBLIC_USDC_ADDRESS!;

export const DEFAULT_MILESTONES: MilestoneInput[] = [
  { name: 'Candidate Placed',  paymentPercent: 30, kind: 'PLACEMENT' },
  { name: '30-Day Retention',  paymentPercent: 40, kind: 'RETENTION', retentionDays: 30 },
  { name: '90-Day Retention',  paymentPercent: 30, kind: 'RETENTION', retentionDays: 90 },
];

/** The form fields persisted in the draft. */
export type CreateEngagementValues = Omit<EngagementDraft, 'savedAt'>;

const INITIAL_VALUES: CreateEngagementValues = {
  recruiterAddress: '',
  arbiterAddress: '',
  totalUsdc: '',
  jobTitle: '',
  jobDescription: '',
  salaryRange: '',
  location: '',
  milestones: DEFAULT_MILESTONES,
};

export function useCreateEngagementForm(cloneFromId: string | null) {
  const router = useRouter();
  const { address } = useAuthStore();
  const participantEngagements = useParticipantEngagements();
  const online = useOnline();
  const queryClient = useQueryClient();

  const [engagementId]                          = useState(generateEngagementId);
  const [values, setValues]                     = useState<CreateEngagementValues>(INITIAL_VALUES);
  const [loading, setLoading]                   = useState(false);
  const [txStep, setTxStep]                     = useState('');
  const [submitError, setSubmitError]           = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<Engagement[] | null>(null);

  /** Controls which screen is shown: the form or the pre-sign review. */
  const [step, setStep] = useState<'form' | 'review'>('form');

  const { recruiterAddress, arbiterAddress, totalUsdc, jobTitle, milestones } = values;

  // ── Draft autosave ───────────────────────────────────────────────────────────

  const draft = useEngagementDraft(address);

  /**
   * pendingDraft holds a loaded draft that the user hasn't yet acted on.
   * null = no draft exists, undefined = not yet checked (SSR / hydration guard).
   */
  const [pendingDraft, setPendingDraft] = useState<EngagementDraft | null | undefined>(undefined);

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
        // Convert on-chain milestones back to MilestoneInput shape.
        // Amount (totalUsdc) is intentionally left blank.
        const clonedMilestones: MilestoneInput[] = src.milestones.map((m) => ({
          name: m.name,
          paymentPercent: m.paymentPercent,
          kind: m.kind === 'Retention' ? 'RETENTION' : 'PLACEMENT',
          retentionDays: m.retentionDays ?? undefined,
        }));
        setValues((prev) => ({
          ...prev,
          jobTitle: src.jobTitle,
          jobDescription: src.jobDescription ?? '',
          salaryRange: src.salaryRange ?? '',
          location: src.location ?? '',
          recruiterAddress: src.recruiterAddress,
          arbiterAddress: src.arbiterAddress,
          milestones: clonedMilestones,
        }));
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

  /** Called by every field setter so autosave fires on each keystroke. */
  const autosave = (patch: Partial<CreateEngagementValues>) => {
    // Only autosave once the user has dismissed (or there was never) a pending
    // draft — otherwise we'd overwrite a draft the user hasn't seen yet.
    if (pendingDraft !== undefined && pendingDraft !== null) return;
    draft.save({ ...values, ...patch });
  };

  /** Update one field and autosave the draft. */
  const setField = <K extends keyof CreateEngagementValues>(key: K, value: CreateEngagementValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    // Changing the job title or recruiter invalidates a duplicate warning.
    if (key === 'jobTitle' || key === 'recruiterAddress') setDuplicateWarning(null);
    autosave({ [key]: value } as Partial<CreateEngagementValues>);
  };

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setValues({
      recruiterAddress: pendingDraft.recruiterAddress,
      arbiterAddress: pendingDraft.arbiterAddress,
      totalUsdc: pendingDraft.totalUsdc,
      jobTitle: pendingDraft.jobTitle,
      jobDescription: pendingDraft.jobDescription,
      salaryRange: pendingDraft.salaryRange,
      location: pendingDraft.location,
      milestones: pendingDraft.milestones,
    });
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
    () => addressFieldError(recruiterAddress, recruiterFederation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recruiterAddress, recruiterFederation.isFederated, recruiterFederation.error],
  );

  const arbiterError = useMemo<string | null>(
    () => addressFieldError(arbiterAddress, arbiterFederation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arbiterAddress, arbiterFederation.isFederated, arbiterFederation.error],
  );

  /** Uniqueness errors — only shown when the individual field is otherwise valid. */
  const uniquenessErrors = useMemo(
    () => getUniquenessErrors(resolvedRecruiter, resolvedArbiter, address),
    [resolvedRecruiter, resolvedArbiter, address],
  );

  const amountErr = useMemo<string | null>(() => {
    if (totalUsdc.trim() === '') return null; // pristine
    return amountError(totalUsdc);
  }, [totalUsdc]);

  const totalPercent = getTotalPercent(milestones);
  const percentValid = totalPercent === 100;

  const totalStroops = useMemo<bigint | null>(() => {
    if (amountError(totalUsdc) !== null) return null;
    try { return usdcToStroops(totalUsdc); } catch { return null; }
  }, [totalUsdc]);

  /** Per-milestone retentionDays errors, keyed by index. */
  const milestoneRetentionErrors = useMemo(() => getMilestoneRetentionErrors(milestones), [milestones]);

  /** True only when every required field passes all rules. */
  const formIsValid = useMemo<boolean>(
    () => isEngagementFormValid({
      jobTitle,
      recruiter: resolvedRecruiter,
      arbiter: resolvedArbiter,
      companyAddress: address,
      totalUsdc,
      milestones,
    }),
    [jobTitle, resolvedRecruiter, resolvedArbiter, address, totalUsdc, milestones],
  );

  // ── Milestone helpers ────────────────────────────────────────────────────────

  const retentionDays = milestones
    .filter((m) => m.kind === 'RETENTION')
    .map((m) => m.retentionDays ?? 30);

  const addMilestone = () => {
    setField('milestones', [...milestones, { name: '', paymentPercent: 0, kind: 'PLACEMENT' as const }]);
  };

  const removeMilestone = (i: number) => {
    setField('milestones', milestones.filter((_, idx) => idx !== i));
  };

  const updateMilestone = <K extends keyof MilestoneInput>(i: number, field: K, value: MilestoneInput[K]) => {
    setField('milestones', milestones.map((m, idx) => idx === i ? { ...m, [field]: value } : m));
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
      setSubmitError('Could not check for existing engagements. Please try again before reviewing.');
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

  const backToForm = () => {
    setStep('form');
    setSubmitError(null);
  };

  /** Called from the review step — actually invokes Freighter and the backend. */
  const handleConfirm = async () => {
    if (!address || !formIsValid) return;
    setSubmitError(null);
    setLoading(true);
    let transactionSucceeded = false;

    try {
      setTxStep('Building transaction…');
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

      setTxStep('Saving to backend…');
      await engagementsApi.create({
        engagementId,
        companyAddress: address,
        recruiterAddress: resolvedRecruiter,
        arbiterAddress: resolvedArbiter,
        tokenAddress: USDC_ADDRESS,
        totalAmount: usdcToStroops(totalUsdc).toString(),
        jobTitle,
        jobDescription: values.jobDescription || undefined,
        salaryRange: values.salaryRange || undefined,
        location: values.location || undefined,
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
      setSubmitError(err?.message ?? 'Transaction failed. Please try again.');
      // Drop back to the review step so the user sees the error and can retry.
      setStep('review');
    } finally {
      setLoading(false);
      setTxStep('');
    }
  };

  return {
    address,
    online,
    engagementId,
    values,
    setField,
    addMilestone,
    removeMilestone,
    updateMilestone,

    // Draft / clone
    pendingDraft,
    restoreDraft,
    discardDraft,
    clonedFrom,
    cloneLoading,
    dismissClone: () => setClonedFrom(null),

    // Validation
    recruiterFederation,
    arbiterFederation,
    resolvedRecruiter,
    resolvedArbiter,
    recruiterError,
    arbiterError,
    uniquenessErrors,
    amountErr,
    totalPercent,
    percentValid,
    totalStroops,
    milestoneRetentionErrors,
    formIsValid,

    // Submit flow
    step,
    backToForm,
    handleSubmit,
    handleConfirm,
    continueAfterDuplicateWarning,
    loading,
    txStep,
    submitError,
    duplicateWarning,
    checkingExisting: participantEngagements.isLoading || participantEngagements.isFetching,
  };
}

export type CreateEngagementForm = ReturnType<typeof useCreateEngagementForm>;
