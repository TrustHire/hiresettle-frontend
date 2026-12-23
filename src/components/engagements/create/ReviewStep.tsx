'use client';

import Link from 'next/link';
import { AlertCircle, ArrowLeft, Briefcase, Loader2, ShieldCheck, User } from 'lucide-react';
import type { CreateEngagementForm } from '@/lib/hooks/use-create-engagement-form';
import { PayoutBreakdown, formatUsdcTotal } from './PayoutBreakdown';
import { ReviewAddress, ReviewRow, SubmitErrorBox } from './shared';

/** Pre-sign review screen: every detail is shown before Freighter signs. */
export function ReviewStep({ form }: { form: CreateEngagementForm }) {
  const { values, engagementId, address, duplicateWarning, loading, txStep } = form;
  const { jobTitle, salaryRange, location, jobDescription, totalUsdc, milestones } = values;

  return (
    <div className="max-w-2xl">
      {/* Back link */}
      <button
        type="button"
        onClick={form.backToForm}
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-5 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to form
      </button>

      {/* Heading */}
      <div className="flex items-center gap-3 mb-1">
        <ShieldCheck className="w-5 h-5 text-brand-600" />
        <h1 className="text-xl font-semibold text-gray-900">Review engagement</h1>
      </div>
      <p className="text-sm text-gray-500 mb-6">
        Check every detail before Freighter signs the transaction. This action is irreversible.
      </p>

      {/* Error (from a failed confirm attempt) */}
      {form.submitError && <SubmitErrorBox message={form.submitError} />}

      {duplicateWarning && (
        <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-900">
                A possible duplicate engagement was found.
              </p>
              <p className="mt-1 text-sm text-amber-800">
                An active engagement already exists for this recruiter and job title. Creating another
                will lock additional USDC in escrow.
              </p>
              <ul className="mt-2 space-y-1">
                {duplicateWarning.map((engagement) => (
                  <li key={engagement.id}>
                    <Link
                      href={`/dashboard/engagements/${engagement.id}`}
                      className="text-sm font-medium text-amber-900 underline underline-offset-2 hover:text-amber-700"
                    >
                      View existing engagement: {engagement.jobTitle} ({engagement.id})
                    </Link>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={form.continueAfterDuplicateWarning}
                className="btn-primary mt-4"
              >
                Continue to review anyway
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-5">

        {/* ── Amount highlight ── */}
        <div className="card p-5 border border-brand-200 bg-brand-50/40">
          <p className="text-xs text-brand-700 font-medium uppercase tracking-wide mb-1">
            Total leaving your wallet
          </p>
          <p className="text-3xl font-bold text-brand-800">
            ${formatUsdcTotal(totalUsdc)}
            <span className="text-base font-semibold text-brand-600 ml-1.5">USDC</span>
          </p>
          <p className="text-xs text-brand-600 mt-1">
            Locked in Soroban escrow — released only as milestones are confirmed.
          </p>
        </div>

        {/* ── Job details ── */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Briefcase className="w-4 h-4 text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-900">Job details</h2>
          </div>
          <dl className="space-y-2.5">
            <ReviewRow label="Engagement ID" value={<span className="font-mono text-xs">{engagementId}</span>} />
            <ReviewRow label="Job title"     value={jobTitle} />
            {salaryRange    && <ReviewRow label="Salary range" value={salaryRange} />}
            {location       && <ReviewRow label="Location"     value={location} />}
            {jobDescription && <ReviewRow label="Description"  value={<span className="whitespace-pre-wrap">{jobDescription}</span>} />}
          </dl>
        </div>

        {/* ── Parties ── */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <User className="w-4 h-4 text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-900">Parties</h2>
          </div>
          <dl className="space-y-2.5">
            <ReviewRow label="Company (you)" value={<span className="font-mono text-xs break-all">{address}</span>} />
            <ReviewRow label="Recruiter"     value={<ReviewAddress input={values.recruiterAddress} resolved={form.resolvedRecruiter} />} />
            <ReviewRow label="Arbiter"       value={<ReviewAddress input={values.arbiterAddress} resolved={form.resolvedArbiter} />} />
          </dl>
        </div>

        {/* ── Milestones ── */}
        <PayoutBreakdown milestones={milestones} totalUsdc={totalUsdc} />

        {/* ── Actions ── */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={form.backToForm}
            className="btn-secondary min-h-[44px] flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={form.handleConfirm}
            className="btn-primary flex-1"
          >
            {loading ? (
              <><Loader2 className="w-4 h-4 animate-spin" />{txStep || 'Processing…'}</>
            ) : (
              <><ShieldCheck className="w-4 h-4" />Confirm &amp; sign</>
            )}
          </button>
        </div>

        <p className="text-xs text-gray-400 text-center">
          This will open Freighter to sign the transaction. The recruiter fee will be locked in the contract until milestones are confirmed.
        </p>
      </div>
    </div>
  );
}
