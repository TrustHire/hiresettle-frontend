/**
 * lib/stellar/contract-errors.ts
 *
 * Turns raw Soroban simulation errors (e.g. `HostError: Error(Contract, #10)`)
 * into short, human-readable messages. The raw error is always kept so the UI
 * can still show it in a "technical details" section.
 *
 * Two kinds of failures are recognised:
 *  - `Error(Contract, #N)` codes. The HireSettle contract itself has no error
 *    enum, so these come from the USDC Stellar Asset Contract it calls
 *    (insufficient balance, missing trustline, …).
 *  - Panic messages raised by the HireSettle contract (see the errors table in
 *    `hiresettle-contract/contracts/hiresettle/src/errors.rs`), which the host
 *    includes in the simulation's diagnostic output.
 *
 * Message text lives under `txErrors` in `src/messages/<locale>.json`.
 */

import en from '../../messages/en.json';
import es from '../../messages/es.json';
import fr from '../../messages/fr.json';
import { resolveLocale, type Locale } from '../i18n/config';

export type ContractErrorKey = keyof typeof en.txErrors;

const MESSAGES: Record<Locale, { txErrors: Record<string, string> }> = { en, es, fr };

/**
 * `Error(Contract, #N)` codes raised by the Stellar Asset Contract (USDC).
 * Values match `soroban-env-host`'s `ContractError` for the built-in token.
 */
export const CONTRACT_ERROR_CODES: Record<number, ContractErrorKey> = {
  6: 'accountMissing',
  9: 'allowance',
  10: 'insufficientBalance',
  11: 'balanceDeauthorized',
  13: 'trustlineMissing',
};

/**
 * HireSettle contract panic messages (or their fixed prefixes), checked in
 * order. More specific messages come before more general ones.
 */
export const CONTRACT_PANIC_MESSAGES: Array<[string, ContractErrorKey]> = [
  ['retention window has not elapsed', 'milestoneLocked'],
  ['milestone is not locked', 'milestoneNotLocked'],
  ['milestone is not pending', 'milestoneNotPending'],
  ['milestone is not in disputed status', 'milestoneNotDisputed'],
  ['can only dispute a submitted proof', 'disputeNeedsProof'],
  ['DisputeWindowClosed', 'disputeWindowClosed'],
  ['PreviousMilestoneNotComplete', 'previousMilestoneNotComplete'],
  ['MilestoneOnHold', 'milestoneOnHold'],
  ['invalid milestone index', 'invalidMilestone'],
  ['placement not yet confirmed', 'placementNotConfirmed'],
  ['ReplacementLimitReached', 'replacementLimitReached'],
  ['ResubmitTooSoon', 'resubmitTooSoon'],
  ['milestone percentages must sum to 100', 'percentagesSum'],
  ['engagement already exists', 'engagementExists'],
  ['engagement not found', 'engagementNotFound'],
  ['engagement is not active', 'engagementNotActive'],
  ['engagement is in a terminal state', 'engagementNotActive'],
  ['EngagementPaused', 'paused'],
  ['ContractPaused', 'paused'],
  ['InsufficientCompanyBalance', 'insufficientBalance'],
  ['unauthorized', 'unauthorized'],
];

/** Role-specific wording for the contract's generic `unauthorized` panic. */
const UNAUTHORIZED_BY_METHOD: Record<string, ContractErrorKey> = {
  confirm_milestone: 'onlyCompanyConfirm',
  raise_dispute: 'onlyCompanyDispute',
  request_replacement: 'onlyCompany',
  cancel_engagement: 'onlyCompany',
  submit_proof: 'onlyRecruiter',
  resolve_dispute: 'onlyArbiter',
};

export interface ParsedContractError {
  /** The `N` in `Error(Contract, #N)`, if present. */
  code: number | null;
  /** Message key under `txErrors`, or null if the error isn't recognised. */
  key: ContractErrorKey | null;
  /** The original error string. */
  raw: string;
}

/**
 * Extract a known contract error from a raw simulation error string.
 * `method` is the contract function that was called, used to pick
 * role-specific wording for authorisation failures.
 */
export function parseContractError(raw: string, method?: string): ParsedContractError {
  const codeMatch = /Error\(Contract,\s*#(\d+)\)/.exec(raw);
  const code = codeMatch ? Number(codeMatch[1]) : null;

  if (code !== null && CONTRACT_ERROR_CODES[code]) {
    return { code, key: CONTRACT_ERROR_CODES[code], raw };
  }

  for (const [needle, key] of CONTRACT_PANIC_MESSAGES) {
    if (raw.includes(needle)) {
      if (key === 'unauthorized' && method && UNAUTHORIZED_BY_METHOD[method]) {
        return { code, key: UNAUTHORIZED_BY_METHOD[method], raw };
      }
      return { code, key, raw };
    }
  }

  return { code, key: code !== null ? 'unknownCode' : null, raw };
}

function currentLocale(): Locale {
  if (typeof document === 'undefined') return 'en';
  return resolveLocale(document.documentElement.lang);
}

/**
 * The readable message for a raw simulation error, in the active locale,
 * or null when the error isn't recognised.
 */
export function readableContractError(
  raw: string,
  method?: string,
  locale: Locale = currentLocale(),
): string | null {
  const { code, key } = parseContractError(raw, method);
  if (!key) return null;
  return txErrorMessage(key, { code: code ?? '' }, locale);
}

/** Look up a `txErrors.*` message in the active locale and fill `{name}` placeholders. */
export function txErrorMessage(
  key: ContractErrorKey,
  vars: Record<string, string | number> = {},
  locale: Locale = currentLocale(),
): string {
  const template = MESSAGES[locale]?.txErrors?.[key] ?? en.txErrors[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
