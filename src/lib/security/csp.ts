/**
 * Content Security Policy built per request by `src/middleware.ts`.
 *
 * Scripts are allowed by a per-request nonce plus `'strict-dynamic'`, so an
 * injected inline script without the nonce is blocked. `'unsafe-eval'` is only
 * added in development, where Next's dev server (React Refresh) needs it.
 */

function getOrigin(urlString: string | undefined, fallback = ''): string {
  if (!urlString) return fallback;
  try {
    return new URL(urlString).origin;
  } catch {
    return fallback;
  }
}

const apiUrl = getOrigin(process.env.NEXT_PUBLIC_API_URL, 'http://localhost:3000');

const rpcUrl = getOrigin(
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL,
  'https://soroban-testnet.stellar.org',
);

const horizonUrl = getOrigin(
  process.env.NEXT_PUBLIC_HORIZON_URL,
  'https://horizon-testnet.stellar.org',
);

// Friendbot is only reachable (and only used) on testnet
const friendbotUrl =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK === 'mainnet'
    ? ''
    : getOrigin(
        process.env.NEXT_PUBLIC_FRIENDBOT_URL || 'https://friendbot.stellar.org',
        'https://friendbot.stellar.org',
      );

const ipfsGateway = getOrigin(process.env.NEXT_PUBLIC_IPFS_GATEWAY, 'https://ipfs.io');

const connectSources = Array.from(
  new Set(["'self'", apiUrl, rpcUrl, horizonUrl, friendbotUrl, ipfsGateway].filter(Boolean)),
).join(' ');

/** Generate a random, base64-encoded nonce (Edge-runtime safe). */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

export function buildCsp(nonce: string, isDev = process.env.NODE_ENV === 'development'): string {
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(' ');

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    `img-src 'self' data: blob: ${ipfsGateway}`,
    `connect-src ${connectSources}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ');
}
