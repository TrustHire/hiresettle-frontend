/**
 * lib/stellar/freighter.ts
 * All interactions with the Freighter browser wallet extension.
 */

import {
  isConnected,
  getAddress,
  signTransaction,
  requestAccess,
  getNetwork,
  WatchWalletChanges,
} from '@stellar/freighter-api';

/** Error shape Freighter v4 returns in `{ error }` instead of throwing. */
interface FreighterError {
  code?: number;
  message?: string;
}

/** Freighter's error code for a request the user declined in the extension. */
const USER_DECLINED_CODE = -4;

function isUserRejection(error: FreighterError): boolean {
  return error.code === USER_DECLINED_CODE || /reject|declin|denied/i.test(error.message ?? '');
}

/**
 * Turn a Freighter `{ error }` result into a real Error with a readable message.
 * `rejectedMessage` is used when the user declined the request in Freighter.
 */
function toFreighterError(error: FreighterError, rejectedMessage: string): Error {
  if (isUserRejection(error)) return new Error(rejectedMessage);
  return new Error(error.message || 'Freighter request failed');
}

export async function isFreighterInstalled(): Promise<boolean> {
  try {
    const result = await isConnected();
    return !result.error && result.isConnected;
  } catch { return false; }
}

export async function connectFreighter(): Promise<string> {
  const result = await requestAccess();
  if (result.error) throw toFreighterError(result.error, 'Wallet access rejected');
  if (!result.address) throw new Error('Freighter did not return an address');
  return result.address;
}

export async function getUserAddress(): Promise<string> {
  const result = await getAddress();
  if (result.error) throw toFreighterError(result.error, 'Wallet access rejected');
  if (!result.address) throw new Error('Freighter is not connected to this site');
  return result.address;
}

export async function getWalletNetwork(): Promise<string> {
  const result = await getNetwork();
  if (result.error) throw toFreighterError(result.error, 'Wallet access rejected');
  return result.network;
}

export async function signTx(xdr: string, networkPassphrase: string): Promise<string> {
  const result = await signTransaction(xdr, { networkPassphrase });
  if (result.error) throw toFreighterError(result.error, 'Signature rejected');
  if (!result.signedTxXdr) throw new Error('Signature rejected');
  return result.signedTxXdr;
}

/**
 * Sign the backend nonce challenge.
 * Encodes the nonce as a ManageData operation and signs the resulting tx.
 */
export async function signNonce(nonce: string, networkPassphrase: string): Promise<string> {
  const { TransactionBuilder, BASE_FEE, Operation } =
    await import('@stellar/stellar-sdk');

  const address = await getUserAddress();
  const dummyAccount = {
    accountId: () => address,
    sequenceNumber: () => '0',
    incrementSequenceNumber: () => {},
  } as any;

  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.manageData({ name: 'hiresettle_nonce', value: Buffer.from(nonce) }),
    )
    .setTimeout(30)
    .build();

  return signTx(tx.toXDR(), networkPassphrase);
}

/**
 * Normalize a Freighter network string to lowercase for reliable comparison.
 * Freighter may return "TESTNET", "Testnet", "testnet", etc.
 */
export function normalizeNetwork(network: string): string {
  return network.toLowerCase().trim();
}

/**
 * Return the current Freighter address + network in one call.
 * Throws if Freighter is not available or not connected.
 */
export async function getFreighterStatus(): Promise<{ address: string; network: string }> {
  const [address, network] = await Promise.all([getUserAddress(), getWalletNetwork()]);
  return { address, network: normalizeNetwork(network) };
}

/**
 * Watch for wallet address or network changes using Freighter's
 * `WatchWalletChanges`. onChange fires with the initial state, then only when
 * Freighter reports a different address or network. Errors are passed to
 * `onError` instead of being swallowed.
 * Returns a cleanup function that stops the watcher.
 */
export function watchWallet(
  onChange: (address: string, network: string) => void,
  onError?: (error: Error) => void,
): () => void {
  const watcher = new WatchWalletChanges();
  const { error } = watcher.watch(({ address, network, error: watchError }) => {
    if (watchError) {
      onError?.(toFreighterError(watchError, 'Wallet access rejected'));
      return;
    }
    if (!address) return;
    onChange(address, normalizeNetwork(network));
  });
  if (error) onError?.(toFreighterError(error, 'Wallet access rejected'));
  return () => watcher.stop();
}

/**
 * The network name Freighter reports for the network this app is configured
 * for. Freighter uses "PUBLIC" for mainnet and "TESTNET" for testnet.
 */
export function expectedFreighterNetwork(): string {
  return process.env.NEXT_PUBLIC_STELLAR_NETWORK === 'mainnet' ? 'public' : 'testnet';
}

/** True when a (raw or normalised) Freighter network matches the app's network. */
export function isExpectedNetwork(network: string): boolean {
  const n = normalizeNetwork(network);
  const expected = expectedFreighterNetwork();
  return n === expected || (expected === 'public' && n === 'mainnet');
}
