# Data Fetching and Query Key Conventions

The frontend reads backend data with [TanStack Query](https://tanstack.com/query/v5)
(`@tanstack/react-query` v5). This guide describes the layers involved, how
query keys are organised, when to invalidate and when to poll, and how errors
reach the user. Follow it for new pages so data stays fresh after on-chain
transactions.

## Layers

```
Component / hook          useQuery / useMutation, loading + error UI
        │
src/lib/query-keys.ts     query key factories (cache identity)
        │
src/lib/api/services.ts   typed API functions (engagementsApi, milestonesApi, …)
        │
src/lib/api/client.ts     shared Axios instance (base URL, auth, 401 handling)
        │
HireSettle backend        /api/v1
```

- **`client.ts`** creates `apiClient` with `NEXT_PUBLIC_API_URL` as base URL
  and a 15 s timeout. A request interceptor attaches the `hiresettle_token`
  cookie as a bearer token. A response interceptor handles **401** globally:
  outside `/auth/*` calls it logs out and redirects to
  `/auth/login?callbackUrl=…`. Pages do not need their own 401 handling.
- **`services.ts`** groups endpoints by resource (`authApi`, `engagementsApi`,
  `milestonesApi`, `usersApi`, `notificationsApi`, `uploadApi`, `eventsApi`).
  Each function unwraps the backend envelope (`ApiResponse<T>` → `data.data`)
  and returns a typed value. Components never call `apiClient` directly — add a
  function here instead.
- **`query-keys.ts`** owns every query key, so the same data is cached once and
  can be invalidated from anywhere.
- **Components and hooks** call `useQuery` / `useMutation` with a key from
  `query-keys.ts` and a function from `services.ts`. Logic shared by several
  pages goes in a hook in `src/lib/hooks/` (e.g. `use-account-setup.ts`).

### Global defaults

The `QueryClient` is created in `src/app/providers.tsx`:

| Option | Value | Meaning |
| --- | --- | --- |
| `queries.staleTime` | `30_000` | Data is fresh for 30 s; remounts within that window don't refetch. |
| `queries.gcTime` | `5 * 60_000` | Unused data stays cached for 5 minutes. |
| `queries.refetchOnWindowFocus` | `true` | Returning to the tab refetches stale queries. |
| `queries.retry` | `1` | A failed query is retried once before `isError`. |
| `mutations.retry` | `false` | Mutations are never retried automatically. |

Override per query only with a reason — for example the engagement detail
page sets `retry: false` so a 404 shows "Engagement not found" immediately.

## Query keys

[`src/lib/query-keys.ts`](../src/lib/query-keys.ts) exports one **key
factory** per resource:

```ts
export const engagementKeys = {
  all: ["engagements"] as const,
  lists: () => [...engagementKeys.all, "list"] as const,
  list: (filters: Record<string, unknown>) =>
    [...engagementKeys.lists(), filters] as const,
  detail: (id: string) => [...engagementKeys.all, "detail", id] as const,
  notes: (id: string) => [...engagementKeys.all, "notes", id] as const,
};

export const timerKeys = { all: ["engagement-timers"], detail: (engagementId, milestoneIndex) => … };
export const notificationKeys = { all: ["notifications"], list: () => … };
export const accountKeys = { all: ["stellar-account"], setup: (address) => …, freighter: () => … };
```

The rules:

- **Every factory has an `all` root** — a one-element tuple naming the
  resource. Every other key starts by spreading it (or a parent key), so keys
  form a tree:

  ```
  ["engagements"]                              engagementKeys.all
  ["engagements", "list"]                      engagementKeys.lists()
  ["engagements", "list", { status: … }]       engagementKeys.list(filters)
  ["engagements", "detail", "ENG-1"]           engagementKeys.detail(id)
  ["engagements", "notes", "ENG-1"]            engagementKeys.notes(id)
  ```

  Invalidation matches by prefix, so invalidating `engagementKeys.all`
  refreshes every list, detail and notes query at once, while
  `engagementKeys.detail(id)` refreshes just one engagement.
- **Include every input of the `queryFn` in the key** — ids, addresses,
  filters, page, limit. If two calls can return different data, they must have
  different keys. Filters go in as one object at the end.
- **Use `as const`** so keys are typed as tuples.
- **Never write key arrays inline in components.** Use a factory, and add one
  if it is missing. Inline arrays drift from the factory and stop matching on
  invalidation.
- **Name roots after the resource**, in kebab-case if they are more than one
  word (`"engagement-timers"`, `"stellar-account"`).

### Adding a new key

1. If the resource already has a factory, add a function that extends the most
   specific parent:

   ```ts
   export const engagementKeys = {
     // …
     milestones: (id: string) => [...engagementKeys.detail(id), "milestones"] as const,
   };
   ```

   Nesting it under `detail(id)` means invalidating that engagement also
   refreshes its milestones.

2. For a new resource, add a new factory with its own `all` root:

   ```ts
   export const chainEventKeys = {
     all: ["chain-events"] as const,
     list: (filters: { engagementId?: string; page?: number }) =>
       [...chainEventKeys.all, "list", filters] as const,
   };
   ```

3. Decide whether the data changes when an engagement changes. If it does,
   either nest it under `engagementKeys` or invalidate both roots together
   after transactions (as is done today with `timerKeys`).

## After a transaction: invalidate

On-chain actions (create, unlock, submit proof, confirm, dispute, resolve,
replacement) change data the backend indexes from contract events. After a
transaction **always invalidate** the affected queries; don't wait for
`staleTime` or rely on window focus.

The order is:

1. The transaction is confirmed on-chain (`useTxProgress` reaches `done`).
2. Tell the backend, if the flow requires it — e.g. `engagementsApi.create()`
   with the tx hash, `milestonesApi.submitProofMetadata()`, or
   `engagementsApi.sync(id)` to re-index an engagement from chain.
3. Invalidate. Await it if you navigate or show a "saved" state right after.

```ts
await Promise.all([
  queryClient.invalidateQueries({ queryKey: engagementKeys.all }),
  queryClient.invalidateQueries({ queryKey: timerKeys.all }),
]);
```

Guidelines:

- **Milestone or engagement status changes** → invalidate `engagementKeys.all`
  (lists and dashboard counts change too) and `timerKeys.all` (retention
  timers depend on milestone state).
- **Off-chain only changes scoped to one engagement** (notes) → invalidate the
  narrowest key, e.g. `engagementKeys.notes(id)`.
- **Account setup** (Friendbot, trustline) → invalidate
  `accountKeys.setup(address)`.
- **Invalidate even when a later step fails.** If the transaction succeeded
  but saving to the backend did not, the chain state still changed —
  `create/page.tsx` invalidates `engagementKeys.all` in its `catch` when
  `transactionSucceeded` is true.
- Prefer invalidation over `setQueryData`. Use `setQueryData` only for an
  instant optimistic update (see `markRead` in
  `src/app/dashboard/notifications/page.tsx`), and still invalidate afterwards.

## When to poll

Poll only when data changes **without any action by this user** and there is
no other signal. Current examples:

| Data | Interval | Where |
| --- | --- | --- |
| Freighter installed / selected network | 5 s | `useAccountSetup` (`refetchInterval: 5_000`) |
| Unread notifications | 30 s (`POLL_INTERVAL`), paused in hidden tabs unless push is on | `useNotifications` |
| Backend health | 30 s | `OfflineBanner` |

Rules:

- **Don't poll to catch up after your own transaction** — invalidate instead
  (see above). If the backend indexes asynchronously, call
  `engagementsApi.sync(id)` before invalidating.
- Use `refetchInterval` on the query rather than a hand-rolled `setInterval`.
  TanStack Query pauses it when the tab is hidden (unless
  `refetchIntervalInBackground` is set) and cleans it up on unmount.
- **Stop polling when the condition is met.** `refetchInterval` accepts a
  function: return `false` once the value you're waiting for has arrived.

  ```ts
  useQuery({
    queryKey: engagementKeys.detail(id),
    queryFn: () => engagementsApi.get(id),
    refetchInterval: (query) =>
      query.state.data?.status === 'ReplacementRequested' ? 10_000 : false,
  });
  ```

- Keep intervals ≥ 5 s and prefer longer. Retention timers count down locally
  (`MilestoneTimeline`) — don't poll the timer endpoint for the countdown.
- Swallow polling errors quietly (no toast every interval); show an error state
  only if there is no data to display.

## Surfacing errors

### `toReadableError`

[`src/lib/utils/toast-error.ts`](../src/lib/utils/toast-error.ts) exports
`toReadableError(err: unknown): string`, which turns any error into a message
safe to show users:

- Axios timeouts and network failures → fixed connectivity messages.
- HTTP 5xx → "A server error occurred…".
- HTTP 404 → the backend's `message`, or "Resource not found.".
- Other HTTP errors → the backend's `message`/`error`, mapped through the
  known patterns.
- Freighter, Soroban simulation and submission errors → friendly text.
- XDR blobs are hidden behind a generic contract error.

Always pass errors through it; never render `err.message` directly.

### Mutations → toast

Show mutation failures as a toast (`sonner`) and leave the form as it was so
the user can try again:

```ts
onError: (error) => toast.error(toReadableError(error)),
```

### Queries → inline error state with retry

A query that fails (after one automatic retry) should render an error state in
place of the content, with a **Retry** button calling `refetch()`:

```tsx
{query.isLoading ? (
  <ListSkeleton />
) : query.isError ? (
  <div className="card p-8 text-center">
    <p className="text-sm text-red-600">{toReadableError(query.error)}</p>
    <button onClick={() => query.refetch()} className="btn-secondary mt-4">
      Retry
    </button>
  </div>
) : (
  <List items={query.data} />
)}
```

- Show the loading skeleton only for `isLoading` (first load). Background
  refetches keep the old data on screen.
- If a query already has data and a background refetch fails, keep showing the
  data (`isError && !data` — see the notifications page).
- Handle **404** separately where "not found" is a normal outcome (engagement
  detail page), and set `retry: false` on that query.
- **401** is handled by the Axios interceptor (logout + redirect) — don't
  toast it.

## Example: a new query

A hook that loads an engagement's milestones, using a new key nested under the
engagement:

```ts
// src/lib/query-keys.ts
export const engagementKeys = {
  // …
  milestones: (id: string) => [...engagementKeys.detail(id), "milestones"] as const,
};
```

```ts
// src/lib/hooks/use-engagement-milestones.ts
import { useQuery } from '@tanstack/react-query';
import { milestonesApi } from '@/lib/api/services';
import { engagementKeys } from '@/lib/query-keys';

export function useEngagementMilestones(engagementId: string | undefined) {
  return useQuery({
    queryKey: engagementKeys.milestones(engagementId ?? ''),
    queryFn: () => milestonesApi.list(engagementId as string),
    enabled: !!engagementId,
  });
}
```

`enabled` stops the query from running until its inputs exist (route params,
the connected address after `isHydrated`, …).

## Example: a mutation after a transaction

Submitting a dispute reason after the on-chain `raiseDispute` call has
confirmed:

```ts
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { milestonesApi } from '@/lib/api/services';
import { engagementKeys, timerKeys } from '@/lib/query-keys';
import { toReadableError } from '@/lib/utils/toast-error';

export function useSubmitDisputeReason(engagementId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ index, reason }: { index: number; reason: string }) =>
      milestonesApi.submitDisputeReason(engagementId, index, reason),
    onSuccess: () => toast.success('Dispute submitted'),
    onError: (error) => toast.error(toReadableError(error)),
    // The on-chain dispute already happened, so refresh even if saving the
    // reason failed.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: engagementKeys.all }),
        queryClient.invalidateQueries({ queryKey: timerKeys.all }),
      ]),
  });
}
```

Returning the invalidation promise from `onSettled` keeps the mutation in its
pending state until the refetch has started, so buttons stay disabled until
fresh data is on the way.

## Checklist for a new page

- [ ] API calls live in `services.ts` and return typed, unwrapped data.
- [ ] Every query key comes from a factory in `query-keys.ts`.
- [ ] Keys include every input the `queryFn` uses.
- [ ] Mutations and transactions invalidate every key whose data they change.
- [ ] Polling (if any) uses `refetchInterval` and stops when it is no longer
      needed.
- [ ] Errors go through `toReadableError`: toast for mutations, inline error
      state with Retry for queries.
