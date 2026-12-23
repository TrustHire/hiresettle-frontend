import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { buildCsp, generateNonce } from './lib/security/csp';

const PUBLIC_PATHS = ['/auth/login'];

/**
 * Static files served from `public/`. They live at the site root (e.g. `/sw.js`),
 * so they must never be redirected to the login page: the browser needs them
 * before anyone is signed in (PWA manifest, service worker registration, icons).
 * Keep in sync with the matcher below.
 */
export const PUBLIC_FILES = ['/manifest.json', '/sw.js', '/favicon.svg', '/robots.txt'];

/**
 * Decode the `exp` claim from a JWT without verifying the signature.
 * Safe for edge runtime — uses only built-ins.
 * Returns the expiry timestamp in seconds, or null when it cannot be read.
 */
export function getJwtExp(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    // Edge runtime supports atob
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  // Per-request nonce for the Content Security Policy. Next.js reads the CSP
  // from the request headers and applies the nonce to its own scripts; the root
  // layout reads `x-nonce` for the app's inline scripts.
  const nonce = generateNonce();
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = authGate(request, requestHeaders);
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

function authGate(request: NextRequest, requestHeaders: Headers): NextResponse {
  const { pathname } = request.nextUrl;
  const next = () => NextResponse.next({ request: { headers: requestHeaders } });

  // Always allow public paths through
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) return next();

  const token = request.cookies.get('hiresettle_token')?.value;

  const redirectToLogin = () => {
    const loginUrl = new URL('/auth/login', request.url);
    // Keep the query string so shared deep links survive the login round-trip
    loginUrl.searchParams.set('callbackUrl', pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  };

  // No cookie → redirect
  if (!token && !pathname.startsWith('/auth')) {
    return redirectToLogin();
  }

  // Cookie present but JWT is expired → redirect
  if (token) {
    const exp = getJwtExp(token);
    const nowSec = Math.floor(Date.now() / 1000);
    if (exp !== null && exp < nowSec) {
      // Expire the stale cookie while redirecting
      const response = redirectToLogin();
      response.cookies.set('hiresettle_token', '', { path: '/', maxAge: 0 });
      return response;
    }
  }

  return next();
}

export const config = {
  // Files in `public/` are served from `/`, so they are excluded by name here.
  matcher: ['/((?!_next/static|_next/image|favicon|manifest\\.json|sw\\.js|robots\\.txt).*)'],
};
