import { describe, expect, it } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import type { MilestoneInput } from '@/types';
import {
  INVALID_ADDRESS_ERROR,
  addressFieldError,
  amountError,
  getMilestoneRetentionErrors,
  getTotalPercent,
  getUniquenessErrors,
  isEngagementFormValid,
  isValidStellarAddress,
  retentionDaysError,
  type EngagementFormValues,
} from './engagement-validation';

const COMPANY = Keypair.random().publicKey();
const RECRUITER = Keypair.random().publicKey();
const ARBITER = Keypair.random().publicKey();

const MILESTONES: MilestoneInput[] = [
  { name: 'Candidate Placed', paymentPercent: 30, kind: 'PLACEMENT' },
  { name: '30-Day Retention', paymentPercent: 40, kind: 'RETENTION', retentionDays: 30 },
  { name: '90-Day Retention', paymentPercent: 30, kind: 'RETENTION', retentionDays: 90 },
];

const noFederation = { isFederated: false, error: null };

describe('isValidStellarAddress', () => {
  it('accepts a G… public key, with surrounding whitespace', () => {
    expect(isValidStellarAddress(RECRUITER)).toBe(true);
    expect(isValidStellarAddress(`  ${RECRUITER} `)).toBe(true);
  });

  it('rejects empty and malformed input', () => {
    expect(isValidStellarAddress('')).toBe(false);
    expect(isValidStellarAddress('   ')).toBe(false);
    expect(isValidStellarAddress('GABC')).toBe(false);
    expect(isValidStellarAddress(Keypair.random().secret())).toBe(false);
  });
});

describe('amountError', () => {
  it('requires a value', () => {
    expect(amountError('')).toBe('Amount is required.');
    expect(amountError('  ')).toBe('Amount is required.');
  });

  it('requires a positive number', () => {
    expect(amountError('abc')).toBe('Amount must be a positive number.');
    expect(amountError('0')).toBe('Amount must be a positive number.');
    expect(amountError('-5')).toBe('Amount must be a positive number.');
  });

  it('allows at most 7 decimal places', () => {
    expect(amountError('1.1234567')).toBeNull();
    expect(amountError('1.12345678')).toBe('Amount may have at most 7 decimal places.');
  });

  it('accepts valid amounts', () => {
    expect(amountError('10000')).toBeNull();
    expect(amountError('0.5')).toBeNull();
  });
});

describe('retentionDaysError', () => {
  it('requires a value', () => {
    expect(retentionDaysError(undefined)).toBe('Retention days is required.');
  });

  it('requires a positive whole number', () => {
    expect(retentionDaysError(0)).toBe('Must be a positive whole number.');
    expect(retentionDaysError(-1)).toBe('Must be a positive whole number.');
    expect(retentionDaysError(1.5)).toBe('Must be a positive whole number.');
    expect(retentionDaysError(NaN)).toBe('Must be a positive whole number.');
  });

  it('accepts positive integers', () => {
    expect(retentionDaysError(30)).toBeNull();
  });
});

describe('addressFieldError', () => {
  it('treats empty input as pristine', () => {
    expect(addressFieldError('', noFederation)).toBeNull();
  });

  it('reports invalid keys', () => {
    expect(addressFieldError('not-a-key', noFederation)).toBe(INVALID_ADDRESS_ERROR);
  });

  it('accepts valid keys', () => {
    expect(addressFieldError(RECRUITER, noFederation)).toBeNull();
  });

  it('reports the federation lookup error for federation addresses', () => {
    expect(addressFieldError('bob*example.com', { isFederated: true, error: 'Not found' })).toBe('Not found');
    expect(addressFieldError('bob*example.com', { isFederated: true, error: null })).toBeNull();
  });
});

describe('getUniquenessErrors', () => {
  it('returns no errors for distinct addresses', () => {
    expect(getUniquenessErrors(RECRUITER, ARBITER, COMPANY)).toEqual({});
  });

  it('flags a recruiter equal to the company', () => {
    expect(getUniquenessErrors(COMPANY, ARBITER, COMPANY).recruiter).toBe(
      'Recruiter address must differ from your company address.',
    );
  });

  it('flags a recruiter equal to the arbiter', () => {
    expect(getUniquenessErrors(RECRUITER, RECRUITER, COMPANY).recruiter).toBe(
      'Recruiter and arbiter addresses must be different.',
    );
  });

  it('flags an arbiter equal to the company', () => {
    expect(getUniquenessErrors(RECRUITER, COMPANY, COMPANY).arbiter).toBe(
      'Arbiter address must differ from your company address.',
    );
  });

  it('ignores invalid or empty addresses', () => {
    expect(getUniquenessErrors('bad', 'bad', 'bad')).toEqual({});
    expect(getUniquenessErrors('', '', null)).toEqual({});
  });
});

describe('getTotalPercent', () => {
  it('sums payment percentages, treating non-numbers as 0', () => {
    expect(getTotalPercent(MILESTONES)).toBe(100);
    expect(getTotalPercent([{ name: 'x', paymentPercent: NaN, kind: 'PLACEMENT' }])).toBe(0);
  });
});

describe('getMilestoneRetentionErrors', () => {
  it('returns errors keyed by index for invalid retention milestones only', () => {
    const milestones: MilestoneInput[] = [
      { name: 'Placed', paymentPercent: 50, kind: 'PLACEMENT' },
      { name: 'Retention', paymentPercent: 50, kind: 'RETENTION', retentionDays: 0 },
    ];
    expect(getMilestoneRetentionErrors(milestones)).toEqual({ 1: 'Must be a positive whole number.' });
    expect(getMilestoneRetentionErrors(MILESTONES)).toEqual({});
  });
});

describe('isEngagementFormValid', () => {
  const valid: EngagementFormValues = {
    jobTitle: 'Senior Software Engineer',
    recruiter: RECRUITER,
    arbiter: ARBITER,
    companyAddress: COMPANY,
    totalUsdc: '10000',
    milestones: MILESTONES,
  };

  it('accepts a complete, valid form', () => {
    expect(isEngagementFormValid(valid)).toBe(true);
  });

  it('requires a job title', () => {
    expect(isEngagementFormValid({ ...valid, jobTitle: '  ' })).toBe(false);
  });

  it('requires valid recruiter and arbiter addresses', () => {
    expect(isEngagementFormValid({ ...valid, recruiter: '' })).toBe(false);
    expect(isEngagementFormValid({ ...valid, arbiter: 'bad' })).toBe(false);
  });

  it('rejects duplicate parties', () => {
    expect(isEngagementFormValid({ ...valid, arbiter: RECRUITER })).toBe(false);
    expect(isEngagementFormValid({ ...valid, recruiter: COMPANY })).toBe(false);
  });

  it('requires a valid amount', () => {
    expect(isEngagementFormValid({ ...valid, totalUsdc: '' })).toBe(false);
    expect(isEngagementFormValid({ ...valid, totalUsdc: '1.12345678' })).toBe(false);
  });

  it('requires milestone percentages to total 100', () => {
    expect(
      isEngagementFormValid({ ...valid, milestones: [{ ...MILESTONES[0], paymentPercent: 90 }] }),
    ).toBe(false);
  });

  it('requires valid retention days', () => {
    const milestones = MILESTONES.map((m, i) => (i === 1 ? { ...m, retentionDays: 0 } : m));
    expect(isEngagementFormValid({ ...valid, milestones })).toBe(false);
  });
});
