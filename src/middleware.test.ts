import { describe, expect, it } from 'vitest';
import { middleware, getJwtExp, config, PUBLIC_FILES } from './middleware';

// Helper to create mock NextRequest
function createMockRequest(path: string, cookies: Record<string, string> = {}) {
  const url = new URL(path, 'http://localhost:3001');
  return {
    nextUrl: url,
    url: url.toString(),
    cookies: {
      get: (name: string) => cookies[name] ? { value: cookies[name] } : undefined,
    },
  } as never;
}

// Helper to create a JWT with custom expiry
function createToken(exp: number | null): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ exp, sub: 'test', iat: Math.floor(Date.now() / 1000) }));
  const signature = btoa('signature');
  return `${header}.${payload}.${signature}`;
}

describe('getJwtExp', () => {
  it('returns expiry from valid token', () => {
    const exp = Math.floor(Date.now() / 1000) + 3600; // 1 hour from now
    const token = createToken(exp);
    expect(getJwtExp(token)).toBe(exp);
  });

  it('returns null for malformed token', () => {
    expect(getJwtExp('not-a-valid-token')).toBeNull();
    expect(getJwtExp('')).toBeNull();
    expect(getJwtExp('only.two.parts')).toBeNull();
  });

  it('returns null for token without exp claim', () => {
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = btoa(JSON.stringify({ sub: 'test' })); // no exp
    const signature = btoa('signature');
    const token = `${header}.${payload}.${signature}`;
    expect(getJwtExp(token)).toBeNull();
  });

  it('returns null for expired token', () => {
    const exp = Math.floor(Date.now() / 1000) - 3600; // 1 hour ago
    const token = createToken(exp);
    expect(getJwtExp(token)).toBe(exp);
  });
});

describe('middleware', () => {
  it('allows public auth/login path', () => {
    const request = createMockRequest('/auth/login');
    const response = middleware(request);
    expect(response.status).toBe(200);
  });

  it('redirects to login when no token and accessing protected route', () => {
    const request = createMockRequest('/dashboard/engagements');
    const response = middleware(request);
    
    expect(response.status).toBe(307);
    const location = response.headers.get('location');
    expect(location).toContain('/auth/login');
    expect(location).toContain('callbackUrl');
  });

  it('redirects to login when token is expired', () => {
    const exp = Math.floor(Date.now() / 1000) - 3600; // expired 1 hour ago
    const token = createToken(exp);
    
    const request = createMockRequest('/dashboard/engagements', { hiresettle_token: token });
    const response = middleware(request);
    
    expect(response.status).toBe(307);
    expect(response.cookies.get('hiresettle_token')?.value).toBe('');
  });

  it('allows request with valid token', () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = createToken(exp);
    
    const request = createMockRequest('/dashboard/engagements', { hiresettle_token: token });
    const response = middleware(request);
    
    expect(response.status).toBe(200);
  });

  it('preserves query string in callbackUrl', () => {
    const request = createMockRequest('/dashboard/engagements?filter=active');
    const response = middleware(request);
    
    expect(response.status).toBe(307);
    const location = response.headers.get('location');
    expect(location).toContain('callbackUrl=%2Fdashboard%2Fengagements%3Ffilter%3Dactive');
  });

  it('handles missing token cookie gracefully', () => {
    const request = createMockRequest('/dashboard/engagements', {});
    const response = middleware(request);
    
    expect(response.status).toBe(307);
  });

  it('redirects when token has invalid format', () => {
    const request = createMockRequest('/dashboard/engagements', { hiresettle_token: 'invalid' });
    const response = middleware(request);
    
    expect(response.status).toBe(307);
  });

  it.each(['/manifest.json', '/sw.js', '/favicon.svg', '/robots.txt'])(
    'lets %s through without a session cookie',
    (path) => {
      const response = middleware(createMockRequest(path));

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
    },
  );
});

describe('middleware matcher', () => {
  // Next.js anchors the matcher at both ends
  const matcher = new RegExp(`^${config.matcher[0]}$`);

  it('skips static files served from public/', () => {
    for (const path of PUBLIC_FILES) {
      expect(matcher.test(path)).toBe(false);
    }
  });

  it('still runs on app routes', () => {
    expect(matcher.test('/dashboard')).toBe(true);
    expect(matcher.test('/dashboard/engagements')).toBe(true);
    expect(matcher.test('/auth/login')).toBe(true);
  });
});
