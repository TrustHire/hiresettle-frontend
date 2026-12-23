import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Federation, Keypair } from '@stellar/stellar-sdk';

import { isFederationAddress, resolveFederationAddress } from './federation';

const accountId = Keypair.random().publicKey();

describe('isFederationAddress', () => {
  it('accepts name*domain addresses', () => {
    expect(isFederationAddress('alice*example.com')).toBe(true);
    expect(isFederationAddress('bob.smith*pay.example.co.uk')).toBe(true);
    expect(isFederationAddress('  alice*example.com  ')).toBe(true);
  });

  it('rejects malformed addresses', () => {
    expect(isFederationAddress('')).toBe(false);
    expect(isFederationAddress('alice')).toBe(false);
    expect(isFederationAddress('*example.com')).toBe(false);
    expect(isFederationAddress('alice*')).toBe(false);
    expect(isFederationAddress('alice*bob*example.com')).toBe(false);
    expect(isFederationAddress('alice*localhost')).toBe(false);
    expect(isFederationAddress('alice*exa mple.com')).toBe(false);
    expect(isFederationAddress(accountId)).toBe(false);
  });
});

describe('resolveFederationAddress', () => {
  // The SDK fetches stellar.toml and queries the federation server over HTTP.
  // Stub that network boundary so the tests never leave the process.
  let resolve: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resolve = vi.spyOn(Federation.Server, 'resolve');
  });

  afterEach(() => {
    resolve.mockRestore();
  });

  it('returns the account ID for a valid address', async () => {
    resolve.mockResolvedValue({
      stellar_address: 'alice*example.com',
      account_id: accountId,
    } as any);

    await expect(resolveFederationAddress('  alice*example.com ')).resolves.toBe(accountId);
    expect(resolve).toHaveBeenCalledWith('alice*example.com');
  });

  it('rejects malformed addresses without a network request', async () => {
    await expect(resolveFederationAddress('alice@example.com')).rejects.toThrow(
      'Federation addresses must look like name*domain.com.',
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  it('reports unknown addresses when the server answers 404', async () => {
    resolve.mockRejectedValue({ response: { status: 404 } });

    await expect(resolveFederationAddress('ghost*example.com')).rejects.toThrow(
      'No account found for ghost*example.com.',
    );
  });

  it('reports a readable error on network failure', async () => {
    resolve.mockRejectedValue(new Error('Network Error'));

    await expect(resolveFederationAddress('alice*example.com')).rejects.toThrow(
      'Could not resolve alice*example.com. Check the address and that the domain supports Stellar federation.',
    );
  });

  it('reports a readable error for other HTTP failures', async () => {
    resolve.mockRejectedValue({ response: { status: 500 } });

    await expect(resolveFederationAddress('alice*example.com')).rejects.toThrow(
      /^Could not resolve alice\*example\.com\./,
    );
  });

  it('rejects malformed server responses', async () => {
    resolve.mockResolvedValue({ stellar_address: 'alice*example.com', account_id: 'not-a-key' } as any);
    await expect(resolveFederationAddress('alice*example.com')).rejects.toThrow(
      'Federation server for alice*example.com returned an invalid account.',
    );

    resolve.mockResolvedValue({ stellar_address: 'alice*example.com' } as any);
    await expect(resolveFederationAddress('alice*example.com')).rejects.toThrow(
      'Federation server for alice*example.com returned an invalid account.',
    );
  });
});
