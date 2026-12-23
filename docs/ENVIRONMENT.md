# Environment Variables Reference

Every environment variable the HireSettle frontend reads, what it does, whether
it is required, what happens when it is unset, and example values for testnet
and mainnet.

Copy [`.env.example`](../.env.example) to `.env.local` for local development:

```bash
cp .env.example .env.local
```

For deployment-specific advice (Vercel environments, the go-live checklist),
see [DEPLOYMENT.md](DEPLOYMENT.md).

## How the variables are read

- `NEXT_PUBLIC_*` values are **inlined into the browser bundle at build time**.
  Anyone can read them, so they must never hold secrets, and changing one
  requires a rebuild/redeploy — restarting the server is not enough.
- `next.config.js` also reads several of them at build/start time to build the
  `Content-Security-Policy` `connect-src` and `img-src` lists. Only the
  **origin** of each URL is used there. If a URL is unset or cannot be parsed,
  the CSP falls back to the default origin listed below, so a typo can make the
  browser block requests to the endpoint you actually meant.
- Most modules read their variables once, at import time
  (`src/lib/stellar/contract.ts`, `src/lib/stellar/account.ts`,
  `src/lib/api/client.ts`, `src/lib/utils/index.ts`), so a value cannot change
  while the app is running.
- Variables marked **required** have no default in the code that uses them
  (`process.env.X!`). The app still builds without them, but the features that
  depend on them fail at runtime.

## Summary

| Variable | Required | Default when unset | Read in |
| --- | --- | --- | --- |
| [`NEXT_PUBLIC_API_URL`](#next_public_api_url) | Yes (outside local dev) | `http://localhost:3000/api/v1` | `src/lib/api/client.ts`, `src/components/layout/OfflineBanner.tsx`, `next.config.js` |
| [`NEXT_PUBLIC_STELLAR_NETWORK`](#next_public_stellar_network) | Yes (set it explicitly) | `testnet` | `src/lib/stellar/*`, `src/lib/utils/index.ts`, `src/lib/hooks/use-freighter-watcher.ts`, several components, `next.config.js` |
| [`NEXT_PUBLIC_CONTRACT_ID`](#next_public_contract_id) | Yes | none | `src/lib/stellar/contract.ts` |
| [`NEXT_PUBLIC_USDC_ADDRESS`](#next_public_usdc_address) | Yes | none | `src/app/dashboard/engagements/create/page.tsx` |
| [`NEXT_PUBLIC_STELLAR_RPC_URL`](#next_public_stellar_rpc_url) | Yes | none in `contract.ts`; CSP falls back to `https://soroban-testnet.stellar.org` | `src/lib/stellar/contract.ts`, `next.config.js` |
| [`NEXT_PUBLIC_HORIZON_URL`](#next_public_horizon_url) | No | `https://horizon-testnet.stellar.org` on testnet, `https://horizon.stellar.org` on mainnet (CSP always falls back to the testnet URL) | `src/lib/stellar/account.ts`, `next.config.js` |
| [`NEXT_PUBLIC_USDC_ISSUER`](#next_public_usdc_issuer) | No | Circle's USDC issuer for the selected network | `src/lib/stellar/account.ts` |
| [`NEXT_PUBLIC_FRIENDBOT_URL`](#next_public_friendbot_url) | No (testnet only) | `https://friendbot.stellar.org` | `src/lib/stellar/account.ts`, `next.config.js` |
| [`NEXT_PUBLIC_LEDGERS_PER_DAY`](#next_public_ledgers_per_day) | No | `17280` | `src/lib/utils/index.ts` |
| [`NEXT_PUBLIC_IPFS_GATEWAY`](#next_public_ipfs_gateway) | No | `https://ipfs.io` | `src/components/milestones/*`, `next.config.js` |
| [`IPFS_PINNING_SERVICE`](#ipfs_pinning_service-and-ipfs_pinning_key) | Backend only | none | Backend / upload proxy |
| [`IPFS_PINNING_KEY`](#ipfs_pinning_service-and-ipfs_pinning_key) | Backend only (secret) | none | Backend / upload proxy |
| [`PLAYWRIGHT_E2E`](#test-only-variables) | Tests only | unset | `next.config.js` |

## Variables

### `NEXT_PUBLIC_API_URL`

Base URL of the HireSettle backend REST API, **including the version path**.
The Axios client uses it as `baseURL`, the offline banner polls
`<NEXT_PUBLIC_API_URL>/health`, and its origin is added to the CSP
`connect-src`.

- **Required:** yes for any deployed environment. Locally the default works if
  the backend runs on port 3000.
- **Default:** `http://localhost:3000/api/v1`
- **Testnet example:** `https://api-testnet.hiresettle.example/api/v1`
- **Mainnet example:** `https://api.hiresettle.example/api/v1`

Use HTTPS outside local development. A trailing slash is tolerated by the health
check but not needed.

### `NEXT_PUBLIC_STELLAR_NETWORK`

Which Stellar network the app targets. It selects the network passphrase for
transactions, the network Freighter must be on, the Stellar Expert links, the
network badge, and whether test-only helpers (Friendbot, one-click trustline,
"test funds only" banner) are enabled.

- **Required:** set it explicitly in every environment. Do not rely on the
  default for production.
- **Default:** `testnet`
- **Allowed values:** `testnet` or `mainnet`. Any value other than `mainnet` is
  treated as testnet.
- **Testnet example:** `testnet`
- **Mainnet example:** `mainnet`

### `NEXT_PUBLIC_CONTRACT_ID`

Soroban contract ID (a `C…` address) of the deployed HireSettle escrow contract.
Every contract call in `src/lib/stellar/contract.ts` targets it.

- **Required:** yes. There is no default; contract calls fail without it.
- **Default:** none
- **Testnet example:** the ID printed when the contract was deployed to
  testnet, e.g. `CXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX`
- **Mainnet example:** the audited mainnet deployment's ID. Verify it on a
  mainnet explorer before release.

### `NEXT_PUBLIC_USDC_ADDRESS`

USDC **Stellar Asset Contract (SAC)** address (a `C…` address) passed as the
token when creating an engagement. It must be the same asset the contract
expects.

- **Required:** yes. There is no default; creating an engagement fails without
  it.
- **Default:** none
- **Testnet example:** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- **Mainnet example:** `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`
  (Circle USDC SAC — confirm against Circle's current asset information and
  the contract configuration before going live)

Do not confuse this with `NEXT_PUBLIC_USDC_ISSUER`: the SAC address is used for
Soroban calls, the issuer (`G…`) for classic trustline checks.

### `NEXT_PUBLIC_STELLAR_RPC_URL`

Soroban RPC endpoint used to simulate, submit and poll contract transactions.
Its origin is added to the CSP `connect-src`.

- **Required:** yes. `contract.ts` has no default.
- **Default:** none (the CSP alone falls back to
  `https://soroban-testnet.stellar.org`)
- **Testnet example:** `https://soroban-testnet.stellar.org`
- **Mainnet example:** your mainnet RPC provider's URL, e.g.
  `https://<mainnet-rpc-provider>/`. Confirm it serves mainnet and allows the
  methods and traffic the app needs.

### `NEXT_PUBLIC_HORIZON_URL`

Horizon endpoint used for classic account lookups (funding status and USDC
trustline) and for submitting the trustline transaction. Its origin is added
to the CSP `connect-src`. Trailing slashes are stripped.

- **Required:** no, but set it explicitly on mainnet — the CSP default is the
  testnet Horizon, so an unset value on mainnet blocks Horizon requests.
- **Default:** `https://horizon-testnet.stellar.org` on testnet,
  `https://horizon.stellar.org` on mainnet
- **Testnet example:** `https://horizon-testnet.stellar.org`
- **Mainnet example:** `https://horizon.stellar.org`

### `NEXT_PUBLIC_USDC_ISSUER`

Classic USDC issuer account (a `G…` address). The account-setup checklist uses
it to tell whether the connected wallet has a USDC trustline, and the testnet
one-click trustline helper uses it to build the `ChangeTrust` operation.

- **Required:** no
- **Default:** Circle's issuer for the selected network (the values below)
- **Testnet example:** `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
- **Mainnet example:** `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`

### `NEXT_PUBLIC_FRIENDBOT_URL`

Friendbot endpoint used by the "Fund with Friendbot" helper on testnet. On
mainnet the helper throws and the URL is left out of the CSP, so this value is
ignored.

- **Required:** no
- **Default:** `https://friendbot.stellar.org`
- **Testnet example:** `https://friendbot.stellar.org`
- **Mainnet example:** leave unset

### `NEXT_PUBLIC_LEDGERS_PER_DAY`

Estimated number of ledgers closed per day. Used to convert ledger-based
retention periods into dates and countdowns in the UI. It is an estimate for
display only; the contract enforces the real ledger numbers.

- **Required:** no
- **Default:** `17280` (86,400 s ÷ 5 s per ledger). Non-numeric or `0` values
  also fall back to the default.
- **Testnet example:** `17280`
- **Mainnet example:** `17280`

### `NEXT_PUBLIC_IPFS_GATEWAY`

Public IPFS gateway used to build preview links for `ipfs://` proof hashes. A
trailing slash is optional. Its origin is added to the CSP `connect-src` and
`img-src`.

- **Required:** no
- **Default:** `https://ipfs.io`
- **Testnet example:** `https://ipfs.io`
- **Mainnet example:** `https://ipfs.io` or a dedicated gateway such as
  `https://<your-gateway>.mypinata.cloud`

### `IPFS_PINNING_SERVICE` and `IPFS_PINNING_KEY`

Not read by the frontend. They configure the backend (or upload proxy) that
pins proof files uploaded through `ProofSubmitForm`. They are listed in
`.env.example` so the full upload setup lives in one place.

- **`IPFS_PINNING_SERVICE`:** `pinata` or `web3storage`
- **`IPFS_PINNING_KEY`:** the Pinata JWT or Web3.Storage token. **Secret** —
  store it on the backend only, never as a `NEXT_PUBLIC_*` value and never in
  the frontend deployment.
- **Testnet / mainnet:** use separate keys per environment.

### Test-only variables

- **`PLAYWRIGHT_E2E`** — set to `1` by the Playwright config. `next.config.js`
  then swaps `@stellar/freighter-api` and `@/lib/stellar/contract` for the
  mocks in `tests/e2e/mocks/`. Never set it in a real deployment.
- **`CI`** — read by `playwright.config.ts` to enable retries and forbid
  `.only`. Set automatically by most CI providers.

## Complete examples

### Testnet

```bash
NEXT_PUBLIC_API_URL=https://api-testnet.hiresettle.example/api/v1
NEXT_PUBLIC_STELLAR_NETWORK=testnet
NEXT_PUBLIC_CONTRACT_ID=<testnet contract ID>
NEXT_PUBLIC_USDC_ADDRESS=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
NEXT_PUBLIC_STELLAR_RPC_URL=https://soroban-testnet.stellar.org
NEXT_PUBLIC_HORIZON_URL=https://horizon-testnet.stellar.org
NEXT_PUBLIC_USDC_ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
NEXT_PUBLIC_FRIENDBOT_URL=https://friendbot.stellar.org
NEXT_PUBLIC_LEDGERS_PER_DAY=17280
NEXT_PUBLIC_IPFS_GATEWAY=https://ipfs.io
```

### Mainnet

```bash
NEXT_PUBLIC_API_URL=https://api.hiresettle.example/api/v1
NEXT_PUBLIC_STELLAR_NETWORK=mainnet
NEXT_PUBLIC_CONTRACT_ID=<audited mainnet contract ID>
NEXT_PUBLIC_USDC_ADDRESS=CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75
NEXT_PUBLIC_STELLAR_RPC_URL=https://<mainnet-rpc-provider>/
NEXT_PUBLIC_HORIZON_URL=https://horizon.stellar.org
NEXT_PUBLIC_USDC_ISSUER=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
# NEXT_PUBLIC_FRIENDBOT_URL is ignored on mainnet
NEXT_PUBLIC_LEDGERS_PER_DAY=17280
NEXT_PUBLIC_IPFS_GATEWAY=https://ipfs.io
```

## Adding a new variable

1. Read it with `process.env.NEXT_PUBLIC_<NAME>`. Prefix it with `NEXT_PUBLIC_`
   only if browser code needs it, and only if it is not a secret.
2. Give it a sensible default with `??` where one exists, or document it as
   required here.
3. If it is a URL the browser fetches, add its origin to `connectSources` in
   `next.config.js`, or the CSP will block it.
4. Add it to `.env.example` and to the tables in this file.
