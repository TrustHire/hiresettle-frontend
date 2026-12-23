# Security

This document describes HireSettle's security architecture, the responsibilities
of contributors, and how to report vulnerabilities.

---

## Authentication & Session Management

### JWT Token Storage

HireSettle uses JWTs for session management. The token is stored in a browser
cookie named `hiresettle_token`.

**Current implementation:**
- The cookie is set with `SameSite=Lax` and a `path=/`, plus `Secure` when the
  page is served over HTTPS (omitted on `http://localhost` so local dev works).
- The JWT is readable by JavaScript (not `HttpOnly`) because the Edge middleware
  (`src/middleware.ts`) needs to inspect it for route protection.
- Token expiry is enforced both client-side (Zustand store rehydration) and
  server-side (middleware).

**Security consideration:** Storing the JWT in a non-HttpOnly cookie makes it
vulnerable to XSS attacks. An attacker who can execute JavaScript in the user's
browser could steal the token.

**Recommended hardening (not yet implemented):**
1. Replace the client-side cookie with an `HttpOnly; Secure; SameSite=Strict`
   cookie set by a server-side endpoint (`POST /api/auth/session`).
2. Use a rotating refresh token stored in the HttpOnly cookie.
3. Keep no token in localStorage or memory after implementing the above.

### Middleware Route Protection

The middleware (`src/middleware.ts`) protects all dashboard routes:

1. **No token present** → Redirect to `/auth/login` with `callbackUrl` preserved.
2. **Token expired** → Clear the cookie and redirect to login.
3. **Token malformed** → Treat as no token (redirect to login).
4. **Valid token** → Allow the request through.

The middleware runs on the Edge, so it executes before any dynamic rendering.

---

## Content Security Policy

The CSP is built per request in `src/middleware.ts` (policy in
`src/lib/security/csp.ts`). The middleware generates a random nonce for each
request, sets the `Content-Security-Policy` response header, and forwards the
nonce to the app in the `x-nonce` request header:

```ts
const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`, // + 'unsafe-eval' in development only
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  `img-src 'self' data: blob: ${ipfsGateway}`,
  `connect-src ${connectSources}`,
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');
```

- Next.js reads the nonce from the request CSP header and adds it to its own
  framework scripts. `'strict-dynamic'` lets those scripts load further chunks.
- The inline scripts in `src/app/layout.tsx` (theme bootstrap and service-worker
  registration) read the nonce with `headers().get('x-nonce')` and pass it as
  the `nonce` attribute.
- Production sends neither `'unsafe-inline'` nor `'unsafe-eval'` in
  `script-src`. `'unsafe-eval'` is added only when `NODE_ENV === 'development'`
  because Next's dev server (React Refresh) needs it.

Additional security headers (set in `next.config.js`):
- `X-Frame-Options: DENY` — Prevents embedding in iframes.
- `X-Content-Type-Options: nosniff` — Prevents MIME-type sniffing.
- `Referrer-Policy: strict-origin-when-cross-origin` — Limits referrer leakage.
- `Permissions-Policy` — Disables unused browser features (camera, mic, etc.).
- `Strict-Transport-Security` — Enforces HTTPS.

**Contributor note:** Do not relax the CSP without understanding the risk. Never
add `'unsafe-inline'` or `'unsafe-eval'` to `script-src` in production. Any new
inline `<script>` must be given the request nonce (`headers().get('x-nonce')`)
or be moved into a client component or a file served from `'self'`.

---

## Wallet & Private Key Handling

HireSettle **never** handles private keys. All cryptographic signing is delegated
to the Freighter browser extension:

1. **User connects wallet** → `isConnected()` / `getAddress()` from Freighter.
2. **User signs auth nonce** → `signTransaction()` returns signed XDR.
3. **User signs contract calls** → `signTransaction()` with the prepared transaction XDR.

The frontend receives only:
- The user's public Stellar address.
- Signed transaction XDRs (already signed by Freighter).
- Transaction hashes after submission.

**What the wallet signs:**
- Auth challenge: A message proving the user controls the private key.
- Soroban transactions: The contract interaction (create engagement, submit proof,
  confirm milestone, raise/resolve dispute, etc.).

**What the frontend never sees:**
- Private keys (they stay inside Freighter).
- Seed phrases or recovery phrases.
- Hardware wallet PINs or passcodes.

---

## Proof File Handling

Proof files (submitted by recruiters as evidence of placement) are stored on IPFS.
When displaying proof files, the frontend uses `isUnsafeProofFile()` from
`src/lib/utils/index.ts` to detect potentially dangerous files.

### Unsafe File Detection

The function blocks:
1. **Executable extensions:** `.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.jar`, `.apk`,
   `.sh`, `.dll`, `.so`, etc.
2. **Unknown/Generic MIME types:** Files with no type (`application/octet-stream`)
   or missing MIME information.

```ts
export function isUnsafeProofFile(
  fileName?: string | null,
  mimeType?: string | null,
): boolean {
  // Returns true for executables or unknown types
}
```

**Security rationale:** Opening an executable file directly in the browser could
lead to drive-by downloads or code execution. Unknown MIME types may be
masqueraded executables.

**User guidance:** The UI warns users before opening unsafe files. Use IPFS
pinning services (Pinata or Web3.Storage) to ensure proof hashes remain available.

---

## Additional Security Measures

### CORS
API calls are restricted to the configured backend origin (`NEXT_PUBLIC_API_URL`).
The Stellar network and IPFS gateway are allowed via CSP.

### Environment Variables
- `NEXT_PUBLIC_*` variables are safe to expose in browser code.
- `IPFS_PINNING_KEY` must remain server-side (configure on backend/proxy).

### Input Validation
- Form inputs are validated both client-side and server-side.
- The contract ID and asset addresses are validated before use in transactions.

---

## Reporting a Vulnerability

If you discover a security issue, please report it responsibly:

1. **Do not** open a public GitHub issue.
2. Email the maintainers directly (or use a private vulnerability disclosure
   platform if available).
3. Include:
   - Description of the vulnerability.
   - Steps to reproduce.
   - Potential impact.
   - Suggested fix (if any).

We appreciate responsible disclosure and will credit reporters (if desired) in
the security advisory.

---

## Security Checklist for Contributors

Before merging any PR, verify:

- [ ] New dependencies are reviewed for supply-chain risks.
- [ ] No secrets (API keys, private keys) are committed.
- [ ] CSP is not relaxed without security review.
- [ ] New API endpoints validate all inputs.
- [ ] Auth middleware covers new protected routes.
- [ ] Proof file handling uses `isUnsafeProofFile()`.
- [ ] JWT expiry is enforced (both client and middleware).