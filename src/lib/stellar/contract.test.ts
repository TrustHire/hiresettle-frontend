import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Address,
  Keypair,
  Networks,
  rpc,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk';

vi.mock('@stellar/stellar-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stellar/stellar-sdk')>();
  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      assembleTransaction: vi.fn(),
    },
  };
});

vi.mock('./freighter', () => ({
  signTx: vi.fn(),
  getUserAddress: vi.fn(),
}));

import { getUserAddress, signTx } from './freighter';

type ContractModule = typeof import('./contract');

const contractId = Address.contract(Buffer.alloc(32, 1)).toString();
const caller = Keypair.random().publicKey();
const recruiter = Keypair.random().publicKey();
const arbiter = Keypair.random().publicKey();
const token = Address.contract(Buffer.alloc(32, 2)).toString();

let contract: ContractModule;

const account = {
  accountId: () => caller,
  sequenceNumber: () => '100',
  incrementSequenceNumber: () => {},
};

function invokeArgs(tx: any): xdr.ScVal[] {
  return tx.operations[0].func.value().args();
}

function nativeArgs(tx: any): any[] {
  return invokeArgs(tx).map((arg) => scValToNative(arg));
}

describe('Soroban contract argument encoding', () => {
  beforeAll(async () => {
    process.env.NEXT_PUBLIC_STELLAR_RPC_URL = 'https://rpc.example';
    process.env.NEXT_PUBLIC_CONTRACT_ID = contractId;
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
    contract = await import('./contract');
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(signTx).mockReset();

    vi.spyOn(rpc.Server.prototype, 'getAccount').mockResolvedValue(account as any);
    vi.spyOn(rpc.Server.prototype, 'simulateTransaction').mockImplementation(async (tx: any) => {
      (globalThis as any).__lastTx = tx;
      return {
        minResourceFee: '100',
        latestLedger: 1,
        result: { retval: Address.contract(Buffer.alloc(32, 3)).toScVal() },
      } as any;
    });
    vi.spyOn(rpc.Server.prototype, 'sendTransaction').mockResolvedValue({
      status: 'PENDING',
      hash: 'abc123',
    } as any);
    vi.spyOn(rpc.Server.prototype, 'getTransaction').mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
    } as any);
    vi.spyOn(rpc.Api, 'isSimulationError').mockReturnValue(false);
    vi.mocked(rpc.assembleTransaction).mockImplementation((tx: any) => ({
      build: () => tx,
    }) as any);
    vi.mocked(signTx).mockImplementation(async (signedXdr) => signedXdr);
    vi.mocked(getUserAddress).mockReset();
    vi.mocked(getUserAddress).mockResolvedValue(caller);
  });

  it('encodes create_engagement nested milestone maps and arguments', async () => {
    await contract.createEngagement({
      callerAddress: caller,
      engagementId: 'eng-1',
      recruiter,
      arbiter,
      tokenAddress: token,
      totalAmount: 12500000n,
      jobTitle: 'Backend Engineer',
      milestones: [
        { name: 'Placement', paymentPercent: 70, kind: 'PLACEMENT' },
        { name: 'Retention', paymentPercent: 30, kind: 'RETENTION' },
      ],
      retentionDays: [90],
    });

    const tx = (globalThis as any).__lastTx;
    expect(Address.fromScAddress(tx.operations[0].func.value().contractAddress()).toString()).toBe(contractId);
    expect(tx.operations[0].func.value().functionName()).toBe('create_engagement');
    const args = nativeArgs(tx);

    expect(args.slice(0, 7)).toEqual([
      'eng-1',
      caller,
      recruiter,
      arbiter,
      token,
      12500000n,
      'Backend Engineer',
    ]);
    expect(args[7]).toEqual([
      expect.objectContaining({
        name: 'Placement',
        payment_percent: 70,
        kind: ['Placement'],
        valid_after_ledger: 0,
        proof_hash: '',
        status: ['Pending'],
      }),
      expect.objectContaining({
        name: 'Retention',
        payment_percent: 30,
        kind: ['Retention'],
        valid_after_ledger: 0,
        proof_hash: '',
        status: ['Pending'],
      }),
    ]);
    expect(args[8]).toEqual([90]);
  });

  it.each([
    {
      name: 'unlock_milestone',
        invoke: (onStatus: any) =>
        contract.unlockMilestone({ callerAddress: caller, engagementId: 'eng-1', milestoneIndex: 2 }, onStatus),
      expected: ['eng-1', 2],
    },
    {
      name: 'submit_proof',
      invoke: (onStatus: any) =>
        contract.submitProof({ callerAddress: caller, engagementId: 'eng-1', milestoneIndex: 3, proofHash: 'ipfs://proof' }, onStatus),
      expected: [caller, 'eng-1', 3, 'ipfs://proof'],
    },
    {
      name: 'confirm_milestone',
      invoke: (onStatus: any) =>
        contract.confirmMilestone({ callerAddress: caller, engagementId: 'eng-1', milestoneIndex: 1 }, onStatus),
      expected: [caller, 'eng-1', 1],
    },
    {
      name: 'raise_dispute',
      invoke: (onStatus: any) =>
        contract.raiseDispute({ callerAddress: caller, engagementId: 'eng-1', milestoneIndex: 1 }, onStatus),
      expected: [caller, 'eng-1', 1],
    },
    {
      name: 'resolve_dispute',
      invoke: (onStatus: any) =>
        contract.resolveDispute({ callerAddress: caller, engagementId: 'eng-1', milestoneIndex: 1, approve: true }, onStatus),
      expected: [caller, 'eng-1', 1, true],
    },
    {
      name: 'request_replacement',
      invoke: (onStatus: any) =>
        contract.requestReplacement({ callerAddress: caller, engagementId: 'eng-1' }, onStatus),
      expected: [caller, 'eng-1'],
    },
    {
      name: 'cancel_engagement',
      invoke: (onStatus: any) =>
        contract.cancelEngagement({ callerAddress: caller, engagementId: 'eng-1' }, onStatus),
      expected: [caller, 'eng-1'],
    },
  ])('encodes $name arguments', async ({ name, invoke, expected }) => {
    await invoke(undefined);

    const tx = (globalThis as any).__lastTx;
    expect(tx.operations[0].func.value().functionName()).toBe(name);
    expect(nativeArgs(tx)).toEqual(expected);
  });
});

describe('Soroban transaction status sequence', () => {
  beforeAll(async () => {
    process.env.NEXT_PUBLIC_STELLAR_RPC_URL = 'https://rpc.example';
    process.env.NEXT_PUBLIC_CONTRACT_ID = contractId;
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
    contract = await import('./contract');
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(signTx).mockReset();

    vi.spyOn(rpc.Server.prototype, 'getAccount').mockResolvedValue(account as any);
    vi.spyOn(rpc.Server.prototype, 'simulateTransaction').mockResolvedValue({
      minResourceFee: '100',
      latestLedger: 1,
    } as any);
    vi.spyOn(rpc.Server.prototype, 'sendTransaction').mockResolvedValue({
      status: 'PENDING',
      hash: 'abc123',
    } as any);
    vi.spyOn(rpc.Server.prototype, 'getTransaction').mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
    } as any);
    vi.spyOn(rpc.Api, 'isSimulationError').mockReturnValue(false);
    vi.mocked(rpc.assembleTransaction).mockImplementation((tx: any) => ({
      build: () => tx,
    }) as any);
    vi.mocked(signTx).mockImplementation(async (signedXdr) => signedXdr);
    vi.mocked(getUserAddress).mockReset();
    vi.mocked(getUserAddress).mockResolvedValue(caller);
  });

  const cancel = (events: ContractModule['TxStatusEvent'][]) =>
    contract.cancelEngagement(
      { callerAddress: caller, engagementId: 'eng-1' },
      (event) => events.push(event),
    );

  it('reports every success step in order', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    await cancel(events);

    expect(events).toEqual([
      { step: 'simulating', status: 'active' },
      { step: 'simulating', status: 'done' },
      { step: 'awaiting_signature', status: 'active' },
      { step: 'awaiting_signature', status: 'done' },
      { step: 'submitting', status: 'active' },
      { step: 'submitting', status: 'done', txHash: 'abc123' },
      { step: 'confirming', status: 'active', txHash: 'abc123' },
      { step: 'confirming', status: 'done', txHash: 'abc123' },
      { step: 'done', status: 'done', txHash: 'abc123' },
    ]);
  });

  it('reports simulation exception failure', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.simulateTransaction).mockRejectedValueOnce(new Error('RPC unavailable'));

    await expect(cancel(events)).rejects.toThrow('RPC unavailable');
    expect(events).toEqual([
      { step: 'simulating', status: 'active' },
      { step: 'simulating', status: 'error', error: 'RPC unavailable' },
    ]);
  });

  it('reports simulation error response failure', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Api.isSimulationError).mockReturnValue(true);
    vi.mocked(rpc.Server.prototype.simulateTransaction).mockResolvedValueOnce({
      error: 'bad argument',
    } as any);

    await expect(cancel(events)).rejects.toThrow('Simulation error: bad argument');
    expect(events).toEqual([
      { step: 'simulating', status: 'active' },
      { step: 'simulating', status: 'error', error: 'Simulation error: bad argument' },
    ]);
  });

  it('shows a readable message for a known contract error and keeps the raw error', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(SorobanRpc.Api.isSimulationError).mockReturnValue(true);
    vi.mocked(SorobanRpc.Server.prototype.simulateTransaction).mockResolvedValueOnce({
      error: 'HostError: Error(Contract, #10)',
    } as any);

    await expect(cancel(events)).rejects.toMatchObject({
      name: 'ContractSimulationError',
      message: 'Insufficient USDC balance.',
      rawError: 'Simulation error: HostError: Error(Contract, #10)',
    });
    expect(events.at(-1)).toEqual({
      step: 'simulating',
      status: 'error',
      error: 'Insufficient USDC balance.',
      rawError: 'Simulation error: HostError: Error(Contract, #10)',
    });
  });

  it('refuses to sign when Freighter is on a different account', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    const other = Keypair.random().publicKey();
    vi.mocked(getUserAddress).mockResolvedValueOnce(other);

    const shortOther = `${other.slice(0, 5)}...${other.slice(-4)}`;
    const shortCaller = `${caller.slice(0, 5)}...${caller.slice(-4)}`;
    const expectedMsg = `Freighter is on account ${shortOther}. Switch back to ${shortCaller} or sign in again.`;

    await expect(cancel(events)).rejects.toBeInstanceOf(contract.WalletAccountMismatchError);
    expect(signTx).not.toHaveBeenCalled();
    expect(SorobanRpc.Server.prototype.sendTransaction).not.toHaveBeenCalled();
    expect(events.slice(-2)).toEqual([
      { step: 'awaiting_signature', status: 'active' },
      { step: 'awaiting_signature', status: 'error', error: expectedMsg },
    ]);
  });

  it('signs when Freighter is on the signed-in account', async () => {
    await cancel([]);
    expect(getUserAddress).toHaveBeenCalled();
    expect(signTx).toHaveBeenCalledTimes(1);
  });

  it('reports signature rejection', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(signTx).mockRejectedValueOnce(new Error('User rejected'));

    await expect(cancel(events)).rejects.toThrow('User rejected');
    expect(events.slice(-2)).toEqual([
      { step: 'awaiting_signature', status: 'active' },
      { step: 'awaiting_signature', status: 'error', error: 'User rejected' },
    ]);
  });

  it('reports submission exception failure', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.sendTransaction).mockRejectedValueOnce(new Error('Network down'));

    await expect(cancel(events)).rejects.toThrow('Network down');
    expect(events.slice(-2)).toEqual([
      { step: 'submitting', status: 'active' },
      { step: 'submitting', status: 'error', error: 'Network down' },
    ]);
  });

  it('reports submission error response failure', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.sendTransaction).mockResolvedValueOnce({
      status: 'ERROR',
      errorResult: { toXDR: () => 'tx-too-early' },
    } as any);

    await expect(cancel(events)).rejects.toThrow('Submission error');
    expect(events.at(-1)).toEqual({
      step: 'submitting',
      status: 'error',
      error: 'Submission error: tx-too-early',
    });
  });

  describe('sendTransaction statuses', () => {
    beforeEach(() => {
      // Run backoff/polling delays immediately so the tests don't wait on real timers
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
        fn();
        return 0;
      }) as any);
    });

    it('goes straight to confirmation on PENDING', async () => {
      const events: ContractModule['TxStatusEvent'][] = [];

      await expect(cancel(events)).resolves.toBe('abc123');
      expect(SorobanRpc.Server.prototype.sendTransaction).toHaveBeenCalledTimes(1);
      expect(events.at(-1)).toEqual({ step: 'done', status: 'done', txHash: 'abc123' });
    });

    it('treats DUPLICATE as submitted and polls for confirmation', async () => {
      const events: ContractModule['TxStatusEvent'][] = [];
      vi.mocked(SorobanRpc.Server.prototype.sendTransaction).mockResolvedValue({
        status: 'DUPLICATE',
        hash: 'abc123',
      } as any);

      await expect(cancel(events)).resolves.toBe('abc123');
      expect(SorobanRpc.Server.prototype.sendTransaction).toHaveBeenCalledTimes(1);
      expect(SorobanRpc.Server.prototype.getTransaction).toHaveBeenCalledWith('abc123');
      expect(events.slice(-4)).toEqual([
        { step: 'submitting', status: 'done', txHash: 'abc123' },
        { step: 'confirming', status: 'active', txHash: 'abc123' },
        { step: 'confirming', status: 'done', txHash: 'abc123' },
        { step: 'done', status: 'done', txHash: 'abc123' },
      ]);
    });

    it('retries TRY_AGAIN_LATER and continues once the node accepts the tx', async () => {
      const events: ContractModule['TxStatusEvent'][] = [];
      vi.mocked(SorobanRpc.Server.prototype.sendTransaction)
        .mockResolvedValueOnce({ status: 'TRY_AGAIN_LATER', hash: 'abc123' } as any)
        .mockResolvedValueOnce({ status: 'PENDING', hash: 'abc123' } as any);

      await expect(cancel(events)).resolves.toBe('abc123');
      expect(SorobanRpc.Server.prototype.sendTransaction).toHaveBeenCalledTimes(2);
      expect(events).toContainEqual({ step: 'submitting', status: 'done', txHash: 'abc123' });
      expect(events.at(-1)).toEqual({ step: 'done', status: 'done', txHash: 'abc123' });
    });

    it('retries TRY_AGAIN_LATER with backoff, then fails without a pending state', async () => {
      const events: ContractModule['TxStatusEvent'][] = [];
      vi.mocked(SorobanRpc.Server.prototype.sendTransaction).mockResolvedValue({
        status: 'TRY_AGAIN_LATER',
        hash: 'abc123',
      } as any);

      await expect(cancel(events)).rejects.toThrow('The Stellar network is busy');
      expect(SorobanRpc.Server.prototype.sendTransaction).toHaveBeenCalledTimes(4);
      const delays = vi.mocked(globalThis.setTimeout).mock.calls.map((call) => call[1]);
      expect(delays).toEqual([1000, 2000, 4000]);
      expect(SorobanRpc.Server.prototype.getTransaction).not.toHaveBeenCalled();
      expect(events.slice(-2)).toEqual([
        { step: 'submitting', status: 'active' },
        {
          step: 'submitting',
          status: 'error',
          error: 'The Stellar network is busy and did not accept the transaction. Please try again in a moment.',
        },
      ]);
      expect(events.some((e) => e.status === 'pending' || e.step === 'confirming')).toBe(false);
    });
  });

  it('reports transaction confirmation failure', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.getTransaction).mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.FAILED,
    } as any);

    await expect(cancel(events)).rejects.toThrow('Transaction failed: abc123');
    expect(events.slice(-2)).toEqual([
      { step: 'confirming', status: 'active', txHash: 'abc123' },
      { step: 'confirming', status: 'error', txHash: 'abc123', error: 'Transaction failed: abc123' },
    ]);
  });

  it('reports pending confirmation timeout', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.getTransaction).mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.NOT_FOUND,
    } as any);

    await expect(contract.waitForConfirmation(
      'abc123',
      (event) => events.push(event),
      1,
    )).rejects.toBeInstanceOf(contract.TransactionPendingError);
    expect(events).toEqual([
      { step: 'confirming', status: 'active', txHash: 'abc123' },
      { step: 'confirming', status: 'pending', txHash: 'abc123' },
    ]);
  });

  it('emits no status event when account loading fails', async () => {
    const events: ContractModule['TxStatusEvent'][] = [];
    vi.mocked(rpc.Server.prototype.getAccount).mockRejectedValueOnce(new Error('account unavailable'));

    await expect(cancel(events)).rejects.toThrow('account unavailable');
    expect(events).toEqual([]);
  });
});


describe('Soroban RPC client HTTP policy', () => {
  beforeAll(async () => {
    process.env.NEXT_PUBLIC_STELLAR_RPC_URL = 'https://rpc.example';
    process.env.NEXT_PUBLIC_CONTRACT_ID = contractId;
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
    contract = await import('./contract');
  });

  it('rejects an http:// RPC URL on mainnet with a clear error', () => {
    expect(() => contract.createRpcServer('http://rpc.example', 'mainnet')).toThrow(
      'NEXT_PUBLIC_STELLAR_RPC_URL must use https:// on mainnet (got "http://rpc.example").',
    );
  });

  it('accepts an https:// RPC URL on mainnet', () => {
    expect(contract.createRpcServer('https://rpc.example', 'mainnet')).toBeInstanceOf(rpc.Server);
  });

  it.each(['http://localhost:8000/soroban/rpc', 'http://127.0.0.1:8000/soroban/rpc'])(
    'accepts a local http:// RPC URL on mainnet (%s)',
    (url) => {
      expect(contract.createRpcServer(url, 'mainnet')).toBeInstanceOf(rpc.Server);
    },
  );

  it('accepts an http:// RPC URL off mainnet', () => {
    expect(contract.createRpcServer('http://rpc.example', 'testnet')).toBeInstanceOf(rpc.Server);
  });

  it('rejects an invalid RPC URL', () => {
    expect(() => contract.createRpcServer('not a url', 'testnet')).toThrow(
      'Invalid NEXT_PUBLIC_STELLAR_RPC_URL: "not a url"',
    );
  });

  it('fails contract calls when the env configures http:// on mainnet', async () => {
    const previous = {
      url: process.env.NEXT_PUBLIC_STELLAR_RPC_URL,
      network: process.env.NEXT_PUBLIC_STELLAR_NETWORK,
    };
    process.env.NEXT_PUBLIC_STELLAR_RPC_URL = 'http://rpc.example';
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'mainnet';
    vi.resetModules();
    try {
      const mainnetContract: ContractModule = await import('./contract');
      await expect(mainnetContract.getEscrowBalance('eng-1')).rejects.toThrow(
        'NEXT_PUBLIC_STELLAR_RPC_URL must use https:// on mainnet',
      );
    } finally {
      process.env.NEXT_PUBLIC_STELLAR_RPC_URL = previous.url;
      process.env.NEXT_PUBLIC_STELLAR_NETWORK = previous.network;
      vi.resetModules();
    }
  });
});
