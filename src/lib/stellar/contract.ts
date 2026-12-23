/**
 * lib/stellar/contract.ts
 *
 * Builds Soroban transactions for every HireSettle contract function.
 * Flow: build → simulate → assemble → sign via Freighter → submit → poll
 */

import {
  Networks,
  rpc,
  Contract,
  TransactionBuilder,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  xdr,
  Address,
} from '@stellar/stellar-sdk';
import { getUserAddress, signTx } from './freighter';
import { readableContractError, txErrorMessage } from './contract-errors';
import { shortAddress } from '../utils';

const RPC_URL     = process.env.NEXT_PUBLIC_STELLAR_RPC_URL!;
const CONTRACT_ID = process.env.NEXT_PUBLIC_CONTRACT_ID!;
const NETWORK     = process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? 'testnet';
const NETWORK_PASSPHRASE = NETWORK === 'mainnet' ? Networks.PUBLIC : Networks.TESTNET;

// ----------------------------------------------------------
// Transaction progress types (exported for UI consumers)
// ----------------------------------------------------------

/** The ordered steps of every Soroban transaction. */
export type TxStepId =
  | 'simulating'
  | 'awaiting_signature'
  | 'submitting'
  | 'confirming'
  | 'done';

export type TxStepStatus = 'idle' | 'active' | 'done' | 'error' | 'pending';

export interface TxStep {
  id: TxStepId;
  label: string;
  status: TxStepStatus;
}

export interface TxStatusEvent {
  /** Which step just changed. */
  step: TxStepId;
  /** New status for that step. */
  status: TxStepStatus;
  /** Set once the tx has been sent — used to build an explorer link. */
  txHash?: string;
  /** Set on error — the human-readable message. */
  error?: string;
  /** Set on error when `error` was translated from a raw contract error. */
  rawError?: string;
}

/** Callback signature callers pass to any contract write function. */
export type OnStatusFn = (event: TxStatusEvent) => void;

/** Returns the initial step list so the UI can render the skeleton immediately. */
export function initialTxSteps(): TxStep[] {
  return [
    { id: 'simulating',         label: 'Simulating',        status: 'idle' },
    { id: 'awaiting_signature', label: 'Awaiting signature', status: 'idle' },
    { id: 'submitting',         label: 'Submitting',         status: 'idle' },
    { id: 'confirming',         label: 'Confirming',         status: 'idle' },
    { id: 'done',               label: 'Done',               status: 'idle' },
  ];
}

const LOCAL_RPC_HOSTS = ['localhost', '127.0.0.1'];

/**
 * Build the Soroban RPC client. Plain `http://` URLs are only accepted off
 * mainnet, or for a local node (localhost / 127.0.0.1), so a misconfigured
 * mainnet RPC URL fails loudly instead of being used silently.
 */
export function createRpcServer(rpcUrl: string = RPC_URL, network: string = NETWORK): rpc.Server {
  let url: URL;
  try {
    url = new URL(rpcUrl);
  } catch {
    throw new Error(`Invalid NEXT_PUBLIC_STELLAR_RPC_URL: "${rpcUrl}"`);
  }

  const isLocalHost = LOCAL_RPC_HOSTS.includes(url.hostname);
  const allowHttp = network !== 'mainnet' || isLocalHost;

  if (url.protocol === 'http:' && !allowHttp) {
    throw new Error(
      `NEXT_PUBLIC_STELLAR_RPC_URL must use https:// on mainnet (got "${rpcUrl}").`,
    );
  }

  return new rpc.Server(rpcUrl, { allowHttp });
}

let _rpc: rpc.Server;
function getRpc() {
  if (!_rpc) _rpc = createRpcServer();
  return _rpc;
}

// ----------------------------------------------------------
// Core helpers
// ----------------------------------------------------------

async function invokeContract(
  callerAddress: string,
  method: string,
  args: xdr.ScVal[],
  onStatus?: OnStatusFn,
): Promise<string> {
  const notify = (step: TxStepId, status: TxStepStatus, extra?: Pick<TxStatusEvent, 'txHash' | 'error' | 'rawError'>) => {
    onStatus?.({ step, status, ...extra });
  };

  const server = getRpc();
  const contract = new Contract(CONTRACT_ID);
  const account = await server.getAccount(callerAddress);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  // Step 1 — Simulate
  notify('simulating', 'active');
  let simulation: Awaited<ReturnType<typeof server.simulateTransaction>>;
  try {
    simulation = await server.simulateTransaction(tx);
  } catch (err: any) {
    notify('simulating', 'error', { error: err?.message ?? 'Simulation failed' });
    throw err;
  }
  if (SorobanRpc.Api.isSimulationError(simulation)) {
    const raw = `Simulation error: ${simulation.error}`;
    const readable = readableContractError(simulation.error, method);
    if (readable) {
      notify('simulating', 'error', { error: readable, rawError: raw });
      throw new ContractSimulationError(readable, raw);
    }
    notify('simulating', 'error', { error: raw });
    throw new Error(raw);
  }
  notify('simulating', 'done');

  const assembled = rpc.assembleTransaction(tx, simulation).build();

  // Step 2 — Awaiting Freighter signature
  notify('awaiting_signature', 'active');
  let signedXdr: string;
  try {
    // The user may have switched accounts in Freighter since signing in.
    // Check right before signing so we never sign with a different account.
    const activeAddress = await getUserAddress();
    if (activeAddress !== callerAddress) {
      throw new WalletAccountMismatchError(activeAddress, callerAddress);
    }
    signedXdr = await signTx(assembled.toXDR(), NETWORK_PASSPHRASE);
  } catch (err: any) {
    notify('awaiting_signature', 'error', { error: err?.message ?? 'Signature rejected' });
    throw err;
  }
  notify('awaiting_signature', 'done');

  // Step 3 — Submit
  notify('submitting', 'active');
  const { Transaction } = await import('@stellar/stellar-sdk');
  let response: Awaited<ReturnType<typeof server.sendTransaction>>;
  try {
    response = await sendWithRetry(rpc, new Transaction(signedXdr, NETWORK_PASSPHRASE));
  } catch (err: any) {
    notify('submitting', 'error', { error: err?.message ?? 'Submission failed' });
    throw err;
  }
  if (response.status === 'TRY_AGAIN_LATER') {
    // The node never accepted the tx, so there is nothing to poll for
    const msg = 'The Stellar network is busy and did not accept the transaction. Please try again in a moment.';
    notify('submitting', 'error', { error: msg });
    throw new Error(msg);
  }
  if (response.status === 'ERROR') {
    const msg = `Submission error: ${response.errorResult?.toXDR()}`;
    notify('submitting', 'error', { error: msg });
    throw new Error(msg);
  }
  // PENDING, or DUPLICATE (already in the pool): either way, go on to polling
  notify('submitting', 'done', { txHash: response.hash });

  // Steps 4 + 5 — Confirm + Done (delegated to waitForConfirmation)
  return waitForConfirmation(response.hash, onStatus);
}

/** A simulation failed with a contract error we could translate. */
export class ContractSimulationError extends Error {
  /** The untranslated simulation error. */
  rawError: string;
  constructor(message: string, rawError: string) {
    super(message);
    this.name = 'ContractSimulationError';
    this.rawError = rawError;
  }
}

/** Freighter's active account differs from the signed-in address. */
export class WalletAccountMismatchError extends Error {
  activeAddress: string;
  expectedAddress: string;
  constructor(activeAddress: string, expectedAddress: string) {
    super(
      txErrorMessage('walletMismatch', {
        current: activeAddress ? shortAddress(activeAddress) : '?',
        expected: shortAddress(expectedAddress),
      }),
    );
    this.name = 'WalletAccountMismatchError';
    this.activeAddress = activeAddress;
    this.expectedAddress = expectedAddress;
  }
}

export class TransactionPendingError extends Error {
  txHash: string;
  constructor(txHash: string) {
    super(`Transaction is still pending confirmation: ${txHash}`);
    this.name = 'TransactionPendingError';
    this.txHash = txHash;
  }
}

/**
 * Polls for transaction confirmation using backoff with a ~2 minute total timeout.
 * If the transaction does not confirm within the timeout, it emits a 'pending'
 * status event instead of an error, allowing the user to view the explorer link
 * or resume checking without double-submitting.
 */
export async function waitForConfirmation(
  txHash: string,
  onStatus?: OnStatusFn,
  totalTimeoutMs = 120_000,
): Promise<string> {
  const server = getRpc();
  onStatus?.({ step: 'confirming', status: 'active', txHash });

  const startTime = Date.now();
  let delay = 2000;
  const maxDelay = 6000;

  while (Date.now() - startTime < totalTimeoutMs) {
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(Math.round(delay * 1.5), maxDelay);

    try {
      const result = await server.getTransaction(txHash);
      if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        onStatus?.({ step: 'confirming', status: 'done', txHash });
        onStatus?.({ step: 'done',       status: 'done', txHash });
        return txHash;
      }
      if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
        const msg = `Transaction failed: ${txHash}`;
        onStatus?.({ step: 'confirming', status: 'error', txHash, error: msg });
        throw new Error(msg);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message.startsWith('Transaction failed:')) {
        throw err;
      }
      // Non-fatal network/rpc hiccup while polling: keep polling
      console.warn('Transient error polling tx status:', err);
    }
  }

  // Timeout reached (~2 minutes) - mark as pending instead of throwing a generic failure
  onStatus?.({ step: 'confirming', status: 'pending', txHash });
  throw new TransactionPendingError(txHash);
}

async function simulateCall(method: string, args: xdr.ScVal[]): Promise<any> {
  const server = getRpc();
  const contract = new Contract(CONTRACT_ID);
  const { Keypair } = await import('@stellar/stellar-sdk');
  const dummy = Keypair.random();
  const dummyAccount = {
    accountId: () => dummy.publicKey(),
    sequenceNumber: () => '0',
    incrementSequenceNumber: () => {},
  } as any;

  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const simulation = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Read error: ${simulation.error}`);
  }
  if (rpc.Api.isSimulationSuccess(simulation) && simulation.result) {
    return scValToNative(simulation.result.retval);
  }
  return null;
}

// ----------------------------------------------------------
// Contract write functions
// ----------------------------------------------------------

export interface CreateEngagementParams {
  callerAddress: string;
  engagementId: string;
  recruiter: string;
  arbiter: string;
  tokenAddress: string;
  totalAmount: bigint;
  jobTitle: string;
  milestones: Array<{ name: string; paymentPercent: number; kind: 'PLACEMENT' | 'RETENTION' }>;
  retentionDays: number[]; // one per RETENTION milestone
}

export async function createEngagement(params: CreateEngagementParams, onStatus?: OnStatusFn): Promise<string> {
  const milestonesScVal = xdr.ScVal.scvVec(
    params.milestones.map((m) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal('name', { type: 'symbol' }),
          val: nativeToScVal(m.name, { type: 'string' }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal('payment_percent', { type: 'symbol' }),
          val: nativeToScVal(m.paymentPercent, { type: 'u32' }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal('kind', { type: 'symbol' }),
          val: xdr.ScVal.scvVec([
            nativeToScVal(m.kind === 'PLACEMENT' ? 'Placement' : 'Retention', { type: 'symbol' }),
          ]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal('valid_after_ledger', { type: 'symbol' }),
          val: nativeToScVal(0, { type: 'u32' }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal('proof_hash', { type: 'symbol' }),
          val: nativeToScVal('', { type: 'string' }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal('status', { type: 'symbol' }),
          val: xdr.ScVal.scvVec([nativeToScVal('Pending', { type: 'symbol' })]),
        }),
      ]),
    ),
  );

  const retentionDaysScVal = xdr.ScVal.scvVec(
    params.retentionDays.map((d) => nativeToScVal(d, { type: 'u32' })),
  );

  return invokeContract(params.callerAddress, 'create_engagement', [
    nativeToScVal(params.engagementId, { type: 'string' }),
    new Address(params.callerAddress).toScVal(),
    new Address(params.recruiter).toScVal(),
    new Address(params.arbiter).toScVal(),
    new Address(params.tokenAddress).toScVal(),
    nativeToScVal(params.totalAmount, { type: 'i128' }),
    nativeToScVal(params.jobTitle, { type: 'string' }),
    milestonesScVal,
    retentionDaysScVal,
  ], onStatus);
}

/** Unlock a Retention milestone after its time window has elapsed */
export async function unlockMilestone(params: {
  callerAddress: string;
  engagementId: string;
  milestoneIndex: number;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'unlock_milestone', [
    nativeToScVal(params.engagementId, { type: 'string' }),
    nativeToScVal(params.milestoneIndex, { type: 'u32' }),
  ], onStatus);
}

/** Recruiter submits an IPFS proof hash for a milestone */
export async function submitProof(params: {
  callerAddress: string;
  engagementId: string;
  milestoneIndex: number;
  proofHash: string;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'submit_proof', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
    nativeToScVal(params.milestoneIndex, { type: 'u32' }),
    nativeToScVal(params.proofHash, { type: 'string' }),
  ], onStatus);
}

/** Company confirms a ProofSubmitted milestone — releases payment */
export async function confirmMilestone(params: {
  callerAddress: string;
  engagementId: string;
  milestoneIndex: number;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'confirm_milestone', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
    nativeToScVal(params.milestoneIndex, { type: 'u32' }),
  ], onStatus);
}

/** Company raises a dispute on a ProofSubmitted milestone */
export async function raiseDispute(params: {
  callerAddress: string;
  engagementId: string;
  milestoneIndex: number;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'raise_dispute', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
    nativeToScVal(params.milestoneIndex, { type: 'u32' }),
  ], onStatus);
}

/** Arbiter resolves a disputed milestone */
export async function resolveDispute(params: {
  callerAddress: string;
  engagementId: string;
  milestoneIndex: number;
  approve: boolean;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'resolve_dispute', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
    nativeToScVal(params.milestoneIndex, { type: 'u32' }),
    nativeToScVal(params.approve, { type: 'bool' }),
  ], onStatus);
}

/** Company requests a replacement after a candidate leaves */
export async function requestReplacement(params: {
  callerAddress: string;
  engagementId: string;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'request_replacement', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
  ], onStatus);
}

/** Company cancels an engagement before placement is confirmed */
export async function cancelEngagement(params: {
  callerAddress: string;
  engagementId: string;
}, onStatus?: OnStatusFn): Promise<string> {
  return invokeContract(params.callerAddress, 'cancel_engagement', [
    new Address(params.callerAddress).toScVal(),
    nativeToScVal(params.engagementId, { type: 'string' }),
  ], onStatus);
}

// ----------------------------------------------------------
// Read-only queries
// ----------------------------------------------------------

export async function getEscrowBalance(engagementId: string): Promise<bigint> {
  const result = await simulateCall('get_escrow_balance', [
    nativeToScVal(engagementId, { type: 'string' }),
  ]);
  return BigInt(result ?? 0);
}

export async function isMilestoneUnlockable(
  engagementId: string,
  milestoneIndex: number,
): Promise<boolean> {
  const result = await simulateCall('is_milestone_unlockable', [
    nativeToScVal(engagementId, { type: 'string' }),
    nativeToScVal(milestoneIndex, { type: 'u32' }),
  ]);
  return Boolean(result);
}
