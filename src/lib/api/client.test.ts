import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';

const logout = vi.fn();

vi.mock('@/lib/hooks/use-auth-store', () => ({
  useAuthStore: { getState: () => ({ logout }) },
}));

/** Adapter that answers every request with a 401. */
const unauthorizedAdapter: AxiosAdapter = (config: InternalAxiosRequestConfig) =>
  Promise.reject(
    new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, null, {
      data: { message: 'Unauthorized' },
      status: 401,
      statusText: 'Unauthorized',
      headers: {},
      config,
    }),
  );

/** Fresh copy of the client so the module-level redirect flag starts cleared. */
async function loadClient() {
  vi.resetModules();
  const mod = await import('./client');
  mod.apiClient.defaults.adapter = unauthorizedAdapter;
  const redirect = vi.spyOn(mod.authNavigation, 'redirect').mockImplementation(() => {});
  return { ...mod, redirect };
}

describe('apiClient 401 handling', () => {
  beforeEach(() => {
    logout.mockClear();
    window.history.pushState({}, '', '/dashboard');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs out and redirects only once for two simultaneous 401 responses', async () => {
    const { apiClient, redirect } = await loadClient();

    const results = await Promise.allSettled([
      apiClient.get('/engagements'),
      apiClient.get('/notifications'),
    ]);

    // Both callers still see the 401 rejection.
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason.response.status).toBe(401);
    }

    expect(logout).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/auth/login?callbackUrl=%2Fdashboard');
  });

  it('does not redirect when already on the login page', async () => {
    window.history.pushState({}, '', '/auth/login');
    const { apiClient, redirect } = await loadClient();

    await expect(apiClient.get('/engagements')).rejects.toMatchObject({ response: { status: 401 } });

    expect(redirect).not.toHaveBeenCalled();
  });

  it('ignores 401s from auth endpoints', async () => {
    const { apiClient, redirect } = await loadClient();

    await expect(apiClient.post('/auth/verify')).rejects.toMatchObject({ response: { status: 401 } });

    expect(logout).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('isUnauthorizedError only matches 401 responses', async () => {
    const { isUnauthorizedError } = await loadClient();

    expect(isUnauthorizedError({ response: { status: 401 } })).toBe(true);
    expect(isUnauthorizedError({ response: { status: 500 } })).toBe(false);
    expect(isUnauthorizedError(new Error('network'))).toBe(false);
    expect(isUnauthorizedError(null)).toBe(false);
  });
});
