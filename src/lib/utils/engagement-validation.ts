/**
 * lib/utils/engagement-validation.ts
 * Pure validation rules for the create-engagement form.
 */

import { StrKey } from '@stellar/stellar-sdk';
import type { MilestoneInput } from '@/types';

export const INVALID_ADDRESS_ERROR =
  'Not a valid Stellar public key (G…) or federation address (name*domain.com).';

/** True when s is a non-empty valid Ed25519 public key (G…). */
export function isValidStellarAddress(s: string): boolean {
  return s.trim().length > 0 && StrKey.isValidEd25519PublicKey(s.trim());
}

/**
 * Returns an error message when the amount string is invalid, otherwise null.
 * Rules: must be a positive number with at most 7 decimal places.
 */
export function amountError(value: string): string | null {
  if (value.trim() === '') return 'Amount is required.';
  const num = Number(value);
  if (isNaN(num) || num <= 0) return 'Amount must be a positive number.';
  // Check decimal places ≤ 7
  const parts = value.split('.');
  if (parts.length === 2 && parts[1].length > 7) {
    return 'Amount may have at most 7 decimal places.';
  }
  return null;
}

/**
 * Returns an error message when retentionDays is invalid, otherwise null.
 * Must be a positive integer.
 */
export function retentionDaysError(value: number | undefined): string | null {
  if (value === undefined || value === null) return 'Retention days is required.';
  if (!Number.isInteger(value) || value <= 0) return 'Must be a positive whole number.';
  return null;
}

/**
 * Error for a recruiter/arbiter address input. Empty input is pristine (no
 * error); federation addresses report their lookup error.
 */
export function addressFieldError(
  input: string,
  federation: { isFederated: boolean; error: string | null },
): string | null {
  if (input.trim() === '') return null; // empty = pristine, no error yet
  if (federation.isFederated) return federation.error;
  if (!isValidStellarAddress(input)) return INVALID_ADDRESS_ERROR;
  return null;
}

export interface UniquenessErrors {
  recruiter?: string;
  arbiter?: string;
}

/** Uniqueness errors — only reported when the individual address is otherwise valid. */
export function getUniquenessErrors(
  recruiter: string,
  arbiter: string,
  company: string | null | undefined,
): UniquenessErrors {
  const errors: UniquenessErrors = {};
  const co = company?.trim() ?? '';

  if (recruiter && isValidStellarAddress(recruiter)) {
    if (co && recruiter === co) errors.recruiter = 'Recruiter address must differ from your company address.';
    else if (arbiter && isValidStellarAddress(arbiter) && recruiter === arbiter) errors.recruiter = 'Recruiter and arbiter addresses must be different.';
  }
  if (arbiter && isValidStellarAddress(arbiter)) {
    if (co && arbiter === co) errors.arbiter = 'Arbiter address must differ from your company address.';
  }
  return errors;
}

/** Sum of all milestone payment percentages. */
export function getTotalPercent(milestones: MilestoneInput[]): number {
  return milestones.reduce((s, m) => s + (Number(m.paymentPercent) || 0), 0);
}

/** Per-milestone retentionDays errors, keyed by index. */
export function getMilestoneRetentionErrors(milestones: MilestoneInput[]): Record<number, string> {
  const errs: Record<number, string> = {};
  milestones.forEach((m, i) => {
    if (m.kind === 'RETENTION') {
      const err = retentionDaysError(m.retentionDays);
      if (err) errs[i] = err;
    }
  });
  return errs;
}

export interface EngagementFormValues {
  jobTitle: string;
  /** Resolved G… recruiter address. */
  recruiter: string;
  /** Resolved G… arbiter address. */
  arbiter: string;
  companyAddress: string | null | undefined;
  totalUsdc: string;
  milestones: MilestoneInput[];
}

/** True only when every required field passes all rules. */
export function isEngagementFormValid(values: EngagementFormValues): boolean {
  const { jobTitle, recruiter, arbiter, companyAddress, totalUsdc, milestones } = values;
  if (!jobTitle.trim()) return false;
  if (!recruiter || !isValidStellarAddress(recruiter)) return false;
  if (!arbiter || !isValidStellarAddress(arbiter)) return false;
  if (Object.keys(getUniquenessErrors(recruiter, arbiter, companyAddress)).length > 0) return false;
  if (amountError(totalUsdc) !== null) return false;
  if (getTotalPercent(milestones) !== 100) return false;
  if (Object.keys(getMilestoneRetentionErrors(milestones)).length > 0) return false;
  return true;
}
