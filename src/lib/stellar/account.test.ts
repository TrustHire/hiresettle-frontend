import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';

vi.mock('./freighter', () => ({
  signTx: vi.fn(),
}));

type AccountModule = typeof import('./account');

const HORIZON_URL = 'https://horizon.example';
const FRIENDBOT_URL = 'https://friendbot.example';
const USDC_ISSUER = Keypair.random().publicKey();
const OTHER_ISSUER = Keypair.random().publicKey();
const address = Keypair.random().publicKey();

let account: AccountModule;
const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const nativeBalance = { asset_type: 'native', balance: '9999.9999900' };
const usdcBalance = {
  asset_type: 'credit_alphanum4',
  asset_code: 'USDC',
  asset_issuer: USDC_ISSUER,
  balance: '0.0000000',
};

describe('account helpers', () => {
  beforeAll(async () => {
    // Module-level constants read these at import time.
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
    process.env.NEXT_PUBLIC_HORIZON_URL = `${HORIZON_URL}/`;
    process.env.NEXT_PUBLIC_FRIENDBOT_URL = FRIENDBOT_URL;
    process.env.NEXT_PUBLIC_USDC_ISSUER = USDC_ISSUER;
    vi.resetModules();
    account = await import('./account');
  });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads configuration from the environment', () => {
    expect(account.IS_TESTNET).toBe(true);
    expect(account.USDC_CODE).toBe('USDC');
    expect(account.USDC_ISSUER).toBe(USDC_ISSUER);
  });

  describe('getAccountSetupStatus', () => {
    it('queries Horizon for the account (trailing slash stripped)', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { balances: [nativeBalance] }));

      await account.getAccountSetupStatus(address);

      expect(fetchMock).toHaveBeenCalledWith(`${HORIZON_URL}/accounts/${address}`);
    });

    it('reports a funded account with a USDC trustline', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(200, { balances: [nativeBalance, usdcBalance] }),
      );

      await expect(account.getAccountSetupStatus(address)).resolves.toEqual({
        funded: true,
        hasUsdcTrustline: true,
        xlmBalance: '9999.9999900',
      });
    });

    it('reports a funded account without a USDC trustline', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { balances: [nativeBalance] }));

      await expect(account.getAccountSetupStatus(address)).resolves.toEqual({
        funded: true,
        hasUsdcTrustline: false,
        xlmBalance: '9999.9999900',
      });
    });

    it('ignores USDC trustlines to a different issuer', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(200, {
          balances: [nativeBalance, { ...usdcBalance, asset_issuer: OTHER_ISSUER }],
        }),
      );

      const status = await account.getAccountSetupStatus(address);
      expect(status.funded).toBe(true);
      expect(status.hasUsdcTrustline).toBe(false);
    });

    it('handles a funded account response without balances', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, {}));

      await expect(account.getAccountSetupStatus(address)).resolves.toEqual({
        funded: true,
        hasUsdcTrustline: false,
        xlmBalance: null,
      });
    });

    it('reports an unfunded account when Horizon answers 404', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404, { status: 404, title: 'Resource Missing' }));

      await expect(account.getAccountSetupStatus(address)).resolves.toEqual({
        funded: false,
        hasUsdcTrustline: false,
        xlmBalance: null,
      });
    });

    it('throws a readable error for other Horizon failures', async () => {
      fetchMock.mockResolvedValue(jsonResponse(503, {}));

      await expect(account.getAccountSetupStatus(address)).rejects.toThrow(
        'Could not load account from Horizon (HTTP 503).',
      );
    });
  });

  describe('fundWithFriendbot', () => {
    it('calls Friendbot with the address', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, {}));

      await account.fundWithFriendbot(address);

      expect(fetchMock).toHaveBeenCalledWith(`${FRIENDBOT_URL}/?addr=${address}`);
    });

    it('treats an already-funded account as success', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(400, { detail: 'createAccountAlreadyExist' }),
      );

      await expect(account.fundWithFriendbot(address)).resolves.toBeUndefined();
    });

    it('surfaces other Friendbot errors', async () => {
      fetchMock.mockResolvedValue(jsonResponse(500, {}));

      await expect(account.fundWithFriendbot(address)).rejects.toThrow(
        'Friendbot request failed (HTTP 500).',
      );
    });
  });
});
