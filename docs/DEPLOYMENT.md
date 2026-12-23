# Production Deployment Guide

This guide covers deploying the HireSettle frontend to Vercel or another host
that supports Next.js 14. Production and preview deployments should use separate
environment variables. Use testnet for previews and only select mainnet after
the go-live checklist below has been reviewed.

## Before deploying

Have the following ready:

- A deployed HireSettle backend reachable over HTTPS, including its `/api/v1`
  API.
- The Soroban contract ID and USDC Stellar Asset Contract (SAC) address for
  the target network.
- A Soroban RPC endpoint and Horizon endpoint for that same network.
- A production domain with HTTPS enabled.
- An IPFS pinning provider configured on the backend if users will upload proof
  files. Do not put its credentials in the frontend deployment.

## Vercel deployment

1. Import the frontend repository into Vercel. Vercel should detect Next.js.
2. Use `npm ci` for dependency installation and `npm run build` for the build.
   The standard Next.js output is used; do not configure a static export.
3. Add the environment variables from the table below under the appropriate
   Vercel environment. Use testnet values for Preview and mainnet values for
   Production. Do not copy production values into Preview.
4. Deploy and wait for the build to complete. `NEXT_PUBLIC_*` values are
   embedded into the client bundle at build time; changing them requires a new
   deployment.
5. Add the production domain in Vercel, enable HTTPS, and confirm the backend
   accepts requests from that exact frontend origin (including CORS settings,
   if applicable).
6. Smoke-test the deployed site as described below.

For another Next.js host, use the same build command and provide these
environment variables to the build environment. Ensure the host serves the
Next.js application rather than only its static assets.

## Environment variables

`NEXT_PUBLIC_*` values are visible in browser code. They must never contain
credentials or secrets. Set the exact network-specific values below; do not
rely on defaults for production.

| Variable | Purpose | Testnet | Mainnet |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | HireSettle backend API base URL, including the version path. | HTTPS test/staging backend, e.g. `https://<test-api-host>/api/v1`. | HTTPS production backend, e.g. `https://<api-host>/api/v1`. |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Selects the Stellar passphrase, Freighter network, network labels, and test-only helpers. | `testnet` | `mainnet` |
| `NEXT_PUBLIC_CONTRACT_ID` | Soroban escrow contract ID used for transactions. | The deployed testnet contract ID. | The audited/deployed mainnet contract ID. Verify it on mainnet before release. |
| `NEXT_PUBLIC_USDC_ADDRESS` | USDC Stellar Asset Contract (SAC) address supplied to escrow contract calls. | The USDC SAC address for testnet. | The official USDC SAC address for Stellar mainnet. Confirm it matches the asset configured in the contract. |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | Soroban RPC used to simulate, submit, and confirm contract transactions. | A working testnet Soroban RPC URL, such as `https://soroban-testnet.stellar.org`. | A production mainnet Soroban RPC URL. Confirm the endpoint is mainnet and permits the required methods and traffic. |
| `NEXT_PUBLIC_HORIZON_URL` | Horizon endpoint for account and trustline lookups. | `https://horizon-testnet.stellar.org` | `https://horizon.stellar.org` |
| `NEXT_PUBLIC_USDC_ISSUER` | Classic USDC issuer used by the account/trustline helper; this is a G-address, not the SAC contract address. | Circle's testnet USDC issuer (the `.env.example` value, unless the asset configuration has changed). | Circle's mainnet USDC issuer: `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`, unless the asset configuration has changed. |
| `NEXT_PUBLIC_FRIENDBOT_URL` | Testnet-only endpoint used by the "Fund with Friendbot" helper. | `https://friendbot.stellar.org` | Omit; Friendbot is disabled when `NEXT_PUBLIC_STELLAR_NETWORK=mainnet`. |
| `NEXT_PUBLIC_LEDGERS_PER_DAY` | Approximate ledgers per day used to display retention dates and countdowns. | `17280` (based on one ledger every 5 seconds). | `17280` (based on one ledger every 5 seconds); update only if the network's observed ledger interval changes. |
| `NEXT_PUBLIC_IPFS_GATEWAY` | Public IPFS gateway used to preview proof links. | HTTPS gateway, e.g. `https://ipfs.io`. | HTTPS gateway, e.g. `https://ipfs.io`. |
| `IPFS_PINNING_SERVICE` | Backend-side pinning provider (`pinata` or `web3storage`). | Configure on the backend/proxy that handles uploads. | Configure on the production backend/proxy that handles uploads. |
| `IPFS_PINNING_KEY` | Secret credential for the configured pinning provider. | Store as a secret on the backend/proxy only. | Store as a production secret on the backend/proxy only; never expose it to the frontend. |

`NEXT_PUBLIC_USDC_ADDRESS` and `NEXT_PUBLIC_USDC_ISSUER` are different
addresses used for different purposes. A Stellar Asset Contract address is
used by Soroban contract calls; the classic issuer is used to inspect a
classic-account USDC trustline. Verify both against the intended network and
Circle's current asset information. Do not substitute one for the other.

The pinning variables are included in `.env.example` for the backend/proxy
integration. They are not frontend client configuration. If the upload proxy
runs as a separate service, configure those values there rather than in
Vercel's frontend project.

## Security headers and Content Security Policy

`next.config.js` adds the security headers to all routes, including
`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`,
`Permissions-Policy`, and `Strict-Transport-Security`. The
`Content-Security-Policy` is set per request by `src/middleware.ts` (policy in
`src/lib/security/csp.ts`) so each response carries a fresh script nonce.
Vercel's standard Next.js deployment runs these headers from the app; do not
replace them with a separate platform header rule without checking that the
result preserves them.

The CSP's `connect-src` is generated from the **origins** of
`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_STELLAR_RPC_URL`,
`NEXT_PUBLIC_HORIZON_URL`, `NEXT_PUBLIC_FRIENDBOT_URL`, and
`NEXT_PUBLIC_IPFS_GATEWAY`. The Friendbot origin is omitted for mainnet.
If the app needs to connect to another origin, update the policy in
`src/lib/security/csp.ts`, redeploy, and review the new origin before allowing it.

After deployment, inspect the response headers on the site and representative
routes. Confirm there is one effective CSP and that it permits the configured
services while blocking unexpected connections. In production `script-src`
allows only `'self'`, the per-request nonce and `'strict-dynamic'` (no
`'unsafe-inline'` or `'unsafe-eval'`); check the browser console for CSP
violations after deploying. HSTS is sent by the app, so serve production only over HTTPS.
The configured HSTS header includes subdomains; ensure every subdomain under
the production hostname is HTTPS-ready before publishing the site.

## Mainnet go-live checklist

- [ ] `NEXT_PUBLIC_STELLAR_NETWORK` is exactly `mainnet` in the Production
      environment, and production Freighter use targets Stellar Public.
- [ ] `NEXT_PUBLIC_CONTRACT_ID` is the reviewed, deployed **mainnet** escrow
      contract ID. Confirm it on a mainnet explorer and verify the contract
      version/configuration.
- [ ] `NEXT_PUBLIC_USDC_ADDRESS` is the verified **mainnet USDC SAC** address
      expected by that contract.
- [ ] `NEXT_PUBLIC_USDC_ISSUER` is the verified mainnet classic USDC issuer;
      it is not the SAC address.
- [ ] `NEXT_PUBLIC_STELLAR_RPC_URL` resolves to a functioning **mainnet**
      Soroban RPC endpoint; simulate/read against the intended contract before
      enabling production use.
- [ ] `NEXT_PUBLIC_HORIZON_URL` is `https://horizon.stellar.org`.
- [ ] No Friendbot endpoint or testnet contract/token values are present in
      Production. Friendbot must remain unavailable on mainnet.
- [ ] `NEXT_PUBLIC_API_URL` uses HTTPS and points to the production API. Check
      the API health endpoint and verify production CORS/origin configuration.
- [ ] Production proof uploads work through the backend pinning service, and
      `IPFS_PINNING_KEY` exists only as a backend secret.
- [ ] The CSP allows the required production API, RPC, Horizon, and IPFS
      origins. Check the delivered `Content-Security-Policy` and other security
      headers on the deployed site.
- [ ] Complete a final smoke test: load the app, connect a mainnet Freighter
      wallet, verify the displayed network, and perform read-only account and
      contract checks. Any live-value transaction should be separately approved
      and use a deliberately minimal amount.
- [ ] Record the deployment/version and rollback target. Keep the previous
      known-good deployment available until production checks pass.

## Post-deployment smoke test

1. Open the production URL over HTTPS and check the browser console and network
   panel for CSP violations or failed API/RPC requests.
2. Confirm dashboard/API requests reach the production backend.
3. Connect Freighter on Stellar Public and confirm the app detects the expected
   network; do not use a testnet wallet for mainnet transactions.
4. Confirm mainnet account and contract reads work. Do not initiate a
   mainnet write as a routine deployment check.
5. Check response headers, including CSP and HSTS, on the deployed app.

If a deployment has incorrect network settings, stop production use and roll
back or correct the environment values, then rebuild and redeploy. A redeploy
does not undo transactions already submitted on-chain.
