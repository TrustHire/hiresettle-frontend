declare global {
  interface Window {
    __E2E_FREIGHTER_ADDRESS__?: string;
  }
}

const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
const FALLBACK_ADDRESS = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

function activeAddress(): string {
  return typeof window === 'undefined'
    ? FALLBACK_ADDRESS
    : window.__E2E_FREIGHTER_ADDRESS__ ?? FALLBACK_ADDRESS;
}

export async function isConnected(): Promise<{ isConnected: boolean }> {
  return { isConnected: true };
}

export async function getAddress(): Promise<{ address: string }> {
  return { address: activeAddress() };
}

export async function requestAccess(): Promise<{ address: string }> {
  return { address: activeAddress() };
}

export async function signTransaction(
  xdr: string,
): Promise<{ signedTxXdr: string; signerAddress: string }> {
  return { signedTxXdr: xdr, signerAddress: activeAddress() };
}

export async function getNetwork(): Promise<{ network: string; networkPassphrase: string }> {
  return { network: 'TESTNET', networkPassphrase: NETWORK_PASSPHRASE };
}

interface WatchParams {
  address: string;
  network: string;
  networkPassphrase: string;
}

/**
 * Mirrors Freighter's WatchWalletChanges: reports the initial state, then only
 * calls back when the mocked address changes.
 */
export class WatchWalletChanges {
  timeout: number;
  isRunning = false;
  private currentAddress = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(timeout = 3000) {
    this.timeout = timeout;
  }

  watch(cb: (params: WatchParams) => void): { error?: { code: number; message: string } } {
    this.isRunning = true;
    const tick = () => {
      if (!this.isRunning) return;
      const address = activeAddress();
      if (address !== this.currentAddress) {
        this.currentAddress = address;
        cb({ address, network: 'TESTNET', networkPassphrase: NETWORK_PASSPHRASE });
      }
      this.timer = setTimeout(tick, this.timeout);
    };
    tick();
    return {};
  }

  stop(): void {
    this.isRunning = false;
    if (this.timer) clearTimeout(this.timer);
  }
}
