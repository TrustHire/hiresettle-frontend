import axios from 'axios';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1';

export const apiClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
});

// ---------------------------------------------------------------------------
// Request interceptor — attach bearer token from cookie (not localStorage)
// ---------------------------------------------------------------------------
apiClient.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    // Read the token from the JS-readable cookie so localStorage is not the
    // source of truth.  When the backend sets an HttpOnly cookie this block
    // can be removed entirely (the browser will send the cookie automatically).
    const cookieToken = document.cookie
      .split('; ')
      .find((row) => row.startsWith('hiresettle_token='))
      ?.split('=')[1];

    if (cookieToken) {
      config.headers.Authorization = `Bearer ${cookieToken}`;
    }
  }
  return config;
});

// ---------------------------------------------------------------------------
// Response interceptor — handle 401s
// ---------------------------------------------------------------------------

const LOGIN_PATH = '/auth/login';

/**
 * Set by the first 401 that triggers logout + redirect. The dashboard fires
 * several queries in parallel (engagements, notifications, timers), so an
 * expired session yields a burst of 401s; only the first one should act.
 * Module state is discarded by the full-page navigation to the login page.
 */
let isRedirecting = false;

/** Navigation seam so the redirect can be observed in tests. */
export const authNavigation = {
  redirect(url: string) {
    window.location.href = url;
  },
};

/** True when `error` is an HTTP 401 from the API. */
export function isUnauthorizedError(error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === 401;
}

async function handleUnauthorized() {
  if (isRedirecting) return;
  isRedirecting = true;

  // Lazily import the store to avoid a circular dependency at module
  // load time (client.ts ← services.ts ← use-auth-store would cycle).
  const { useAuthStore } = await import('@/lib/hooks/use-auth-store');
  useAuthStore.getState().logout();

  const { pathname, search } = window.location;
  if (pathname === LOGIN_PATH || pathname.startsWith(`${LOGIN_PATH}/`)) {
    // Already on the login page: nothing to redirect to, and a later 401
    // (e.g. after signing in again) must still be handled.
    isRedirecting = false;
    return;
  }

  const callbackUrl = pathname + search;
  authNavigation.redirect(`${LOGIN_PATH}?callbackUrl=${encodeURIComponent(callbackUrl)}`);
}

apiClient.interceptors.response.use(
  (res) => res,
  async (err) => {
    if (isUnauthorizedError(err) && typeof window !== 'undefined') {
      const requestUrl: string = err.config?.url ?? '';

      // Do not redirect when the 401 comes from an auth endpoint itself —
      // that would cause a redirect loop.
      const isAuthCall = requestUrl.startsWith('/auth');
      if (!isAuthCall) {
        await handleUnauthorized();
      }
    }
    return Promise.reject(err);
  },
);
