import { describe, expect, it } from 'vitest';
import { parseContractError, readableContractError } from './contract-errors';

describe('parseContractError', () => {
  it('extracts the code from Error(Contract, #N)', () => {
    const raw = 'HostError: Error(Contract, #10)\n\nEvent log (newest first): ...';
    expect(parseContractError(raw)).toEqual({ code: 10, key: 'insufficientBalance', raw });
  });

  it('tolerates spacing variations in the error code', () => {
    expect(parseContractError('Error(Contract,#13)').key).toBe('trustlineMissing');
  });

  it('falls back to a generic message for unknown contract codes', () => {
    const parsed = parseContractError('HostError: Error(Contract, #99)');
    expect(parsed.code).toBe(99);
    expect(parsed.key).toBe('unknownCode');
  });

  it('recognises HireSettle panic messages in the diagnostic output', () => {
    const raw =
      'HostError: Error(WasmVm, InvalidAction)\n' +
      'Event log (newest first):\n' +
      '   0: [Diagnostic Event] topics:[error, Error(WasmVm, InvalidAction)], data:"retention window has not elapsed yet"';
    expect(parseContractError(raw)).toEqual({ code: null, key: 'milestoneLocked', raw });
  });

  it('uses role-specific wording for unauthorized calls', () => {
    const raw = 'HostError: Error(WasmVm, InvalidAction) data:"unauthorized"';
    expect(parseContractError(raw, 'confirm_milestone').key).toBe('onlyCompanyConfirm');
    expect(parseContractError(raw, 'submit_proof').key).toBe('onlyRecruiter');
    expect(parseContractError(raw, 'resolve_dispute').key).toBe('onlyArbiter');
    expect(parseContractError(raw).key).toBe('unauthorized');
  });

  it('returns no key for unrecognised errors', () => {
    expect(parseContractError('bad argument')).toEqual({ code: null, key: null, raw: 'bad argument' });
  });
});

describe('readableContractError', () => {
  it('returns the mapped message', () => {
    expect(readableContractError('HostError: Error(Contract, #10)', undefined, 'en')).toBe(
      'Insufficient USDC balance.',
    );
    expect(readableContractError('data:"unauthorized"', 'confirm_milestone', 'en')).toBe(
      'Only the company can confirm this milestone.',
    );
  });

  it('fills in the code for unknown contract errors', () => {
    expect(readableContractError('Error(Contract, #42)', undefined, 'en')).toBe(
      'The contract rejected this transaction (error #42).',
    );
  });

  it('uses the requested locale', () => {
    expect(readableContractError('Error(Contract, #10)', undefined, 'es')).toBe(
      'Saldo de USDC insuficiente.',
    );
  });

  it('returns null when the error is not recognised', () => {
    expect(readableContractError('bad argument', undefined, 'en')).toBeNull();
  });
});
